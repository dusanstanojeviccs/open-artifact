use crate::{
    error::{Error, Result},
    service::App,
    store::{Actor, hash},
};
use axum::{
    Json,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::json;
use subtle::ConstantTimeEq;

pub fn cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get("cookie")?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v.into())
}
pub fn equal(a: &str, b: &str) -> bool {
    bool::from(hash(a).as_bytes().ct_eq(hash(b).as_bytes()))
}
// A same-origin read of the owner's sharing settings authorizes the browser
// to submit changes to this artifact when a preview proxy omits Origin.
pub fn sharing_csrf(headers: &HeaderMap, id: &str) -> Option<String> {
    let session = cookie(headers, "oa_owner")?;
    Some(hash(&format!("public-sharing:{id}:{session}")))
}
pub async fn owner(app: &App, headers: &HeaderMap) -> Result<Actor> {
    if let Some(authorization) = headers.get("authorization") {
        let bearer = authorization
            .to_str()
            .ok()
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or_else(Error::unauthorized)?;
        if (!app.config.api_token.is_empty() && equal(bearer, &app.config.api_token))
            || (bearer.len() == 64
                && app
                    .blocking({
                        let bearer = bearer.to_owned();
                        move |s| s.oauth_access(&bearer)
                    })
                    .await?)
        {
            return Ok(Actor::owner(&app.config.username));
        }
        return Err(Error::unauthorized());
    }
    if let Some(t) = cookie(headers, "oa_owner")
        && app.blocking(move |s| s.owner_session(&t)).await?
    {
        return Ok(Actor::owner(&app.config.username));
    }
    Err(Error::unauthorized())
}
pub fn link_session(headers: &HeaderMap, id: &str) -> Result<(String, String)> {
    let link = headers
        .get("x-artifact-link")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(Error::unauthorized)?;
    let link = crate::store::uuid(link)?;
    // Previously issued cookies can serve their original link until expiry.
    let token = cookie(headers, &format!("oa_link_{link}"))
        .or_else(|| cookie(headers, &format!("oa_share_{id}")))
        .ok_or_else(Error::unauthorized)?;
    Ok((link, token))
}
pub async fn actor(app: &App, headers: &HeaderMap, id: &str) -> Result<Actor> {
    if headers.contains_key("x-artifact-link") {
        let id = crate::store::uuid(id)?;
        let (link, token) = link_session(headers, &id)?;
        return app
            .blocking(move |s| s.share_session(&token, &id, &link))
            .await;
    }
    owner(app, headers).await
}
pub fn logout_csrf(token: &str) -> String {
    hash(&format!("owner-logout:{token}"))
}
pub fn session_cookie(app: &App, name: &str, path: &str, token: &str, max_age: u32) -> String {
    let secure = if app.config.secure() { "; Secure" } else { "" };
    format!("{name}={token}; Path={path}; HttpOnly; SameSite=Strict; Max-Age={max_age}{secure}")
}
pub fn session_response(
    app: &App,
    name: &str,
    path: &str,
    token: &str,
    data: serde_json::Value,
) -> Response {
    let cookie = session_cookie(app, name, path, token, 604800);
    ([("set-cookie", cookie)], Json(data)).into_response()
}
pub fn throttle(app: &App) -> Result<()> {
    throttle_attempts(
        &app.login_attempts,
        30,
        "Too many sign-in attempts; wait a minute",
    )
}
pub fn throttle_public(app: &App) -> Result<()> {
    // Opening a public link must not consume the owner's sign-in budget.
    throttle_attempts(
        &app.public_attempts,
        120,
        "Too many visitors; try again in a minute",
    )
}
fn throttle_attempts(
    attempts: &std::sync::Mutex<Vec<std::time::Instant>>,
    limit: usize,
    message: &str,
) -> Result<()> {
    let mut attempts = attempts.lock().map_err(Error::internal)?;
    attempts.retain(|t| t.elapsed().as_secs() < 60);
    if attempts.len() >= limit {
        return Err(Error(StatusCode::TOO_MANY_REQUESTS, message.into(), None));
    }
    attempts.push(std::time::Instant::now());
    Ok(())
}
pub async fn login(app: App, username: String, password: String) -> Result<Response> {
    throttle(&app)?;
    if !(equal(&username, &app.config.username) & equal(&password, &app.config.password)) {
        return Err(Error::unauthorized());
    }
    let token = app.blocking(|s| s.session(None)).await?;
    Ok(session_response(
        &app,
        "oa_owner",
        "/",
        &token,
        json!({"name":app.config.username}),
    ))
}
