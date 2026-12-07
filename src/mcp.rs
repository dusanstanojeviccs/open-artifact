use crate::{auth, error::Result, service::App};
use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

pub(crate) fn tool(
    name: &str,
    description: &str,
    properties: Value,
    required: Vec<&str>,
    read_only: bool,
) -> Value {
    json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false},"annotations":{"readOnlyHint":read_only,"destructiveHint":name == "run_artifact_action","idempotentHint":read_only || name == "run_artifact_action","openWorldHint":false}})
}
pub fn tools() -> Value {
    let s = json!({"type":"string"});
    let n = json!({"type":"integer","minimum":1});
    let id = json!({"type":"string","format":"uuid"});
    let mut list = json!([
        tool(
            "get_building_skill",
            "Read this first: complete React/JSX + JavaScript action authoring skill and example, including routing and isolation.",
            json!({}),
            vec![],
            true
        ),
        tool(
            "create_artifact",
            "Create a React artifact with a separate SQLite database. Returns UUID, version and URL. Read get_building_skill first. For kind=app supply source (JSX default export) and initial_state. For kind=presentation supply slides only; the server owns all controls and styling.",
            json!({"title":s,"source":s,"css":s,"initial_state":{"type":"object"},"actions":{"type":"object","additionalProperties":{"type":"object","properties":{"source":s,"input_schema":{"type":"object"}},"required":["source","input_schema"],"additionalProperties":false}}}),
            vec!["title"],
            false
        ),
        tool(
            "update_artifact",
            "Publish a new immutable code version; preserves live state and registered actions/assets. expected_version prevents lost edits.",
            json!({"artifact_id":id,"expected_version":n,"title":s,"source":s,"css":s}),
            vec!["artifact_id", "expected_version"],
            false
        ),
        tool(
            "register_action",
            "Create or replace a named backend JavaScript function body (state,input,actor) returning the next JSON state object. Publishes a new version. No I/O; 100ms/16MB limits.",
            json!({"artifact_id":id,"expected_version":n,"name":s,"source":s,"input_schema":{"type":"object"}}),
            vec![
                "artifact_id",
                "expected_version",
                "name",
                "source",
                "input_schema"
            ],
            false
        ),
        tool(
            "upload_asset",
            "Upload a base64 image/video/audio asset (subject to configured asset and artifact byte limits). Returns immutable asset UUID for useAsset(id); publishes a new version.",
            json!({"artifact_id":id,"expected_version":n,"name":s,"mime":s,"data_base64":s}),
            vec![
                "artifact_id",
                "expected_version",
                "name",
                "mime",
                "data_base64"
            ],
            false
        ),
        tool(
            "get_artifact",
            "Read source, actions, asset manifest, current shared state/revision, and version history. Optional version selects historical code, never historical state.",
            json!({"artifact_id":id,"version":n}),
            vec!["artifact_id"],
            true
        ),
        tool(
            "list_artifacts",
            "Search owned artifacts by title or UUID substring and/or exact artifact_type. Each result includes artifact_type (template ID, or app/presentation for artifacts created without a template) and kind (rendering engine). Omit filters to list all.",
            json!({"query":s,"artifact_type":s}),
            vec![],
            true
        ),
        tool(
            "create_share",
            "Create a named recipient's share with a unique secret code. The recipient name is server-assigned. Send the invitation_url to the recipient. Its fragment includes the access code.",
            json!({"artifact_id":id,"name":s,"can_edit":{"type":"boolean","default":true}}),
            vec!["artifact_id", "name"],
            false
        ),
        tool(
            "revoke_share",
            "Revoke a share and immediately disable all its existing sessions.",
            json!({"share_id":id}),
            vec!["share_id"],
            false
        )
    ]);
    let slides = &crate::templates::get("presentation")
        .expect("bundled presentation template")
        .input_schema["properties"]["slides"];
    let file_map = json!({"type":"object","additionalProperties":{"type":"string"}});
    let patch = json!({"type":"object","additionalProperties":{"type":["string","null"]}});
    for item in list.as_array_mut().unwrap() {
        if item["name"] == "create_artifact" {
            item["inputSchema"]["properties"]["components"] = file_map.clone();
            item["inputSchema"]["properties"]["kind"] =
                json!({"type":"string","enum":["app","presentation"],"default":"app"});
            item["inputSchema"]["properties"]["slides"] = slides.clone();
        }
        if item["name"] == "update_artifact" {
            item["inputSchema"]["properties"]["components"] = patch.clone();
            item["inputSchema"]["properties"]["slides"] = slides.clone();
        }
    }
    list.as_array_mut().unwrap().extend([
        tool("list_artifact_templates","Discover bundled templates. Read get_artifact_template for the selected template's data schema and interaction guide.",json!({}),vec![],true),
        tool("get_artifact_template","Read the creation schema, example, supported actions and editing workflow.",json!({"template_id":s}),vec!["template_id"],true),
        tool("create_artifact_from_template","Create an independent artifact from structured template data. Read get_artifact_template first.",json!({"template_id":s,"title":s,"data":{"type":"object"}}),vec!["template_id","title","data"],false),
        tool("subscribe_artifact_state","Subscribe to committed state. Omit cursor for an initial snapshot. Repeat with its cursor to wait for the next snapshot; resume the same way after a disconnect. A timeout returns the same cursor.",json!({"artifact_id":id,"cursor":{"type":"object","properties":{"version":n,"revision":{"type":"integer","minimum":0}},"required":["version","revision"],"additionalProperties":false},"timeout_seconds":{"type":"integer","minimum":0,"maximum":30}}),vec!["artifact_id"],true),
        tool("run_artifact_action","Run a registered action as the owner. Read get_artifact for the current action schemas, version and revision. Reuse the same UUID for retries of the identical call.",json!({"artifact_id":id,"action":s,"input":{},"expected_version":n,"expected_revision":{"type":"integer","minimum":0},"request_id":id}),vec!["artifact_id","action","input","expected_version","expected_revision","request_id"],false),
        tool("open_artifact_test","Open an isolated, editable copy of the current artifact for 15 minutes. Open the private returned URL in a local browser or Playwright. Inspect the iframe, click controls, take screenshots and reload to verify persistence. Test actions only change the copy.",json!({"artifact_id":id}),vec!["artifact_id"],false),
        tool("close_artifact_test","Discard a browser test copy and invalidate its private link.",json!({"session_id":s}),vec!["session_id"],false),
        tool("list_artifact_types","List supported artifact types and built-in presentation behavior.",json!({}),vec![],true),
        tool("pin_artifact","Pin or unpin an artifact in the owner's library. Does not change its version or state.",json!({"artifact_id":id,"pinned":{"type":"boolean"}}),vec!["artifact_id","pinned"],false),
        tool("list_components","List editable shadcn UI and helper files. Without artifact_id lists the bundled defaults; with artifact_id lists that artifact's versioned copies.",json!({"artifact_id":id,"version":n}),vec![],true),
        tool("get_component","Read one component's actual TSX/JSX source before editing it. Without artifact_id reads the default catalog; with artifact_id reads only that artifact's selected version.",json!({"artifact_id":id,"version":n,"path":s}),vec!["path"],true),
        tool("update_components","Atomically patch component source and optionally App source/CSS in one artifact. Keys are virtual paths such as components/ui/button.tsx; values are source or null to delete. Builds before publishing; never changes other artifacts. Use get_component first. JS/JSX/TS/TSX, Tailwind and pinned shadcn dependencies are supported.",json!({"artifact_id":id,"expected_version":n,"components":patch,"source":s,"css":s}),vec!["artifact_id","expected_version","components"],false),
    ]);
    list.as_array_mut().unwrap().extend(crate::review::tools());
    list
}
pub async fn handle(State(app): State<App>, headers: HeaderMap, body: Bytes) -> Result<Response> {
    auth::owner(&app, &headers).await?;
    if headers
        .get("mcp-protocol-version")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| !matches!(v, "2025-03-26" | "2025-06-18" | "2025-11-25"))
    {
        return Ok((StatusCode::BAD_REQUEST,Json(json!({"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Supported MCP versions: 2025-03-26, 2025-06-18, 2025-11-25"}}))).into_response());
    }
    let request: Value =
        match serde_json::from_slice(&body) {
            Ok(v) => v,
            Err(_) => return Ok(Json(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            )
            .into_response()),
        };
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let error = |code, message: &str| {
        Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}))
            .into_response()
    };
    if request["jsonrpc"] != "2.0"
        || !request["method"].is_string()
        || !(id.is_null() || id.is_string() || id.is_number())
    {
        return Ok(error(-32600, "Invalid Request"));
    }
    if request.get("id").is_none() {
        return Ok(StatusCode::ACCEPTED.into_response());
    }
    let params = request.get("params").cloned().unwrap_or(json!({}));
    let result = match request["method"].as_str().unwrap() {
        "initialize" => {
            let requested = params["protocolVersion"].as_str().unwrap_or("");
            let version = if matches!(requested, "2025-03-26" | "2025-06-18" | "2025-11-25") {
                requested
            } else {
                "2025-11-25"
            };
            json!({"protocolVersion":version,"capabilities":{"tools":{},"resources":{},"prompts":{}},"serverInfo":{"name":"open-artifact","version":env!("CARGO_PKG_VERSION")},"instructions":"Read artifact://skill/build-artifact or call get_building_skill before creating an artifact. Discover reusable templates with list_artifact_templates. Follow committed state with subscribe_artifact_state. Use test_artifact_ui for a screenshot and interaction checks; compare project variations with review_artifact_design."})
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools":tools()}),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let all = tools();
            let Some(definition) = all.as_array().unwrap().iter().find(|t| t["name"] == name)
            else {
                return Ok(error(-32602, "Unknown tool"));
            };
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            if !jsonschema::is_valid(&definition["inputSchema"], &args) {
                return Ok(error(-32602, "Arguments do not match tool inputSchema"));
            }
            match app.tool(name, args).await {
                Ok(mut value) => {
                    if name == "subscribe_artifact_state" {
                        auth::owner(&app, &headers).await?;
                    }
                    for field in ["url", "invitation_url"] {
                        if let Some(path) = value[field].as_str() {
                            value[field] = json!(format!("{}{path}", app.config.public_url));
                        }
                    }
                    let image = if crate::review::handles(name) {
                        value
                            .as_object_mut()
                            .and_then(|object| object.remove("image"))
                    } else {
                        None
                    };
                    let mut content = vec![json!({"type":"text","text":value.to_string()})];
                    if let Some(image) = image {
                        content.push(image);
                    }
                    json!({"content":content,"structuredContent":value,"isError":false})
                }
                Err(e) if e.0 == StatusCode::CONFLICT => {
                    json!({"content":[{"type":"text","text":e.1}],"structuredContent":{"code":"conflict"},"isError":true})
                }
                Err(e) => json!({"content":[{"type":"text","text":e.1}],"isError":true}),
            }
        }
        "resources/list" => {
            json!({"resources":[{"uri":"artifact://skill/build-artifact","name":"build-artifact/SKILL.md","mimeType":"text/markdown","description":"Artifact authoring skill"},{"uri":"artifact://skill/example","name":"example.md","mimeType":"text/markdown","description":"Complete working React + action example"},{"uri":"artifact://skill/components","name":"components.md","mimeType":"text/markdown","description":"Editable shadcn components, dependencies, Tailwind and themes"}]})
        }
        "resources/read" => {
            let text = match params["uri"].as_str().unwrap_or("") {
                "artifact://skill/build-artifact" => {
                    include_str!("../skills/build-artifact/SKILL.md")
                }
                "artifact://skill/example" => {
                    include_str!("../skills/build-artifact/references/example.md")
                }
                "artifact://skill/components" => {
                    include_str!("../skills/build-artifact/references/components.md")
                }
                _ => return Ok(error(-32002, "Resource not found")),
            };
            json!({"contents":[{"uri":params["uri"],"mimeType":"text/markdown","text":text}]})
        }
        "prompts/list" => {
            json!({"prompts":[{"name":"build-artifact","description":"Build a stateful React artifact","arguments":[{"name":"request","description":"What to build","required":true}]}]})
        }
        "prompts/get" => {
            if params["name"] != "build-artifact" || !params["arguments"]["request"].is_string() {
                return Ok(error(-32602, "Unknown prompt or missing request"));
            }
            json!({"messages":[{"role":"user","content":{"type":"text","text":format!("{}\n\nBuild this artifact: {}",include_str!("../skills/build-artifact/SKILL.md"),params["arguments"]["request"].as_str().unwrap())}}]})
        }
        _ => return Ok(error(-32601, "Method not found")),
    };
    Ok(Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response())
}
