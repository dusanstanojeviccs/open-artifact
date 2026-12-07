use crate::{
    config::Config,
    error::{Error, Result},
    store::{self, Create, Kind, Register, Spec, Store, Update, Upload},
};
use serde_json::{Value, json};
use std::{process::Stdio, sync::Arc, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, sync::Semaphore};

#[derive(Clone)]
pub struct App {
    pub backend: Option<Arc<crate::telemetry::Backend>>,
    pub browser: Option<crate::telemetry::Browser>,
    pub previews: Arc<crate::preview::Previews>,
    pub config: Arc<Config>,
    pub store: Store,
    pub work: Arc<Semaphore>,
    pub live_slots: Arc<Semaphore>,
    pub builds: Arc<Semaphore>,
    pub login_attempts: Arc<std::sync::Mutex<Vec<std::time::Instant>>>,
    pub public_attempts: Arc<std::sync::Mutex<Vec<std::time::Instant>>>,
}
impl App {
    pub async fn blocking<T: Send + 'static>(
        &self,
        f: impl FnOnce(Store) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let permit = self
            .work
            .clone()
            .acquire_owned()
            .await
            .map_err(Error::internal)?;
        let store = self.store.clone();
        let context = opentelemetry::Context::current();
        tokio::task::spawn_blocking(move || {
            let _context = context.attach();
            let _permit = permit;
            f(store)
        })
        .await
        .map_err(Error::internal)?
    }
    pub async fn compile(&self, spec: &Spec) -> Result<String> {
        crate::telemetry::operation("artifact.compile", vec![], self.compile_source(spec)).await
    }
    async fn compile_source(&self, spec: &Spec) -> Result<String> {
        let _permit = self.builds.acquire().await.map_err(Error::internal)?;
        let mut command = Command::new(self.config.node());
        command
            .arg("--max-old-space-size=192")
            .arg(self.config.app_dir.join("scripts/compile.mjs"))
            .current_dir(&self.config.app_dir)
            .env_clear()
            .env("PATH", std::env::var("PATH").unwrap_or_default())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        #[cfg(windows)]
        for key in ["SystemRoot", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(key) {
                command.env(key, value);
            }
        }
        let mut child = command.spawn()?;
        let mut stdin = child.stdin.take().unwrap();
        let input =
            serde_json::to_vec(&json!({"source":spec.source,"components":spec.components}))?;
        // Write and drain output concurrently; diagnostics can fill the stderr pipe.
        let writer = tokio::spawn(async move { stdin.write_all(&input).await });
        let output = tokio::time::timeout(Duration::from_secs(15), child.wait_with_output())
            .await
            .map_err(|_| Error::bad("Frontend compilation timed out"))??;
        writer.await.map_err(Error::internal)??;
        if !output.status.success() {
            let error = String::from_utf8_lossy(&output.stderr);
            return Err(Error::bad(format!(
                "JSX compilation failed: {}",
                error.chars().take(4000).collect::<String>()
            )));
        }
        String::from_utf8(output.stdout).map_err(Error::internal)
    }
    pub async fn tool(&self, name: &str, args: Value) -> Result<Value> {
        let Some(backend) = &self.backend else {
            return self.dispatch(name, args).await;
        };
        let tools = crate::mcp::tools();
        let known = tools
            .as_array()
            .is_some_and(|items| items.iter().any(|t| t["name"] == name));
        let result = crate::telemetry::operation(
            "artifact.tool",
            vec![opentelemetry::KeyValue::new(
                "mcp.tool.name",
                if known { name } else { "unknown" }.to_owned(),
            )],
            self.dispatch(name, args),
        )
        .await;
        backend.tool_finished(result.is_ok());
        result
    }
    async fn dispatch(&self, name: &str, args: Value) -> Result<Value> {
        if crate::review::handles(name) {
            return crate::review::call(self, name, args).await;
        }
        match name {
            "subscribe_artifact_state" => crate::live::subscribe(self, args).await,
            "open_artifact_test" => crate::preview::open(self, string(&args, "artifact_id")?).await,
            "close_artifact_test" => crate::preview::close(self, &string(&args, "session_id")?),
            "list_artifact_templates" => Ok(crate::templates::list()),
            "get_artifact_template" => Ok(serde_json::to_value(crate::templates::get(&string(
                &args,
                "template_id",
            )?)?)?),
            "run_artifact_action" => {
                let mut args = args;
                let id = string(&args, "artifact_id")?;
                args.as_object_mut().unwrap().remove("artifact_id");
                let call = serde_json::from_value(args)?;
                let actor = store::Actor::owner(&self.config.username);
                self.blocking(move |s| s.action(&id, call, &actor)).await
            }
            "create_artifact" | "create_artifact_from_template" => {
                let (c, template): (Create, _) = if name == "create_artifact" {
                    (serde_json::from_value(args)?, None)
                } else {
                    let request = serde_json::from_value(args)?;
                    let actor = store::Actor::owner(&self.config.username);
                    let (create, reference) = self
                        .blocking(move |_| crate::templates::instantiate(request, &actor))
                        .await?;
                    (create, Some(reference))
                };
                let presentation = c.kind == Kind::Presentation;
                if presentation
                    && (!c.source.is_empty()
                        || !c.css.is_empty()
                        || !c.components.is_empty()
                        || !c.actions.is_empty()
                        || c.initial_state != json!({}))
                {
                    return Err(Error::bad(
                        "Presentations accept title and slides only; the server supplies controls and styling",
                    ));
                }
                let mut components = if presentation {
                    Default::default()
                } else {
                    crate::components::defaults()
                };
                components.extend(c.components);
                let spec = Spec {
                    template,
                    kind: c.kind,
                    source: if presentation {
                        crate::presentation::source(&c.slides)?
                    } else {
                        c.source
                    },
                    css: if presentation {
                        crate::presentation::CSS.into()
                    } else {
                        c.css
                    },
                    slides: c.slides,
                    title: c.title,
                    actions: c.actions,
                    assets: vec![],
                    components,
                };
                store::validate_spec(&spec)?;
                if spec.slides.iter().any(|s| s.image_asset_id.is_some()) {
                    return Err(Error::bad(
                        "Create the presentation first, upload its image, then update slides",
                    ));
                }
                let bundle = self.compile(&spec).await?;
                self.blocking(move |s| s.create(spec, c.initial_state, &bundle))
                    .await
            }
            "update_artifact" | "update_components" => {
                let u: Update = serde_json::from_value(args)?;
                let id = u.artifact_id.clone();
                let (mut spec, old_bundle) = self
                    .blocking(move |s| s.snapshot_for_edit(&id, u.expected_version))
                    .await?;
                if spec.kind == Kind::Presentation
                    && (u.source.is_some() || u.css.is_some() || u.components.is_some())
                {
                    return Err(Error::bad(
                        "Presentation controls are server-owned; update slides instead",
                    ));
                }
                if spec.kind == Kind::App && u.slides.is_some() {
                    return Err(Error::bad("Only presentations accept slides"));
                }
                let recompile = u.source.is_some() || u.components.is_some() || u.slides.is_some();
                if let Some(slides) = u.slides {
                    for slide in &slides {
                        if let Some(id) = &slide.image_asset_id
                            && !spec
                                .assets
                                .iter()
                                .any(|a| &a.id == id && a.mime.starts_with("image/"))
                        {
                            return Err(Error::bad(
                                "Slide image must be an image uploaded to this artifact",
                            ));
                        }
                    }
                    spec.source = crate::presentation::source(&slides)?;
                    spec.slides = slides;
                }
                if let Some(title) = u.title {
                    spec.title = title;
                }
                if let Some(source) = u.source {
                    spec.source = source;
                }
                if let Some(css) = u.css {
                    spec.css = css;
                }
                if let Some(patch) = u.components {
                    for (path, source) in patch {
                        if !crate::components::valid_path(&path) {
                            return Err(Error::bad("Invalid component path"));
                        }
                        if let Some(source) = source {
                            spec.components.insert(path, source);
                        } else {
                            spec.components.remove(&path);
                        }
                    }
                }
                store::validate_spec(&spec)?;
                let bundle = if recompile {
                    self.compile(&spec).await?
                } else {
                    old_bundle
                };
                self.blocking(move |s| {
                    s.save_version(&u.artifact_id, u.expected_version, &spec, &bundle)
                })
                .await
            }
            "register_action" => {
                let r: Register = serde_json::from_value(args)?;
                self.blocking(move |s| s.register(r)).await
            }
            "upload_asset" => {
                let u: Upload = serde_json::from_value(args)?;
                self.blocking(move |s| s.upload(u)).await
            }
            "get_artifact" => {
                let id = string(&args, "artifact_id")?;
                let version = args
                    .get("version")
                    .map(|v| {
                        v.as_i64()
                            .ok_or_else(|| Error::bad("version must be an integer"))
                    })
                    .transpose()?;
                let mut result = self.blocking(move |s| s.get(&id, version, true)).await?;
                if let Some(files) = result["spec"].as_object_mut().unwrap().remove("components") {
                    result["component_files"] = json!(
                        files
                            .as_object()
                            .map(|m| m.keys().cloned().collect::<Vec<_>>())
                            .unwrap_or_default()
                    );
                }
                Ok(result)
            }
            "list_components" | "get_component" => {
                let version = args.get("version").and_then(Value::as_i64);
                let (version, files) =
                    if let Some(id) = args.get("artifact_id").and_then(Value::as_str) {
                        let id = id.to_owned();
                        let (v, spec, _) = self.blocking(move |s| s.snapshot(&id, version)).await?;
                        (Some(v), spec.components)
                    } else {
                        (None, crate::components::defaults())
                    };
                if name == "get_component" {
                    let path = string(&args, "path")?;
                    let source = files.get(&path).ok_or_else(Error::missing)?;
                    Ok(
                        json!({"artifact_id":args.get("artifact_id"),"version":version,"path":path,"source":source}),
                    )
                } else {
                    Ok(
                        json!({"artifact_id":args.get("artifact_id"),"version":version,"files":files.keys().collect::<Vec<_>>(),"imports":"@/components/ui/<name>, @/lib/utils; edit files with update_components"}),
                    )
                }
            }
            "list_artifacts" => {
                let filter = serde_json::from_value(args)?;
                self.blocking(move |s| s.search(filter)).await
            }
            "pin_artifact" => {
                let id = string(&args, "artifact_id")?;
                let pinned = args["pinned"]
                    .as_bool()
                    .ok_or_else(|| Error::bad("pinned must be boolean"))?;
                self.blocking(move |s| s.pin(&id, pinned)).await
            }
            "list_artifact_types" => Ok(
                json!({"limits":{"max_artifact_bytes":self.config.max_artifact_bytes,"max_asset_bytes":self.config.max_asset_bytes},"types":[{"kind":"app","description":"Custom React app with actions and saved state"},{"kind":"presentation","description":"Slides with server-owned navigation, overview, notes, and keyboard controls. Supply slides; source, CSS, actions, and components are not accepted.","layouts":["cover","content","columns","image"],"max_slides":100}]}),
            ),
            "create_share" => {
                let id = string(&args, "artifact_id")?;
                let name = string(&args, "name")?;
                let can_edit = match args.get("can_edit") {
                    None => true,
                    Some(v) => v
                        .as_bool()
                        .ok_or_else(|| Error::bad("can_edit must be boolean"))?,
                };
                self.blocking(move |s| s.create_share(&id, &name, can_edit))
                    .await
            }
            "revoke_share" => {
                let id = string(&args, "share_id")?;
                self.blocking(move |s| s.revoke(&id)).await
            }
            "get_building_skill" => Ok(
                json!({"skill":include_str!("../skills/build-artifact/SKILL.md"),"example":include_str!("../skills/build-artifact/references/example.md"),"components":include_str!("../skills/build-artifact/references/components.md")}),
            ),
            _ => Err(Error::bad("Unknown tool")),
        }
    }
}
pub fn string(args: &Value, key: &str) -> Result<String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| Error::bad(format!("Missing string: {key}")))
}
