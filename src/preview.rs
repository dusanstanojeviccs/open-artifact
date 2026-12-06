use crate::{
    auth,
    error::{Error, Result},
    service::App,
    store::{self, Actor, Store},
};
use axum::http::{HeaderMap, StatusCode};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

const LIFETIME: Duration = Duration::from_secs(15 * 60);

struct Session {
    store: Store,
    id: String,
    expires: Instant,
    _permit: OwnedSemaphorePermit,
}

pub struct Previews {
    sessions: Mutex<HashMap<String, Session>>,
    slots: Arc<Semaphore>,
}

impl Default for Previews {
    fn default() -> Self {
        Self {
            sessions: Mutex::default(),
            slots: Arc::new(Semaphore::new(8)),
        }
    }
}

pub async fn open(app: &App, source: String) -> Result<Value> {
    let permit = app
        .previews
        .slots
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            Error(
                StatusCode::TOO_MANY_REQUESTS,
                "All artifact test slots are in use. Try again after a test expires.".into(),
                None,
            )
        })?;
    let (store, id, version, revision) = app.blocking(move |s| s.test_copy(&source)).await?;
    let token = store::token();
    // Fragments stay in the local browser. Only the trusted host shell can
    // attach this capability to the four artifact runtime requests.
    let url = format!("/test/{id}#{token}");
    let key = store::hash(&token);
    let registry = app.previews.clone();
    registry.sessions.lock().map_err(Error::internal)?.insert(
        key.clone(),
        Session {
            store,
            id,
            expires: Instant::now() + LIFETIME,
            _permit: permit,
        },
    );
    let session_id = key.clone();
    tokio::spawn(async move {
        tokio::time::sleep(LIFETIME).await;
        if let Ok(mut sessions) = registry.sessions.lock() {
            sessions.remove(&key);
        }
    });
    Ok(
        json!({"url":url,"session_id":session_id,"version":version,"revision":revision,"expires_in_seconds":LIFETIME.as_secs(),"frame_selector":"iframe[sandbox]"}),
    )
}

pub fn close(app: &App, session_id: &str) -> Result<Value> {
    let removed = app
        .previews
        .sessions
        .lock()
        .map_err(Error::internal)?
        .remove(session_id);
    Ok(json!({"closed":removed.is_some()}))
}

pub async fn runtime(mut app: App, headers: &HeaderMap, id: &str) -> Result<(App, Actor)> {
    let Some(header) = headers.get("x-artifact-test") else {
        let actor = auth::actor(&app, headers, id).await?;
        return Ok((app, actor));
    };
    let token = header.to_str().map_err(|_| Error::unauthorized())?;
    let sessions = app.previews.sessions.lock().map_err(Error::internal)?;
    let session = sessions
        .get(&store::hash(token))
        .filter(|s| s.id == id && s.expires > Instant::now())
        .ok_or_else(Error::unauthorized)?;
    app.store = session.store.clone();
    drop(sessions);
    let actor = Actor::owner(&app.config.username);
    Ok((app, actor))
}
