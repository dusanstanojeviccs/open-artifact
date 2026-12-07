use crate::{
    error::{Error, Result},
    preview,
    service::App,
    store,
};
use axum::{
    extract::{
        Path, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderMap, HeaderValue, StatusCode},
    response::Response,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, Weak},
    time::Duration,
};
use tokio::{
    sync::watch,
    time::{Instant, timeout, timeout_at},
};

/// Channels only wake readers. SQLite remains the source of truth, including after a restart.
#[derive(Default)]
pub struct Changes(Mutex<HashMap<String, Weak<watch::Sender<()>>>>);
impl Changes {
    fn listen(&self, id: &str) -> (Arc<watch::Sender<()>>, watch::Receiver<()>) {
        let mut channels = self.0.lock().unwrap();
        channels.retain(|_, weak| weak.strong_count() > 0);
        let sender = channels.get(id).and_then(Weak::upgrade).unwrap_or_else(|| {
            let sender = Arc::new(watch::channel(()).0);
            channels.insert(id.to_owned(), Arc::downgrade(&sender));
            sender
        });
        let receiver = sender.subscribe();
        (sender, receiver)
    }

    pub fn publish(&self, id: &str) {
        if let Ok(key) = store::uuid(id)
            && let Some(channel) = self.0.lock().unwrap().get(&key).and_then(Weak::upgrade)
        {
            channel.send_replace(());
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct Cursor {
    pub version: i64,
    pub revision: i64,
}
#[derive(Serialize)]
pub struct Snapshot {
    pub cursor: Cursor,
    pub state: Value,
}

async fn read(app: &App, id: &str, cursor: Option<Cursor>) -> Result<Option<Snapshot>> {
    let id = id.to_owned();
    app.blocking(move |s| s.live_state(&id, cursor)).await
}

#[derive(Deserialize)]
struct Subscription {
    artifact_id: String,
    cursor: Option<Cursor>,
    timeout_seconds: Option<u64>,
}

fn slot(app: &App) -> Result<tokio::sync::OwnedSemaphorePermit> {
    app.live_slots.clone().try_acquire_owned().map_err(|_| {
        Error(
            StatusCode::TOO_MANY_REQUESTS,
            "Live subscriptions are busy. Try again shortly.".into(),
            None,
        )
    })
}

pub async fn subscribe(app: &App, args: Value) -> Result<Value> {
    let _slot = slot(app)?;
    let args: Subscription =
        serde_json::from_value(args).map_err(|_| Error::bad("Invalid subscription"))?;
    let id = store::uuid(&args.artifact_id)?;
    let seconds = args.timeout_seconds.unwrap_or(20);
    if seconds > 30 {
        return Err(Error::bad("Timeout exceeds 30 seconds"));
    }
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let (_channel, mut changes) = app.store.changes.listen(&id);
    loop {
        if let Some(snapshot) = read(app, &id, args.cursor).await? {
            return Ok(
                json!({"status":"snapshot","artifact_id":id,"cursor":snapshot.cursor,"state":snapshot.state}),
            );
        }
        if Instant::now() >= deadline {
            return Ok(json!({"status":"timeout","artifact_id":id,"cursor":args.cursor}));
        }
        // Re-read on timeout too, e.g. if another server process committed the change.
        let _ = timeout_at(deadline, changes.changed()).await;
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Hello {
    link: Option<String>,
    test: Option<String>,
}

pub async fn upgrade(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response> {
    let id = store::uuid(&id)?;
    if headers.get("origin").and_then(|v| v.to_str().ok()) != Some(&app.config.public_url) {
        return Err(Error(
            StatusCode::FORBIDDEN,
            "Origin not allowed".into(),
            None,
        ));
    }
    let permit = slot(&app)?;
    Ok(ws
        .max_message_size(1024)
        .max_frame_size(1024)
        .on_upgrade(move |mut ws| async move {
            let _slot = permit;
            if let Err(e) = stream(&mut ws, app, id, headers).await
                && matches!(e.0, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN)
            {
                let _ = ws.send(Message::Text(r#"{"revoked":true}"#.into())).await;
            }
        }))
}

async fn stream(ws: &mut WebSocket, app: App, id: String, mut headers: HeaderMap) -> Result<()> {
    // The test capability travels inside the socket, never in the request URL.
    let Ok(Some(Ok(Message::Text(text)))) = timeout(Duration::from_secs(5), ws.recv()).await else {
        return Ok(());
    };
    let hello: Hello =
        serde_json::from_str(&text).map_err(|_| Error::bad("Invalid subscription"))?;
    for (name, value) in [
        ("x-artifact-test", hello.test),
        ("x-artifact-link", hello.link),
    ] {
        if let Some(v) = value {
            headers.insert(
                name,
                HeaderValue::from_str(&v).map_err(|_| Error::unauthorized())?,
            );
        }
    }
    let (runtime, _) = preview::runtime(app.clone(), &headers, &id).await?;
    let (_channel, mut changes) = runtime.store.changes.listen(&id);
    let mut cursor = None;
    loop {
        let next = read(&runtime, &id, cursor).await?;
        let (_, actor) = preview::runtime(app.clone(), &headers, &id).await?;
        let mut event = json!({"actor":actor,"can_edit": actor.role != "viewer"});
        if let Some(next) = next {
            cursor = Some(next.cursor);
            event["version"] = json!(next.cursor.version);
            event["revision"] = json!(next.cursor.revision);
            event["state"] = next.state;
        }
        if !matches!(
            timeout(
                Duration::from_secs(5),
                ws.send(Message::Text(event.to_string().into()))
            )
            .await,
            Ok(Ok(()))
        ) {
            return Ok(());
        }
        tokio::select! {
            _ = changes.changed() => {},
            _ = tokio::time::sleep(Duration::from_secs(3)) => {},
            msg = ws.recv() => match msg {
                Some(Ok(Message::Pong(_))) => {},
                _ => return Ok(()),
            }
        }
    }
}
