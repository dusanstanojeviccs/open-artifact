use crate::{
    auth,
    error::{Error, Result},
    service::App,
    store::{self, Actor, Store},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Anchor {
    path: Vec<u32>,
    tag: String,
    label: String,
    element_id: String,
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Comment {
    id: String,
    version: i64,
    anchor: Anchor,
    body: String,
}

#[derive(Deserialize)]
pub struct Version {
    version: i64,
}

pub async fn list(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Query(query): Query<Version>,
) -> Result<Json<Value>> {
    let id = store::uuid(&id)?;
    auth::actor(&app, &headers, &id).await?;
    Ok(Json(
        app.blocking(move |s| s.comments(&id, query.version))
            .await?,
    ))
}

pub async fn add(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(comment): Json<Comment>,
) -> Result<Json<Value>> {
    let id = store::uuid(&id)?;
    let actor = auth::actor(&app, &headers, &id).await?;
    if actor.role == "viewer" {
        return Err(Error(
            StatusCode::FORBIDDEN,
            "This share is read-only".into(),
            None,
        ));
    }
    Ok(Json(
        app.blocking(move |s| s.add_comment(&id, &actor, comment))
            .await?,
    ))
}

impl Store {
    fn comments(&self, id: &str, version: i64) -> Result<Value> {
        let c = self.catalog()?;
        let mut stmt = c.prepare("SELECT id,author,created_at,anchor,body FROM comments WHERE artifact_id=?1 AND version=?2 ORDER BY created_at,rowid")?;
        let mut rows = stmt.query(params![id, version])?;
        let mut comments = Vec::new();
        while let Some(row) = rows.next()? {
            let anchor: String = row.get(3)?;
            comments.push(json!({
                "id":row.get::<_,String>(0)?, "author":row.get::<_,String>(1)?,
                "created_at":row.get::<_,i64>(2)?, "anchor":serde_json::from_str::<Anchor>(&anchor)?,
                "body":row.get::<_,String>(4)?
            }));
        }
        Ok(json!({"comments":comments}))
    }

    fn add_comment(&self, id: &str, actor: &Actor, comment: Comment) -> Result<Value> {
        let comment_id = store::uuid(&comment.id)?;
        let a = &comment.anchor;
        let body = comment.body.trim();
        if body.is_empty()
            || body.chars().count() > 2000
            || a.path.len() > 64
            || a.tag.is_empty()
            || a.tag.len() > 64
            || !a
                .tag
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
            || a.label.is_empty()
            || a.label.chars().count() > 160
            || a.element_id.len() > 512
            || !(0.0..=1.0).contains(&a.x)
            || !(0.0..=1.0).contains(&a.y)
        {
            return Err(Error::bad("Invalid comment or element selection"));
        }
        let current: i64 =
            self.artifact(id)?
                .query_row("SELECT MAX(version) FROM versions", [], |r| r.get(0))?;
        if current != comment.version {
            return Err(Error::conflict());
        }
        let anchor = serde_json::to_string(a)?;
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing: Option<bool> = tx.query_row(
            "SELECT version=?3 AND actor_id=?4 AND anchor=?5 AND body=?6 FROM comments WHERE artifact_id=?1 AND id=?2",
            params![id,comment_id,current,actor.id,anchor,body], |r| r.get(0)
        ).optional()?;
        match existing {
            Some(false) => return Err(Error::conflict()),
            Some(true) => (),
            None => {
                let count: i64 = tx.query_row(
                    "SELECT COUNT(*) FROM comments WHERE artifact_id=?1 AND version=?2",
                    params![id, current],
                    |r| r.get(0),
                )?;
                if count >= 500 {
                    return Err(Error::bad(
                        "This version has reached its limit of 500 comments",
                    ));
                }
                tx.execute("INSERT INTO comments(artifact_id,id,version,actor_id,author,created_at,anchor,body) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
                    params![id,comment_id,current,actor.id,actor.name,store::now(),anchor,body])?;
            }
        }
        tx.commit()?;
        self.comments(id, current)
    }
}
