mod auth;
mod comments;
mod components;
mod config;
mod error;
mod live;
mod mcp;
mod oauth;
mod presentation;
mod preview;
mod review;
mod sandbox;
mod service;
mod store;
mod telemetry;
mod templates;
use crate::{
    config::Config,
    error::{Error, Result},
    service::App,
    store::{ActionCall, Store},
};
use axum::{
    Json, Router,
    body::Body,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tokio::sync::Semaphore;

#[tokio::main]
async fn main() {
    if std::env::args().any(|a| a == "--help" || a == "-h") {
        print!("{}", config::HELP);
        return;
    }
    if std::env::args().any(|a| a == "--version") {
        println!("open-artifact {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "open_artifact=info,tower_http=info".into()),
        )
        .init();
    if let Err(e) = run().await {
        eprintln!("{}", e.1);
        std::process::exit(1);
    }
}
async fn run() -> Result<()> {
    let config = Config::from_env()?;
    if std::env::args().any(|a| a == "--check-config") {
        println!("Configuration is valid");
        return Ok(());
    }
    if !config.app_dir.join("dist/shell.js").is_file() {
        return Err(Error::bad(
            "Run npm ci && npm run build before starting the server",
        ));
    }
    let backend = telemetry::Backend::from_env()?;
    let app = App {
        backend: backend.clone(),
        browser: telemetry::Browser::from_env()?,
        previews: Default::default(),
        store: Store::new(config.data_dir.clone())?
            .with_limits(config.max_artifact_bytes, config.max_asset_bytes),
        config: Arc::new(config),
        work: Arc::new(Semaphore::new(8)),
        live_slots: Arc::new(Semaphore::new(256)),
        builds: Arc::new(Semaphore::new(2)),
        login_attempts: Arc::new(Mutex::new(vec![])),
        public_attempts: Arc::new(Mutex::new(vec![])),
    };
    oauth::initialize(&app.store)?;
    app.store
        .bind_owner_credentials(&store::hash(&serde_json::to_string(&(
            &app.config.username,
            &app.config.password,
            &app.config.api_token,
            &app.config.public_url,
        ))?))?;
    let router = Router::new()
        .route("/healthz", get(|| async { Json(json!({"status":"ok"})) }))
        .route("/mcp", post(mcp::handle))
        .route(
            "/.well-known/oauth-protected-resource",
            get(oauth::resource_metadata),
        )
        .route(
            "/.well-known/oauth-protected-resource/mcp",
            get(oauth::resource_metadata),
        )
        .route(
            "/.well-known/oauth-authorization-server",
            get(oauth::metadata),
        )
        .route(
            "/oauth/register",
            post(oauth::register).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route(
            "/oauth/token",
            post(oauth::exchange).layer(DefaultBodyLimit::max(8192)),
        )
        .route(
            "/oauth/revoke",
            post(oauth::revoke).layer(DefaultBodyLimit::max(8192)),
        )
        .route("/oauth/authorize", get(index))
        .route("/oauth/complete", get(index))
        .route("/connections", get(index))
        .route(
            "/api/oauth/authorize",
            get(oauth::consent_details)
                .post(oauth::consent)
                .layer(DefaultBodyLimit::max(8192)),
        )
        .route("/api/oauth/connections", get(oauth::connections))
        .route("/api/oauth/connections/{id}", delete(oauth::disconnect))
        .route("/api/login", post(login).layer(DefaultBodyLimit::max(8192)))
        .route("/api/logout", post(logout))
        .route("/api/me", get(me))
        .route("/api/artifacts", get(list))
        .route("/api/artifacts/{id}/library", post(library_action))
        .route("/api/tools/{name}", post(tool))
        .route(
            "/api/shares/{id}/redeem",
            post(redeem).layer(DefaultBodyLimit::max(8192)),
        )
        .route(
            "/api/shares/{id}",
            delete(revoke)
                .patch(update_share)
                .layer(DefaultBodyLimit::max(8192)),
        )
        .route("/api/shares/{id}/rotate", post(rotate_share))
        .route("/api/artifacts/{id}", get(artifact))
        .route(
            "/api/artifacts/{id}/comments",
            get(comments::list)
                .post(comments::add)
                .layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/api/artifacts/{id}/opens", post(record_open))
        .route("/api/artifacts/{id}/live", get(live::upgrade))
        .route("/api/artifacts/{id}/bundle", get(bundle))
        .route(
            "/api/artifacts/{id}/actions",
            post(action).layer(DefaultBodyLimit::max(128 * 1024)),
        )
        .route("/api/artifacts/{id}/assets/{asset}", get(asset))
        .route(
            "/api/artifacts/{id}/shares",
            get(shares)
                .post(create_shares)
                .delete(revoke_all_shares)
                .layer(DefaultBodyLimit::max(8192)),
        )
        .route("/api/artifacts/{id}/export", get(export_artifact))
        .route(
            "/api/artifacts/{id}/sharing",
            axum::routing::patch(set_general_access).layer(DefaultBodyLimit::max(8192)),
        )
        .route(
            "/api/public/{id}/open",
            post(open_public).layer(DefaultBodyLimit::max(8192)),
        )
        .route("/frame", get(frame))
        .route("/static/{file}", get(static_file))
        .route("/", get(index))
        .route("/a/{id}", get(index))
        .route("/test/{id}", get(index))
        .route("/s/{id}", get(index))
        .route("/p/{id}", get(index))
        .layer(DefaultBodyLimit::max(
            app.config.max_asset_bytes.saturating_mul(4) / 3 + 4 * 1024 * 1024,
        ))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .layer(middleware::from_fn(oauth::public_headers))
        .layer(
            tower_http::trace::TraceLayer::new_for_http().make_span_with(|req: &Request| {
                let route = req
                    .extensions()
                    .get::<axum::extract::MatchedPath>()
                    .map_or("UNMATCHED", |p| p.as_str());
                tracing::info_span!("request", method = %req.method(), route)
            }),
        )
        .with_state(app.clone());
    let router = if let Some(b) = backend.clone() {
        router.layer(middleware::from_fn_with_state(b, telemetry::request))
    } else {
        router
    };
    let addr = std::net::SocketAddr::new(app.config.host.parse().unwrap(), app.config.port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr,"open-artifact ready");
    let result = axum::serve(
        listener,
        router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await
    .map_err(Error::internal);
    if let Some(backend) = backend {
        tokio::task::spawn_blocking(move || backend.shutdown())
            .await
            .map_err(Error::internal)?;
    }
    result
}
async fn shutdown() {
    #[cfg(unix)]
    {
        let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("signal handler");
        tokio::select! {_ = tokio::signal::ctrl_c()=>{},_ = term.recv()=>{}}
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
const DEFAULT_CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
async fn guard(State(app): State<App>, req: Request, next: Next) -> Response {
    if !app.config.allow_outside_requests {
        let peer = req.extensions().get::<ConnectInfo<std::net::SocketAddr>>();
        let host = req
            .headers()
            .get("host")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<http::uri::Authority>().ok());
        if !peer.is_some_and(|p| p.0.ip().is_loopback())
            || !host.is_some_and(|h| config::local_host(h.host()))
            || req.headers().contains_key("forwarded")
            || req.headers().contains_key("x-forwarded-for")
            || req.headers().contains_key("x-forwarded-host")
        {
            return Error(
                StatusCode::FORBIDDEN,
                "This server accepts local requests only".into(),
                None,
            )
            .into_response();
        }
    }
    if req.uri().path().starts_with("/api/") || req.uri().path() == "/mcp" {
        let headers = req.headers();
        if headers
            .get("origin")
            .is_some_and(|v| v.to_str().ok() != Some(&app.config.public_url))
            || headers
                .get("sec-fetch-site")
                .is_some_and(|v| v == "cross-site")
        {
            return Error(StatusCode::FORBIDDEN, "Origin not allowed".into(), None).into_response();
        }
        // Authenticate before buffering large tool/asset-upload bodies or parsing JSON.
        if (req.uri().path() == "/mcp" || req.uri().path().starts_with("/api/tools/"))
            && let Err(e) = auth::owner(&app, headers).await
        {
            let mut response = e.into_response();
            if req.uri().path() == "/mcp" && response.status() == StatusCode::UNAUTHORIZED {
                response.headers_mut().insert("www-authenticate", HeaderValue::from_str(&format!(
                    "Bearer resource_metadata=\"{}/.well-known/oauth-protected-resource/mcp\", scope=\"artifacts\"", app.config.public_url)).unwrap());
                response
                    .headers_mut()
                    .insert("cache-control", HeaderValue::from_static("no-store"));
            }
            return response;
        }
        // These handlers verify a session-bound proof if a preview proxy omits Origin.
        let route = req
            .extensions()
            .get::<axum::extract::MatchedPath>()
            .map(|p| p.as_str());
        let verifies_csrf = (req.method() == http::Method::PATCH
            && route == Some("/api/artifacts/{id}/sharing"))
            || (req.method() == http::Method::POST && route == Some("/api/logout"));
        if req.method() != axum::http::Method::GET
            && req.method() != axum::http::Method::HEAD
            && headers.get("cookie").is_some()
            && headers.get("authorization").is_none()
            && headers.get("origin").and_then(|v| v.to_str().ok()) != Some(&app.config.public_url)
            && !verifies_csrf
        {
            return Error(
                StatusCode::FORBIDDEN,
                "Cookie mutations require the configured Origin".into(),
                None,
            )
            .into_response();
        }
    }
    let mut response = next.run(req).await;
    let h = response.headers_mut();
    h.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    h.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    h.insert(
        "x-robots-tag",
        HeaderValue::from_static("noindex, nofollow"),
    );
    h.insert(
        "permissions-policy",
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );
    if !h.contains_key("content-security-policy") {
        h.insert(
            "content-security-policy",
            HeaderValue::from_static(DEFAULT_CSP),
        );
    }
    response
}
async fn login(State(app): State<App>, Json(data): Json<Value>) -> Result<Response> {
    auth::login(
        app,
        service::string(&data, "username")?,
        service::string(&data, "password")?,
    )
    .await
}
#[derive(serde::Deserialize)]
struct Logout {
    logout_csrf: Option<String>,
}
async fn logout(
    State(app): State<App>,
    headers: HeaderMap,
    body: Option<Json<Logout>>,
) -> Result<Response> {
    if let Some(token) = auth::cookie(&headers, "oa_owner") {
        if !headers.contains_key("origin")
            && !body
                .and_then(|b| b.0.logout_csrf)
                .is_some_and(|proof| auth::equal(&proof, &auth::logout_csrf(&token)))
        {
            return Err(Error(
                StatusCode::FORBIDDEN,
                "Refresh the page and try signing out again.".into(),
                None,
            ));
        }
        app.blocking(move |s| {
            s.catalog()?.execute(
                "DELETE FROM sessions WHERE token_hash=?1 AND share_id IS NULL",
                [store::hash(&token)],
            )?;
            Ok(())
        })
        .await?;
    }
    Ok((
        [(
            "set-cookie",
            auth::session_cookie(&app, "oa_owner", "/", "", 0),
        )],
        Json(json!({"ok":true})),
    )
        .into_response())
}
async fn me(State(app): State<App>, headers: HeaderMap) -> Result<Json<Value>> {
    let mut profile = serde_json::to_value(auth::owner(&app, &headers).await?)?;
    if let Some(token) = auth::cookie(&headers, "oa_owner") {
        profile["logout_csrf"] = json!(auth::logout_csrf(&token));
    }
    Ok(Json(profile))
}
async fn list(State(app): State<App>, headers: HeaderMap) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(app.blocking(|s| s.list()).await?))
}
#[derive(serde::Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum LibraryAction {
    Duplicate,
    Delete,
}
async fn library_action(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(action): Json<LibraryAction>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(
        app.blocking(move |s| match action {
            LibraryAction::Duplicate => s.duplicate(&id),
            LibraryAction::Delete => s.delete(&id),
        })
        .await?,
    ))
}
async fn tool(
    State(app): State<App>,
    headers: HeaderMap,
    Path(name): Path<String>,
    Json(args): Json<Value>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    let value = app.tool(&name, args).await?;
    if name == "subscribe_artifact_state" {
        auth::owner(&app, &headers).await?;
    }
    Ok(Json(value))
}
async fn redeem(
    State(app): State<App>,
    Path(id): Path<String>,
    Json(args): Json<Value>,
) -> Result<Response> {
    auth::throttle(&app)?;
    let code = service::string(&args, "code")?;
    let link = store::uuid(&id)?;
    let (artifact_id, token) = app.blocking(move |s| s.redeem(&id, &code)).await?;
    Ok(auth::session_response(
        &app,
        &format!("oa_link_{link}"),
        &format!("/api/artifacts/{artifact_id}"),
        &token,
        json!({"artifact_id":artifact_id}),
    ))
}
async fn revoke(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(app.blocking(move |s| s.revoke(&id)).await?))
}
fn version(query: &HashMap<String, String>) -> Result<Option<i64>> {
    query
        .get("version")
        .map(|v| v.parse().map_err(|_| Error::bad("Invalid version")))
        .transpose()
}
async fn artifact(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Value>> {
    let (app, actor) = preview::runtime(app, &headers, &id).await?;
    let owner = actor.role == "owner" && q.get("view").is_none_or(|v| v != "runtime");
    let v = version(&q)?;
    let mut value = app.blocking(move |s| s.get(&id, v, owner)).await?;
    value["actor"] = serde_json::to_value(&actor)?;
    value["can_edit"] = json!(actor.role != "viewer" && v.is_none());
    Ok(Json(value))
}
async fn record_open(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let id = store::uuid(&id)?;
    let (link, token) = auth::link_session(&headers, &id)?;
    app.blocking(move |s| s.record_open(&token, &id, &link))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
async fn bundle(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response> {
    let (app, _) = preview::runtime(app, &headers, &id).await?;
    let v = version(&q)?;
    let (_, _, b) = app.blocking(move |s| s.snapshot(&id, v)).await?;
    Ok(([("content-type", "text/plain; charset=utf-8")], b).into_response())
}
async fn action(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(call): Json<ActionCall>,
) -> Result<Json<Value>> {
    let (app, actor) = preview::runtime(app, &headers, &id).await?;
    if actor.role == "viewer" {
        return Err(Error(
            StatusCode::FORBIDDEN,
            "This share is read-only".into(),
            None,
        ));
    }
    Ok(Json(
        app.blocking(move |s| s.action(&id, call, &actor)).await?,
    ))
}
async fn asset(
    State(app): State<App>,
    headers: HeaderMap,
    Path((id, asset)): Path<(String, String)>,
) -> Result<Response> {
    let (app, _) = preview::runtime(app, &headers, &id).await?;
    let (meta, bytes) = app.blocking(move |s| s.asset(&id, &asset)).await?;
    Ok((
        [
            ("content-type", meta.mime),
            ("content-disposition", "inline".into()),
            (
                "content-security-policy",
                "default-src 'none'; sandbox".into(),
            ),
        ],
        Body::from(bytes),
    )
        .into_response())
}
async fn shares(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    let csrf = auth::sharing_csrf(&headers, &id);
    let mut result = app.blocking(move |s| s.shares(&id)).await?;
    if let Some(csrf) = csrf {
        result["sharing_csrf"] = json!(csrf);
    }
    Ok(Json(result))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct ShareRecipients {
    names: Vec<String>,
    can_edit: bool,
}
async fn create_shares(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<ShareRecipients>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(
        app.blocking(move |s| s.create_shares(&id, &body.names, body.can_edit))
            .await?,
    ))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct SharePermission {
    can_edit: bool,
}
async fn update_share(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<SharePermission>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(
        app.blocking(move |s| s.update_share(&id, body.can_edit))
            .await?,
    ))
}
async fn rotate_share(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(app.blocking(move |s| s.rotate_share(&id)).await?))
}
async fn revoke_all_shares(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    Ok(Json(app.blocking(move |s| s.revoke_all_shares(&id)).await?))
}
async fn export_artifact(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response> {
    auth::owner(&app, &headers).await?;
    let source = match q.get("format").map(String::as_str).unwrap_or("source") {
        "source" => true,
        "state" => false,
        _ => return Err(Error::bad("Export format must be source or state")),
    };
    let v = version(&q)?;
    let filename = format!(
        "open-artifact-{}-{}.json",
        store::uuid(&id)?,
        if source { "source" } else { "state" }
    );
    let value = app.blocking(move |s| s.export(&id, v, source)).await?;
    Ok((
        [(
            "content-disposition",
            format!("attachment; filename=\"{filename}\""),
        )],
        Json(value),
    )
        .into_response())
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct GeneralAccess {
    #[serde(default)]
    sharing_csrf: Option<String>,
    mode: String,
    #[serde(default)]
    can_edit: bool,
}
async fn set_general_access(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<GeneralAccess>,
) -> Result<Json<Value>> {
    auth::owner(&app, &headers).await?;
    if !headers.contains_key("authorization") && !headers.contains_key("origin") {
        let supplied = body
            .sharing_csrf
            .as_deref()
            .or_else(|| headers.get("x-sharing-csrf").and_then(|v| v.to_str().ok()));
        if !supplied
            .zip(auth::sharing_csrf(&headers, &id))
            .is_some_and(|(received, expected)| auth::equal(received, &expected))
        {
            return Err(Error(
                StatusCode::FORBIDDEN,
                "Refresh sharing settings and try again.".into(),
                None,
            ));
        }
    }
    Ok(Json(
        app.blocking(move |s| s.set_general_access(&id, &body.mode, body.can_edit))
            .await?,
    ))
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct PublicVisitor {
    name: String,
}
async fn open_public(
    State(app): State<App>,
    Path(id): Path<String>,
    Json(body): Json<PublicVisitor>,
) -> Result<Response> {
    auth::throttle_public(&app)?;
    let link = store::uuid(&id)?;
    let (artifact_id, token) = app
        .blocking(move |s| s.open_public(&id, &body.name))
        .await?;
    Ok(auth::session_response(
        &app,
        &format!("oa_link_{link}"),
        &format!("/api/artifacts/{artifact_id}"),
        &token,
        json!({"artifact_id":artifact_id}),
    ))
}
async fn index(State(app): State<App>, uri: http::Uri) -> Result<Response> {
    if let Some(browser) = &app.browser
        && (uri.path() == "/" || uri.path() == "/connections" || uri.path().starts_with("/a/"))
        && uri.query().is_none()
    {
        let html = tokio::fs::read_to_string(app.config.app_dir.join("dist/index.html")).await?;
        let html = html.replace(
            "<script src=\"/static/shell.js",
            &format!("{}<script src=\"/static/shell.js", browser.script()),
        );
        let mut response = axum::response::Html(html).into_response();
        let csp = DEFAULT_CSP.replace(
            "connect-src 'self'",
            &format!("connect-src 'self' {}", browser.origin),
        );
        response.headers_mut().insert(
            "content-security-policy",
            HeaderValue::from_str(&csp).map_err(Error::internal)?,
        );
        return Ok(response);
    }
    file(&app, "index.html", "text/html; charset=utf-8").await
}
async fn frame() -> Response {
    let html = include_str!("../web/frame.html").replace(
        "<script src=\"/static/frame.js\" defer></script>",
        &format!("<script>{}</script>", include_str!("../web/frame.js")),
    );
    ([("content-type","text/html; charset=utf-8"),("content-security-policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; connect-src 'none'; webrtc 'block'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts")],html).into_response()
}
async fn static_file(State(app): State<App>, Path(name): Path<String>) -> Result<Response> {
    let mime = match name.as_str() {
        "shell.js" | "telemetry.js" => "text/javascript; charset=utf-8",
        "openartifact.svg" | "icon.svg" => "image/svg+xml",
        "shell.css" => "text/css; charset=utf-8",
        _ => return Err(Error::missing()),
    };
    file(&app, &name, mime).await
}
async fn file(app: &App, name: &str, mime: &'static str) -> Result<Response> {
    Ok((
        [("content-type", mime)],
        tokio::fs::read(app.config.app_dir.join("dist").join(name)).await?,
    )
        .into_response())
}
