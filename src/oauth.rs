//! First-party OAuth authorization server for remote MCP clients.
//! No remote metadata fetching: clients register exact redirects, then use PKCE.
use crate::{
    auth, config,
    error::{Error, Result},
    service::App,
    store::{Store, hash, now, token},
};
use axum::{
    Form, Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const SCOPE: &str = "artifacts";
const ACCESS_SECONDS: i64 = 3600;
const REFRESH_SECONDS: i64 = 30 * 86400;

pub fn initialize(store: &Store) -> Result<()> {
    store.catalog()?.execute_batch("
        CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS oauth_grants(id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
          request TEXT NOT NULL, code_hash TEXT UNIQUE, code_expires INTEGER NOT NULL,
          access_hash TEXT UNIQUE, access_expires INTEGER, refresh_hash TEXT UNIQUE, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS oauth_used_refresh(hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE);
    ")?;
    Ok(())
}
fn cleanup(c: &rusqlite::Connection) -> Result<()> {
    c.execute("DELETE FROM oauth_grants WHERE expires<=?1", [now()])?;
    c.execute("DELETE FROM oauth_clients WHERE expires<=?1 AND NOT EXISTS(SELECT 1 FROM oauth_grants WHERE client_id=oauth_clients.id)", [now()])?;
    Ok(())
}
fn invalid() -> Error {
    Error::bad("invalid_grant")
}
fn valid_redirect(s: &str) -> bool {
    if s.len() > 2048 || s.contains(['#', '\\']) || s.bytes().any(|b| b <= 32 || b >= 127) {
        return false;
    }
    let Ok(uri) = s.parse::<http::Uri>() else {
        return false;
    };
    uri.authority().is_some_and(|a| !a.as_str().contains('@'))
        && uri.host().is_some_and(|h| !h.is_empty())
        && (uri.scheme_str() == Some("https")
            || (uri.scheme_str() == Some("http") && config::local_host(uri.host().unwrap())))
}
fn pkce_text(s: &str) -> bool {
    (43..=128).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b))
}
pub async fn resource_metadata(State(app): State<App>) -> Json<Value> {
    Json(
        json!({"resource":format!("{}/mcp",app.config.public_url),"authorization_servers":[app.config.public_url],"scopes_supported":[SCOPE],"bearer_methods_supported":["header"]}),
    )
}
pub async fn metadata(State(app): State<App>) -> Json<Value> {
    let origin = &app.config.public_url;
    Json(
        json!({"issuer":origin,"authorization_endpoint":format!("{origin}/oauth/authorize"),"token_endpoint":format!("{origin}/oauth/token"),
      "registration_endpoint":format!("{origin}/oauth/register"),"revocation_endpoint":format!("{origin}/oauth/revoke"),
      "response_types_supported":["code"],"grant_types_supported":["authorization_code","refresh_token"],
      "code_challenge_methods_supported":["S256"],"token_endpoint_auth_methods_supported":["none"],"scopes_supported":[SCOPE]}),
    )
}
#[derive(Deserialize)]
pub struct Registration {
    client_name: Option<String>,
    redirect_uris: Vec<String>,
    token_endpoint_auth_method: Option<String>,
    grant_types: Option<Vec<String>>,
    response_types: Option<Vec<String>>,
}
pub async fn register(State(app): State<App>, Json(input): Json<Registration>) -> Result<Response> {
    auth::throttle(&app)?;
    if input.redirect_uris.is_empty()
        || input.redirect_uris.len() > 8
        || !input.redirect_uris.iter().all(|u| valid_redirect(u))
    {
        return Err(Error::bad("invalid_redirect_uri"));
    }
    if input
        .token_endpoint_auth_method
        .as_deref()
        .is_some_and(|m| m != "none")
        || input.grant_types.as_ref().is_some_and(|g| {
            g.iter()
                .any(|s| s != "authorization_code" && s != "refresh_token")
        })
        || input
            .response_types
            .as_ref()
            .is_some_and(|g| g != &["code"])
    {
        return Err(Error::bad("invalid_client_metadata"));
    }
    let name = input.client_name.unwrap_or("AI client".into());
    if name.trim().is_empty() || name.len() > 160 || name.chars().any(char::is_control) {
        return Err(Error::bad("invalid_client_metadata"));
    }
    let result = app.blocking(move |s| {
        let mut c = s.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        cleanup(&tx)?;
        if tx.query_row("SELECT count(*) FROM oauth_clients", [], |r| r.get::<_, i64>(0))? >= 1000 { return Err(Error::bad("registration_limit_reached")); }
        let id = token();
        tx.execute("INSERT INTO oauth_clients VALUES(?1,?2,?3,?4)", params![id,name,serde_json::to_string(&input.redirect_uris)?,now()+90*86400])?;
        tx.commit()?;
        Ok(json!({"client_id":id,"client_name":name,"redirect_uris":input.redirect_uris,"token_endpoint_auth_method":"none","grant_types":["authorization_code","refresh_token"],"response_types":["code"],"client_id_issued_at":now()}))
    }).await?;
    Ok((StatusCode::CREATED, Json(result)).into_response())
}
#[derive(Clone, Deserialize, Serialize)]
pub struct Authorization {
    client_id: String,
    redirect_uri: String,
    response_type: String,
    code_challenge: String,
    code_challenge_method: String,
    resource: String,
    #[serde(default)]
    state: String,
    scope: Option<String>,
}
impl Authorization {
    fn validate(&self, c: &rusqlite::Connection, origin: &str) -> Result<String> {
        if self.response_type != "code"
            || self.code_challenge_method != "S256"
            || self.code_challenge.len() != 43
            || !self
                .code_challenge
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
            || self.state.len() > 2048
            || self.scope.as_deref().is_some_and(|s| s != SCOPE)
        {
            return Err(Error::bad("invalid_request"));
        }
        if self.resource != format!("{origin}/mcp") {
            return Err(Error::bad("invalid_target"));
        }
        let (name, redirects): (String, String) = c
            .query_row(
                "SELECT name,redirects FROM oauth_clients WHERE id=?1 AND expires>?2",
                params![self.client_id, now()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| Error::bad("invalid_client"))?;
        let redirects: Vec<String> = serde_json::from_str(&redirects)?;
        if !redirects.contains(&self.redirect_uri) {
            return Err(Error::bad("invalid_redirect_uri"));
        }
        Ok(name)
    }
    fn redirect(&self, fields: &[(&str, &str)]) -> Result<String> {
        let mut fields = fields.to_vec();
        if !self.state.is_empty() {
            fields.push(("state", &self.state));
        }
        let query = serde_urlencoded::to_string(fields).map_err(Error::internal)?;
        Ok(format!(
            "{}{}{query}",
            self.redirect_uri,
            if self.redirect_uri.contains('?') {
                "&"
            } else {
                "?"
            }
        ))
    }
}
// Grant consent and revocation require the owner's browser session, never a share
// cookie or a token belonging to the very client requesting access.
async fn browser_owner(app: &App, headers: &HeaderMap) -> Result<()> {
    let t = auth::cookie(headers, "oa_owner").ok_or_else(Error::unauthorized)?;
    if headers.contains_key("authorization") || !app.blocking(move |s| s.owner_session(&t)).await? {
        return Err(Error::unauthorized());
    }
    Ok(())
}
pub async fn consent_details(
    State(app): State<App>,
    headers: HeaderMap,
    Query(request): Query<Authorization>,
) -> Result<Json<Value>> {
    browser_owner(&app, &headers).await?;
    let origin = app.config.public_url.clone();
    Ok(Json(
        app.blocking(move |s| {
            let name = request.validate(&s.catalog()?, &origin)?;
            Ok(json!({"client_name":name,"redirect_uri":request.redirect_uri}))
        })
        .await?,
    ))
}
#[derive(Deserialize)]
pub struct Decision {
    #[serde(flatten)]
    request: Authorization,
    allow: bool,
}
pub async fn consent(
    State(app): State<App>,
    headers: HeaderMap,
    Json(decision): Json<Decision>,
) -> Result<Json<Value>> {
    browser_owner(&app, &headers).await?;
    let origin = app.config.public_url.clone();
    Ok(Json(app.blocking(move |s| {
        let mut c = s.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let request = decision.request;
        request.validate(&tx,&origin)?;
        cleanup(&tx)?;
        if !decision.allow { return Ok(json!({"redirect_uri":request.redirect(&[("error","access_denied")])?})); }
        if tx.query_row("SELECT count(*) FROM oauth_grants", [], |r| r.get::<_, i64>(0))? >= 1000 { return Err(Error::bad("authorization_limit_reached")); }
        let code = token();
        tx.execute("INSERT INTO oauth_grants(id,client_id,request,code_hash,code_expires,expires) VALUES(?1,?2,?3,?4,?5,?5)",params![token(),request.client_id,serde_json::to_string(&request)?,hash(&code),now()+300])?;
        tx.commit()?;
        Ok(json!({"redirect_uri":request.redirect(&[("code",&code)])?}))
    }).await?))
}
#[derive(Deserialize)]
pub struct Exchange {
    grant_type: String,
    client_id: String,
    code: Option<String>,
    redirect_uri: Option<String>,
    code_verifier: Option<String>,
    refresh_token: Option<String>,
    resource: Option<String>,
    scope: Option<String>,
}
pub async fn exchange(State(app): State<App>, Form(input): Form<Exchange>) -> Result<Json<Value>> {
    let origin = app.config.public_url.clone();
    if input
        .resource
        .as_deref()
        .is_some_and(|r| r != format!("{origin}/mcp"))
    {
        return Err(Error::bad("invalid_target"));
    }
    if input.scope.as_deref().is_some_and(|s| s != SCOPE) {
        return Err(Error::bad("invalid_scope"));
    }
    Ok(Json(app.blocking(move |s| {
        let mut c = s.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        cleanup(&tx)?;
        let id;
        if input.grant_type == "authorization_code" {
            let code = input.code.as_deref().ok_or_else(invalid)?;
            let verifier = input.code_verifier.as_deref().ok_or_else(invalid)?;
            if !pkce_text(verifier) { return Err(invalid()); }
            let found: Option<(String,String)> = tx.query_row("SELECT id,request FROM oauth_grants WHERE code_hash=?1 AND client_id=?2 AND code_expires>?3",params![hash(code),input.client_id,now()],|r| Ok((r.get(0)?,r.get(1)?))).optional()?;
            let (grant, raw) = found.ok_or_else(invalid)?;
            let request: Authorization = serde_json::from_str(&raw)?;
            if input.redirect_uri.as_deref() != Some(&request.redirect_uri) || request.resource != format!("{origin}/mcp") ||
                !auth::equal(&URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())), &request.code_challenge) { return Err(invalid()); }
            id = grant;
        } else if input.grant_type == "refresh_token" {
            let refresh_hash = hash(input.refresh_token.as_deref().ok_or_else(invalid)?);
            let reused: Option<String> = tx.query_row("SELECT g.id FROM oauth_used_refresh u JOIN oauth_grants g ON u.grant_id=g.id WHERE u.hash=?1 AND g.client_id=?2",params![refresh_hash,input.client_id], |r| r.get(0)).optional()?;
            if let Some(reused) = reused {
                tx.execute("DELETE FROM oauth_grants WHERE id=?1", [reused])?;
                tx.commit()?;
                return Err(invalid());
            }
            let found: Option<(String,String)> = tx.query_row("SELECT id,request FROM oauth_grants WHERE refresh_hash=?1 AND client_id=?2 AND expires>?3",params![refresh_hash,input.client_id,now()],|r| Ok((r.get(0)?,r.get(1)?))).optional()?;
            let (grant, raw) = found.ok_or_else(invalid)?;
            let request: Authorization = serde_json::from_str(&raw)?;
            if request.resource != format!("{origin}/mcp") { return Err(invalid()); }
            id = grant;
            // Bound replay history per grant; reconnect after 1,000 refreshes.
            if tx.query_row("SELECT count(*) FROM oauth_used_refresh WHERE grant_id=?1",[&id],|r|r.get::<_,i64>(0))? >= 1000 { return Err(invalid()); }
            tx.execute("INSERT INTO oauth_used_refresh VALUES(?1,?2)",params![refresh_hash,id])?;
        } else { return Err(Error::bad("unsupported_grant_type")); }
        let access = token(); let refresh = token();
        tx.execute("UPDATE oauth_grants SET code_hash=NULL, access_hash=?1, access_expires=?2, refresh_hash=?3, expires=?4 WHERE id=?5",params![hash(&access),now()+ACCESS_SECONDS,hash(&refresh),now()+REFRESH_SECONDS,id])?;
        tx.execute("UPDATE oauth_clients SET expires=?1 WHERE id=?2",params![now()+90*86400,input.client_id])?;
        tx.commit()?;
        Ok(json!({"access_token":access,"token_type":"Bearer","expires_in":ACCESS_SECONDS,"refresh_token":refresh,"scope":SCOPE}))
    }).await?))
}
impl Store {
    pub fn oauth_access(&self, bearer: &str) -> Result<bool> {
        Ok(self.catalog()?.query_row("SELECT 1 FROM oauth_grants WHERE access_hash=?1 AND access_expires>?2 AND expires>?2",params![hash(bearer),now()], |_| Ok(())).optional()?.is_some())
    }
}
#[derive(Deserialize)]
pub struct Revocation {
    token: String,
    client_id: String,
}
pub async fn revoke(State(app): State<App>, Form(input): Form<Revocation>) -> Result<Json<Value>> {
    app.blocking(move |s| {
        s.catalog()?.execute(
            "DELETE FROM oauth_grants WHERE client_id=?1 AND (access_hash=?2 OR refresh_hash=?2)",
            params![input.client_id, hash(&input.token)],
        )?;
        Ok(())
    })
    .await?;
    Ok(Json(json!({})))
}
pub async fn connections(State(app): State<App>, headers: HeaderMap) -> Result<Json<Value>> {
    browser_owner(&app, &headers).await?;
    Ok(Json(app.blocking(move |s| {
        let c = s.catalog()?;
        cleanup(&c)?;
        let rows = c.prepare("SELECT g.id,c.name,g.expires FROM oauth_grants g JOIN oauth_clients c ON c.id=g.client_id WHERE g.access_hash IS NOT NULL")?
          .query_map([], |r| Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,"expires":r.get::<_,i64>(2)?})))?
          .collect::<std::result::Result<Vec<_>,_>>()?;
        Ok(json!(rows))
    }).await?))
}
pub async fn disconnect(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    browser_owner(&app, &headers).await?;
    app.blocking(move |s| {
        s.catalog()?
            .execute("DELETE FROM oauth_grants WHERE id=?1", [id])?;
        Ok(())
    })
    .await?;
    Ok(Json(json!({"ok":true})))
}

// OAuth public endpoints use explicit grant credentials, never ambient cookies.
// This also permits browser-based clients to discover and register the server.
pub async fn public_headers(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let cors = req.uri().path().starts_with("/.well-known/oauth-")
        || matches!(
            req.uri().path(),
            "/oauth/token" | "/oauth/register" | "/oauth/revoke"
        );
    let mut response = if cors && req.method() == axum::http::Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        next.run(req).await
    };
    if cors {
        let h = response.headers_mut();
        h.insert("access-control-allow-origin", "*".parse().unwrap());
        h.insert(
            "access-control-allow-methods",
            "GET, POST, OPTIONS".parse().unwrap(),
        );
        h.insert(
            "access-control-allow-headers",
            "content-type, mcp-protocol-version".parse().unwrap(),
        );
        h.insert("cache-control", "no-store".parse().unwrap());
        h.insert("pragma", "no-cache".parse().unwrap());
    }
    response
}
