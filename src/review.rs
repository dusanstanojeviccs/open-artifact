use crate::{
    error::{Error, Result},
    mcp::tool,
    preview,
    service::{App, string},
    store::Store,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::{process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, sync::Semaphore};

const NAMES: [&str; 8] = [
    "save_project_reference",
    "get_project_reference",
    "save_artifact_check",
    "list_artifact_checks",
    "test_artifact_ui",
    "run_artifact_checks",
    "review_artifact_design",
    "attach_project_reference",
];
pub fn handles(name: &str) -> bool {
    NAMES.contains(&name)
}

pub fn tools() -> Vec<Value> {
    let name = json!({"type":"string","minLength":1,"maxLength":80});
    let id = json!({"type":"string","format":"uuid"});
    let viewport = json!({"type":"object","properties":{"width":{"type":"integer","minimum":240,"maximum":1920},"height":{"type":"integer","minimum":240,"maximum":1440}},"required":["width","height"],"additionalProperties":false});
    let text = json!({"type":"string","maxLength":500});
    let paths = json!({"type":"array","maxItems":32,"items":text});
    let mut variants = vec![
        json!({"type":"object","properties":{"op":{"const":"reload"}},"required":["op"],"additionalProperties":false}),
    ];
    for op in ["click", "fill", "press", "visible", "text"] {
        let mut props = json!({"op":{"const":op},"role":{"type":"string","pattern":"^[a-z]+$","maxLength":32},"name":text});
        let mut required = vec!["op", "role", "name"];
        if matches!(op, "text" | "press" | "fill") {
            props["value"] = text.clone();
            required.push("value");
        }
        variants.push(json!({"type":"object","properties":props,"required":required,"additionalProperties":false}));
    }
    let steps = json!({"type":"array","items":{"oneOf":variants},"maxItems":20});
    let names = json!({"type":"array","minItems":1,"maxItems":4,"uniqueItems":true,"items":name});
    let which = json!({"artifact_id":id,"names":names});
    vec![
        tool(
            NAMES[0],
            "Save or replace a named project reference before building. Supply a viewport-sized PNG screenshot at 1x, repository component/style paths, asset paths and design notes. Paths are provenance only.",
            json!({"name":name,"viewport":viewport,"png_base64":{"type":"string","maxLength":4194304},"components":paths,"styles":paths,"assets":paths,"notes":{"type":"string","maxLength":4000}}),
            vec![
                "name",
                "viewport",
                "png_base64",
                "components",
                "styles",
                "assets",
            ],
            false,
        ),
        tool(
            NAMES[1],
            "Retrieve the reference image and its design provenance by name. Omit name to list references; supply artifact_id to list its attachments.",
            json!({"name":name,"artifact_id":id}),
            vec![],
            true,
        ),
        tool(
            NAMES[2],
            "Save or replace a named browser flow on an artifact across revisions. Use exact accessible role/name, visible or text assertions, and reload for persistence.",
            json!({"artifact_id":id,"name":name,"steps":steps,"viewport":viewport}),
            vec!["artifact_id", "name", "steps", "viewport"],
            false,
        ),
        tool(
            NAMES[3],
            "List saved checks, viewports and steps for an artifact.",
            json!({"artifact_id":id}),
            vec!["artifact_id"],
            true,
        ),
        tool(
            NAMES[4],
            "Run browser steps on a fresh isolated copy. Returns a screenshot image, accessibility tree, completed steps and runtime errors. Omit steps to inspect the first view.",
            json!({"artifact_id":id,"steps":steps,"viewport":viewport}),
            vec!["artifact_id"],
            true,
        ),
        tool(
            NAMES[5],
            "Replay up to four saved checks, each on a separate fresh copy of the current artifact. Omit names to run all (up to four). Returns per-check outcomes and a labeled screenshot sheet.",
            which,
            vec!["artifact_id"],
            true,
        ),
        tool(
            NAMES[6],
            "Compare a project reference and named artifact states side by side. Replays saved checks at the reference viewport and returns a labeled image.",
            json!({"artifact_id":id,"reference":name,"names":names}),
            vec!["artifact_id", "reference", "names"],
            true,
        ),
        tool(
            NAMES[7],
            "Attach a saved project reference to an artifact across revisions.",
            json!({"artifact_id":id,"name":name}),
            vec!["artifact_id", "name"],
            false,
        ),
    ]
}

fn image(data: String, mime: &str) -> Value {
    json!({"type":"image","mimeType":mime,"data":data})
}
fn reference(store: &Store, name: &str) -> Result<Value> {
    let (meta, bytes): (String, Vec<u8>) = store
        .catalog()?
        .query_row(
            "SELECT metadata,png FROM project_references WHERE name=?1",
            [name],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(Error::missing)?;
    let mut result: Value = serde_json::from_str(&meta)?;
    result["image"] = image(STANDARD.encode(bytes), "image/png");
    Ok(result)
}
fn save_reference(store: &Store, mut args: Value) -> Result<Value> {
    let encoded = args.as_object_mut().unwrap().remove("png_base64").unwrap();
    let png = STANDARD
        .decode(encoded.as_str().unwrap())
        .map_err(|_| Error::bad("Invalid PNG base64"))?;
    let vp = &args["viewport"];
    let invalid_png = |_| Error::bad("Supply a complete, static PNG screenshot");
    let mut decoder = png::Decoder::new(std::io::Cursor::new(&png));
    decoder.set_limits(png::Limits {
        bytes: 32 * 1024 * 1024,
    });
    let mut reader = decoder.read_info().map_err(invalid_png)?;
    let info = reader.info();
    if Some(u64::from(info.width)) != vp["width"].as_u64()
        || Some(u64::from(info.height)) != vp["height"].as_u64()
        || info.animation_control.is_some()
    {
        return Err(Error::bad(
            "Supply a static PNG whose pixel dimensions match the reference viewport",
        ));
    }
    while reader.next_row().map_err(invalid_png)?.is_some() {}
    reader.finish().map_err(invalid_png)?;
    let name = string(&args, "name")?;
    let db = store.catalog()?;
    let n = db.execute(
        "INSERT INTO project_references
         SELECT ?1,?2,?3 WHERE (SELECT COUNT(*) FROM project_references)<64
            OR EXISTS(SELECT 1 FROM project_references WHERE name=?1)
         ON CONFLICT(name) DO UPDATE SET metadata=excluded.metadata,png=excluded.png",
        params![name, args.to_string(), png],
    )?;
    if n == 0 {
        return Err(Error::bad(
            "Reference catalog is full; replace an existing named reference",
        ));
    }
    Ok(args)
}
fn checks(store: &Store, id: &str) -> Result<Vec<Value>> {
    store.artifact(id)?;
    let db = store.catalog()?;
    let mut stmt =
        db.prepare("SELECT definition FROM artifact_checks WHERE artifact_id=?1 ORDER BY name")?;
    let rows = stmt.query_map([id], |r| r.get::<_, String>(0))?;
    rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
}

pub async fn call(app: &App, name: &str, args: Value) -> Result<Value> {
    // Also validate the REST entry point, which calls App::tool directly.
    let definition = tools().into_iter().find(|t| t["name"] == name).unwrap();
    if !jsonschema::is_valid(&definition["inputSchema"], &args) {
        return Err(Error::bad("Invalid review tool arguments"));
    }
    if name == "save_project_reference" {
        return app.blocking(move |s| save_reference(&s, args)).await;
    }
    if name == "get_project_reference" {
        return app
            .blocking(move |s| {
                let db = s.catalog()?;
                let artifact = args["artifact_id"].as_str();
                if let Some(id) = artifact {
                    s.artifact(id)?;
                }
                let mut query = db.prepare(
                    "SELECT name FROM project_references WHERE (?1 IS NULL OR name IN
                    (SELECT name FROM artifact_references WHERE artifact_id=?1)) ORDER BY name",
                )?;
                let names = query
                    .query_map([artifact], |r| r.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                if let Some(name) = args["name"].as_str() {
                    if !names.iter().any(|n| n == name) {
                        return Err(Error::missing());
                    }
                    return reference(&s, name);
                }
                Ok(json!({"names":names}))
            })
            .await;
    }
    let id = string(&args, "artifact_id")?;
    if name == "attach_project_reference" {
        return app
            .blocking(move |s| {
                s.artifact(&id)?;
                let name = string(&args, "name")?;
                let n = s.catalog()?.execute(
                    "INSERT INTO artifact_references SELECT ?1,name FROM project_references
                 WHERE name=?2 ON CONFLICT DO UPDATE SET name=excluded.name",
                    params![id, name],
                )?;
                if n == 0 {
                    return Err(Error::missing());
                }
                Ok(args)
            })
            .await;
    }
    if name == "save_artifact_check" {
        return app
            .blocking(move |s| {
                s.artifact(&id)?;
                let name = string(&args, "name")?;
                let n = s.catalog()?.execute(
                    "INSERT INTO artifact_checks SELECT ?1,?2,?3
                 WHERE (SELECT COUNT(*) FROM artifact_checks WHERE artifact_id=?1)<32
                    OR EXISTS(SELECT 1 FROM artifact_checks WHERE artifact_id=?1 AND name=?2)
                 ON CONFLICT(artifact_id,name) DO UPDATE SET definition=excluded.definition",
                    params![id, name, args.to_string()],
                )?;
                if n == 0 {
                    return Err(Error::bad("An artifact can store up to 32 named checks"));
                }
                Ok(args)
            })
            .await;
    }
    let mut flows = if name == "test_artifact_ui" {
        vec![
            json!({"name":"Artifact","viewport":args.get("viewport").cloned().unwrap_or(json!({"width":1280,"height":800})),"steps":args.get("steps").cloned().unwrap_or(json!([]))}),
        ]
    } else {
        let artifact = id.clone();
        let all = app.blocking(move |s| checks(&s, &artifact)).await?;
        if name == "list_artifact_checks" {
            return Ok(json!({"checks":all}));
        }
        if let Some(names) = args["names"].as_array() {
            names
                .iter()
                .map(|n| {
                    all.iter()
                        .find(|f| f["name"] == *n)
                        .cloned()
                        .ok_or_else(|| Error::bad(format!("Unknown check {n}")))
                })
                .collect::<Result<Vec<_>>>()?
        } else {
            all
        }
    };
    if flows.is_empty() || flows.len() > 4 {
        return Err(Error::bad("Select between one and four named checks"));
    }
    let reference = if let Some(name) = args["reference"].as_str() {
        let key = name.to_owned();
        let r = app.blocking(move |s| reference(&s, &key)).await?;
        for f in &mut flows {
            f["viewport"] = r["viewport"].clone();
        }
        Some(r)
    } else {
        None
    };
    static BROWSERS: Semaphore = Semaphore::const_new(2);
    let _slot = BROWSERS
        .try_acquire()
        .map_err(|_| Error::bad("Browser workers are busy; retry shortly"))?;
    let mut sessions = Vec::new();
    let result = async {
        let mut baseline = None;
        for flow in &mut flows {
            let session = preview::open(app, id.clone()).await?;
            sessions.push(string(&session, "session_id")?);
            let snapshot = (
                session["version"].as_i64().unwrap(),
                session["revision"].as_i64().unwrap(),
            );
            if baseline
                .replace(snapshot)
                .is_some_and(|previous| previous != snapshot)
            {
                return Err(Error::conflict());
            }
            flow["url"] = json!(format!(
                "{}{}",
                app.config.public_url,
                session["url"].as_str().unwrap()
            ));
        }
        let mut result = browser(app, json!({"flows":flows,"reference":reference})).await?;
        let (version, revision) = baseline.unwrap();
        result["version"] = json!(version);
        result["revision"] = json!(revision);
        Ok(result)
    }
    .await;
    for session in sessions {
        preview::close(app, &session)?;
    }
    result
}

async fn browser(app: &App, input: Value) -> Result<Value> {
    let mut cmd = Command::new(app.config.node());
    cmd.arg(app.config.app_dir.join("scripts/review-browser.mjs"))
        .current_dir(&app.config.app_dir)
        .env_clear()
        .env("PATH", std::env::var_os("PATH").unwrap_or_default())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    for key in [
        "ARTIFACT_CHROMIUM",
        "ARTIFACT_FIREFOX",
        "TMPDIR",
        "HOME",
        "PLAYWRIGHT_BROWSERS_PATH",
        "SYSTEMROOT",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "LOCALAPPDATA",
        "USERPROFILE",
        "TEMP",
        "TMP",
    ] {
        if let Some(v) = std::env::var_os(key) {
            cmd.env(key, v);
        }
    }
    let mut child = cmd.spawn()?;
    let mut stdin = child.stdin.take().unwrap();
    let bytes = serde_json::to_vec(&input)?;
    let writer = tokio::spawn(async move { stdin.write_all(&bytes).await });
    let output = tokio::time::timeout(Duration::from_secs(52), child.wait_with_output())
        .await
        .map_err(|_| Error::bad("Browser review timed out; run fewer steps"))??;
    writer.await.map_err(Error::internal)??;
    let result: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| Error::bad("Browser worker stopped before returning a report"))?;
    if let Some(message) = result["error"].as_str() {
        return Err(Error::bad(message));
    }
    Ok(result)
}
