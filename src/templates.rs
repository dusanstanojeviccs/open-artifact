use crate::{
    error::{Error, Result},
    store::{Action, Actor, Create, Kind},
};
use include_dir::{Dir, include_dir};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::LazyLock};

static FILES: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/src/templates");
static REGISTRY: LazyLock<BTreeMap<String, Template>> = LazyLock::new(|| {
    FILES
        .dirs()
        .map(|dir| {
            let path = dir.path().join("manifest.json");
            let file = FILES.get_file(&path).expect("missing template manifest");
            let template: Template = serde_json::from_slice(file.contents())
                .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            assert_eq!(dir.path().to_str(), Some(template.id.as_str()));
            (template.id.clone(), template)
        })
        .collect()
});

#[derive(Clone, Serialize, Deserialize)]
pub struct TemplateRef {
    pub id: String,
    pub version: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Template {
    id: String,
    version: u32,
    name: String,
    description: String,
    engine: Kind,
    pub input_schema: Value,
    example: Value,
    interaction: String,
    actions: BTreeMap<String, ActionContract>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct ActionContract {
    description: String,
    input_schema: Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Instantiate {
    template_id: String,
    title: String,
    data: Value,
}
pub fn list() -> Value {
    json!({"templates": REGISTRY.values().map(|t| json!({"id":t.id,"version":t.version,"name":t.name,"description":t.description})).collect::<Vec<_>>()})
}
pub fn get(id: &str) -> Result<&'static Template> {
    REGISTRY
        .get(id)
        .ok_or_else(|| Error::bad(format!("Unknown artifact template: {id}")))
}
impl Template {
    fn file(&self, name: &str) -> Option<&'static str> {
        FILES
            .get_file(format!("{}/{name}", self.id))?
            .contents_utf8()
    }
    fn required_file(&self, name: &str) -> Result<&'static str> {
        self.file(name)
            .ok_or_else(|| Error::internal(format!("Missing template file {}/{name}", self.id)))
    }
}
pub fn instantiate(args: Instantiate, actor: &Actor) -> Result<(Create, TemplateRef)> {
    let template = get(&args.template_id)?;
    let validator = jsonschema::validator_for(&template.input_schema).map_err(Error::internal)?;
    if let Err(e) = validator.validate(&args.data) {
        return Err(Error::bad(format!(
            "Invalid template data at {}: {e}",
            e.instance_path()
        )));
    }
    let mut create: Create =
        serde_json::from_value(json!({"title":args.title,"kind":template.engine}))?;
    match template.engine {
        Kind::Presentation => create.slides = serde_json::from_value(args.data["slides"].clone())?,
        Kind::App => {
            create.source = template.required_file("App.jsx")?.into();
            create.css = template.file("style.css").unwrap_or_default().into();
            create.initial_state = match template.file("initialize.js") {
                Some(source) => {
                    crate::sandbox::execute(
                        source,
                        &json!({}),
                        &args.data,
                        &serde_json::to_value(actor)?,
                    )?
                    .state
                }
                None => args.data,
            };
            for (name, contract) in &template.actions {
                create.actions.insert(
                    name.clone(),
                    Action {
                        source: template
                            .required_file(&format!("actions/{name}.js"))?
                            .into(),
                        input_schema: contract.input_schema.clone(),
                    },
                );
            }
        }
    }
    Ok((
        create,
        TemplateRef {
            id: template.id.clone(),
            version: template.version,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_bundled_examples_instantiate() {
        for t in REGISTRY.values() {
            let (c, _) = instantiate(
                Instantiate {
                    template_id: t.id.clone(),
                    title: t.name.clone(),
                    data: t.example.clone(),
                },
                &Actor::owner("owner"),
            )
            .unwrap();
            for (name, action) in c.actions {
                crate::store::validate_action(&name, &action).unwrap();
            }
            match c.kind {
                Kind::App => assert!(!c.source.is_empty() && c.initial_state.is_object()),
                Kind::Presentation => {
                    crate::presentation::source(&c.slides).unwrap();
                }
            }
        }
    }
}
