use crate::{
    error::{Error, Result},
    sandbox,
};
use base64::Engine;
use hmac::{Hmac, Mac};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::Write;
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}
pub fn hash(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
pub fn token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}
pub fn uuid(s: &str) -> Result<String> {
    Uuid::parse_str(s)
        .map(|id| id.to_string())
        .map_err(|_| Error::bad("Invalid UUID"))
}

#[derive(Clone)]
pub struct Store {
    pub changes: std::sync::Arc<crate::live::Changes>,
    _temporary: Option<std::sync::Arc<tempfile::TempDir>>,
    invitation_key: Hmac<Sha256>,
    pub root: PathBuf,
    pub max_artifact_bytes: u64,
    pub max_asset_bytes: usize,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub source: String,
    pub input_schema: Value,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Asset {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub bytes: usize,
}
#[derive(Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    #[default]
    App,
    Presentation,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Spec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<crate::templates::TemplateRef>,
    #[serde(default)]
    pub kind: Kind,
    #[serde(default)]
    pub slides: Vec<crate::presentation::Slide>,
    pub title: String,
    pub source: String,
    pub css: String,
    pub actions: BTreeMap<String, Action>,
    pub assets: Vec<Asset>,
    #[serde(default = "crate::components::defaults")]
    pub components: BTreeMap<String, String>,
}
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArtifactSearch {
    query: Option<String>,
    artifact_type: Option<String>,
}

fn empty_state() -> Value {
    json!({})
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Create {
    #[serde(default)]
    pub kind: Kind,
    #[serde(default)]
    pub slides: Vec<crate::presentation::Slide>,
    pub title: String,
    #[serde(default)]
    pub source: String,
    #[serde(default)]
    pub css: String,
    #[serde(default = "empty_state")]
    pub initial_state: Value,
    #[serde(default)]
    pub actions: BTreeMap<String, Action>,
    #[serde(default)]
    pub components: BTreeMap<String, String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Update {
    pub slides: Option<Vec<crate::presentation::Slide>>,
    pub artifact_id: String,
    pub expected_version: i64,
    pub title: Option<String>,
    pub source: Option<String>,
    pub css: Option<String>,
    pub components: Option<BTreeMap<String, Option<String>>>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Register {
    pub artifact_id: String,
    pub expected_version: i64,
    pub name: String,
    pub source: String,
    pub input_schema: Value,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    pub artifact_id: String,
    pub expected_version: i64,
    pub name: String,
    pub mime: String,
    pub data_base64: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionCall {
    pub action: String,
    pub input: Value,
    pub expected_revision: i64,
    pub expected_version: i64,
    pub request_id: String,
}
#[derive(Clone, Serialize)]
pub struct Actor {
    pub id: String,
    pub name: String,
    pub role: String,
}
impl Actor {
    pub fn owner(name: &str) -> Self {
        Self {
            id: "owner".into(),
            name: name.into(),
            role: "owner".into(),
        }
    }
}

pub fn validate_action(name: &str, action: &Action) -> Result<()> {
    if name.is_empty()
        || name.len() > 64
        || !name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
    {
        return Err(Error::bad(
            "Action names must be 1–64 letters, numbers or underscores",
        ));
    }
    sandbox::validate(&action.source)?;
    // Disable external schema retrieval. Only local references are allowed, even at registration.
    fn check(value: &Value) -> Result<()> {
        match value {
            Value::Object(map) => {
                for (key, value) in map {
                    if matches!(key.as_str(), "$ref" | "$dynamicRef" | "$recursiveRef")
                        && !value.as_str().is_some_and(|s| s.starts_with('#'))
                    {
                        return Err(Error::bad("Only local JSON Schema references are allowed"));
                    }
                    check(value)?;
                }
            }
            Value::Array(values) => {
                for value in values {
                    check(value)?;
                }
            }
            _ => {}
        }
        Ok(())
    }
    if action.input_schema.to_string().len() > 16_000 {
        return Err(Error::bad("Schema exceeds 16 KB"));
    }
    check(&action.input_schema)?;
    jsonschema::validator_for(&action.input_schema)
        .map_err(|e| Error::bad(format!("Invalid input schema: {e}")))?;
    Ok(())
}
pub fn validate_spec(spec: &Spec) -> Result<()> {
    if spec.kind == Kind::Presentation {
        crate::presentation::validate(&spec.slides)?;
    } else if spec.source.trim().is_empty() || !spec.slides.is_empty() {
        return Err(Error::bad("Apps require source and do not accept slides"));
    }
    crate::components::validate(&spec.components)?;
    if spec.title.trim().is_empty() || spec.title.len() > 160 {
        return Err(Error::bad("Title must be 1–160 bytes"));
    }
    if spec.source.len() > 200_000 || spec.css.len() > 100_000 {
        return Err(Error::bad("Source exceeds 200 KB or CSS exceeds 100 KB"));
    }
    if spec.actions.len() > 64 {
        return Err(Error::bad("At most 64 actions"));
    }
    for (name, action) in &spec.actions {
        validate_action(name, action)?;
    }
    Ok(())
}
fn connect(path: PathBuf) -> Result<Connection> {
    let c = Connection::open(path)?;
    c.busy_timeout(Duration::from_secs(5))?;
    c.pragma_update(None, "journal_mode", "WAL")?;
    c.pragma_update(None, "foreign_keys", "ON")?;
    Ok(c)
}
// Keep the signing key outside the catalog so a copy of the shares table cannot
// be used to mint invitations. Publish the complete key atomically on first boot.
fn invitation_key(root: &std::path::Path) -> Result<Hmac<Sha256>> {
    let path = root.join("invitation.key");
    if !path.try_exists()? {
        let mut file = tempfile::NamedTempFile::new_in(root)?;
        file.write_all(token().as_bytes())?;
        file.as_file().sync_all()?;
        if let Err(e) = file.persist_noclobber(&path)
            && e.error.kind() != std::io::ErrorKind::AlreadyExists
        {
            return Err(e.error.into());
        }
    }
    let bytes = fs::read(path)?;
    if bytes.len() != 64 {
        return Err(Error::internal("Invalid invitation signing key"));
    }
    Hmac::new_from_slice(&bytes).map_err(Error::internal)
}

impl Store {
    pub fn new(root: PathBuf) -> Result<Self> {
        fs::create_dir_all(root.join("artifacts"))?;
        let store = Self {
            _temporary: None,
            changes: Default::default(),
            invitation_key: invitation_key(&root)?,
            root,
            max_artifact_bytes: 256 * 1024 * 1024,
            max_asset_bytes: 16 * 1024 * 1024,
        };
        store.catalog()?.execute_batch("
            CREATE TABLE IF NOT EXISTS artifacts(id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, artifact_id TEXT NOT NULL REFERENCES artifacts(id), name TEXT NOT NULL, code_hash TEXT NOT NULL, can_edit INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS comments(artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,id TEXT NOT NULL,version INTEGER NOT NULL,actor_id TEXT NOT NULL,author TEXT NOT NULL,created_at INTEGER NOT NULL,anchor TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(artifact_id,id));
            CREATE INDEX IF NOT EXISTS comments_by_version ON comments(artifact_id,version,created_at);
            CREATE TABLE IF NOT EXISTS share_opens(artifact_id TEXT NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE, link_key TEXT NOT NULL, open_count INTEGER NOT NULL, last_opened_at INTEGER NOT NULL, PRIMARY KEY(artifact_id,link_key));
            CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, share_id TEXT REFERENCES shares(id), expires INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
            CREATE TABLE IF NOT EXISTS public_links(artifact_id TEXT PRIMARY KEY REFERENCES artifacts(id), id TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL, can_edit INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS public_sessions(token_hash TEXT PRIMARY KEY, link_id TEXT NOT NULL, actor_id TEXT NOT NULL, name TEXT NOT NULL, expires INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS public_sessions_expiry ON public_sessions(expires);
            CREATE TABLE IF NOT EXISTS project_references(name TEXT PRIMARY KEY,metadata TEXT NOT NULL,png BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS artifact_references(artifact_id TEXT NOT NULL REFERENCES artifacts(id),name TEXT NOT NULL REFERENCES project_references(name),PRIMARY KEY(artifact_id,name));
            CREATE TABLE IF NOT EXISTS artifact_checks(artifact_id TEXT NOT NULL REFERENCES artifacts(id),name TEXT NOT NULL,definition TEXT NOT NULL,PRIMARY KEY(artifact_id,name));
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        ")?;
        let columns = store
            .catalog()?
            .prepare("PRAGMA table_info(artifacts)")?
            .query_map([], |r| r.get::<_, String>(1))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        if !columns.iter().any(|c| c == "pinned") {
            store.catalog()?.execute(
                "ALTER TABLE artifacts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0",
                [],
            )?;
        }
        if columns.iter().any(|c| c == "folder") {
            store
                .catalog()?
                .execute("ALTER TABLE artifacts DROP COLUMN folder", [])?;
        }
        // Recover files left between a successful asset write and a failed/crashed
        // database commit. The artifact write lock excludes concurrent uploads.
        let ids = store
            .catalog()?
            .prepare("SELECT id FROM artifacts")?
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        for id in ids {
            if let Err(error) = store.recover_assets(&id) {
                tracing::warn!(artifact_id = %id, reason = %error.1, "asset recovery failed");
            }
        }
        Ok(store)
    }
    fn recover_assets(&self, id: &str) -> Result<()> {
        let mut c = self.artifact(id)?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let raw: String = tx.query_row(
            "SELECT spec FROM versions ORDER BY version DESC LIMIT 1",
            [],
            |r| r.get(0),
        )?;
        let spec: Spec = serde_json::from_str(&raw)?;
        for entry in fs::read_dir(self.dir(id)?.join("assets"))? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            if entry.file_type()?.is_file()
                && uuid(&name).is_ok()
                && !spec.assets.iter().any(|a| a.id == name)
            {
                fs::remove_file(entry.path())?;
            }
        }
        tx.commit()?;
        Ok(())
    }
    pub fn with_limits(mut self, artifact: u64, asset: usize) -> Self {
        self.max_artifact_bytes = artifact;
        self.max_asset_bytes = asset;
        self
    }
    fn quota(&self, c: &Connection, spec: &Spec) -> Result<()> {
        let pages = c.pragma_query_value(None, "page_count", |r| r.get::<_, i64>(0))? as u64;
        let size = c.pragma_query_value(None, "page_size", |r| r.get::<_, i64>(0))? as u64;
        let assets = spec.assets.iter().map(|a| a.bytes as u64).sum::<u64>();
        if pages.saturating_mul(size).saturating_add(assets) > self.max_artifact_bytes {
            return Err(Error(
                axum::http::StatusCode::PAYLOAD_TOO_LARGE,
                "Artifact storage limit exceeded (versions, state, and assets)".into(),
                None,
            ));
        }
        Ok(())
    }
    pub fn pin(&self, id: &str, pinned: bool) -> Result<Value> {
        let id = uuid(id)?;
        if self.catalog()?.execute(
            "UPDATE artifacts SET pinned=?1 WHERE id=?2",
            params![pinned, id],
        )? == 0
        {
            return Err(Error::missing());
        }
        Ok(json!({"artifact_id":id,"pinned":pinned}))
    }
    pub fn delete(&self, id: &str) -> Result<Value> {
        let canonical = uuid(id)?;
        let id = canonical.as_str();
        let dir = self.dir(id)?;
        let mut catalog = self.catalog()?;
        let tx = catalog.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for sql in [
            "DELETE FROM sessions WHERE share_id IN (SELECT id FROM shares WHERE artifact_id=?1)",
            "DELETE FROM public_sessions WHERE link_id IN (SELECT id FROM public_links WHERE artifact_id=?1)",
            "DELETE FROM shares WHERE artifact_id=?1",
            "DELETE FROM public_links WHERE artifact_id=?1",
            "DELETE FROM artifact_references WHERE artifact_id=?1",
            "DELETE FROM artifact_checks WHERE artifact_id=?1",
        ] {
            tx.execute(sql, [id])?;
        }
        if tx.execute("DELETE FROM artifacts WHERE id=?1", [id])? == 0 {
            return Err(Error::missing());
        }
        tx.commit()?;
        self.changes.publish(id);
        if let Err(error) = fs::remove_dir_all(dir) {
            tracing::warn!(artifact_id = id, %error, "could not clean up deleted artifact files");
        }
        Ok(json!({"deleted":true}))
    }
    pub fn bind_owner_credentials(&self, fingerprint: &str) -> Result<()> {
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let old: Option<String> = tx
            .query_row(
                "SELECT value FROM settings WHERE key='owner_credentials'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        if old.as_deref() != Some(fingerprint) {
            tx.execute("DELETE FROM sessions WHERE share_id IS NULL", [])?;
            tx.execute("DELETE FROM oauth_grants", [])?;
            tx.execute(
                "INSERT OR REPLACE INTO settings VALUES('owner_credentials',?1)",
                [fingerprint],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn catalog(&self) -> Result<Connection> {
        connect(self.root.join("catalog.sqlite"))
    }
    pub fn dir(&self, id: &str) -> Result<PathBuf> {
        Ok(self.root.join("artifacts").join(uuid(id)?))
    }
    pub fn artifact(&self, id: &str) -> Result<Connection> {
        let path = self.dir(id)?.join("artifact.sqlite");
        if !path.is_file()
            || !self.catalog()?.query_row(
                "SELECT EXISTS(SELECT 1 FROM artifacts WHERE id=?1)",
                [uuid(id)?],
                |r| r.get::<_, bool>(0),
            )?
        {
            return Err(Error::missing());
        }
        let c = connect(path)?;
        // Bound database growth as well as committed content. WAL is temporary
        // SQLite bookkeeping and is checkpointed when the connection closes.
        let page_size = c.pragma_query_value(None, "page_size", |r| r.get::<_, i64>(0))? as u64;
        c.pragma_update(
            None,
            "max_page_count",
            (self.max_artifact_bytes / page_size) as i64,
        )?;
        c.pragma_update(None, "journal_size_limit", 8 * 1024 * 1024)?;
        Ok(c)
    }
    pub fn list(&self) -> Result<Value> {
        self.search(ArtifactSearch::default())
    }
    pub fn search(&self, filter: ArtifactSearch) -> Result<Value> {
        let query = filter.query.unwrap_or_default().trim().to_lowercase();
        let c = self.catalog()?;
        let mut stmt =
            c.prepare("SELECT id,created_at,pinned FROM artifacts ORDER BY pinned DESC, created_at DESC, rowid DESC")?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut out = vec![];
        let mut unavailable = vec![];
        for (id, created, pinned) in rows {
            match self.library_entry(&id, created, pinned) {
                Ok(entry) => {
                    let matches_type = filter
                        .artifact_type
                        .as_deref()
                        .is_none_or(|t| entry["artifact_type"] == t);
                    let matches_query = query.is_empty()
                        || ["title", "id"].iter().any(|key| {
                            entry[*key]
                                .as_str()
                                .is_some_and(|s| s.to_lowercase().contains(&query))
                        });
                    if matches_type && matches_query {
                        out.push(entry);
                    }
                }
                Err(error) => unavailable.push(json!({"id":id, "reason":error.1})),
            }
        }
        out.sort_by(|a, b| {
            b["pinned"]
                .as_bool()
                .cmp(&a["pinned"].as_bool())
                .then_with(|| b["updated_at"].as_i64().cmp(&a["updated_at"].as_i64()))
        });
        let mut library = json!({"artifacts":out});
        if !unavailable.is_empty() {
            library["unavailable"] = Value::Array(unavailable);
        }
        Ok(library)
    }
    fn library_entry(&self, id: &str, created: i64, pinned: bool) -> Result<Value> {
        // Listing does not load compiled bundles. Edits include both code
        // versions and saved actions; pinning does not change this time.
        let artifact = self.artifact(id)?;
        let (version, raw, updated): (i64, String, i64) = artifact.query_row(
                "SELECT version,spec,MAX(created_at,COALESCE((SELECT MAX(created_at) FROM events),0)) FROM versions ORDER BY version DESC LIMIT 1",
                [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
        let spec: Spec = serde_json::from_str(&raw)?;
        let artifact_type =
            spec.template
                .as_ref()
                .map(|t| t.id.as_str())
                .unwrap_or(match spec.kind {
                    Kind::App => "app",
                    Kind::Presentation => "presentation",
                });
        Ok(
            json!({"id":id,"title":spec.title,"version":version,"created_at":created,"updated_at":updated,"pinned":pinned,"kind":spec.kind,"artifact_type":artifact_type}),
        )
    }
    pub fn create(&self, spec: Spec, state: Value, bundle: &str) -> Result<Value> {
        self.create_snapshot(
            &Uuid::new_v4().to_string(),
            &spec,
            &state,
            bundle,
            (1, 0),
            None,
        )
    }
    fn create_snapshot(
        &self,
        id: &str,
        spec: &Spec,
        state: &Value,
        bundle: &str,
        counters: (i64, i64),
        asset_source: Option<PathBuf>,
    ) -> Result<Value> {
        let (version, revision) = counters;
        if !state.is_object() || state.to_string().len() > 1_000_000 {
            return Err(Error::bad("initial_state must be an object <=1 MB"));
        }
        let dir = self.dir(id)?;
        fs::create_dir_all(dir.join("assets"))?;
        let result = (|| {
            if let Some(source) = asset_source {
                for asset in &spec.assets {
                    let from = source.join(&asset.id);
                    let to = dir.join("assets").join(&asset.id);
                    if fs::hard_link(&from, &to).is_err() {
                        fs::copy(from, to)?;
                    }
                }
            }
            let mut c = connect(dir.join("artifact.sqlite"))?;
            c.execute_batch("
                CREATE TABLE versions(version INTEGER PRIMARY KEY, spec TEXT NOT NULL, bundle TEXT NOT NULL, created_at INTEGER NOT NULL);
                CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL, revision INTEGER NOT NULL);
                CREATE TABLE receipts(actor_id TEXT NOT NULL, request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(actor_id,request_id));
                CREATE TABLE events(revision INTEGER PRIMARY KEY, action TEXT NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, version INTEGER NOT NULL, created_at INTEGER NOT NULL);
            ")?;
            let tx = c.transaction()?;
            tx.execute(
                "INSERT INTO versions VALUES(?4,?1,?2,?3)",
                params![serde_json::to_string(spec)?, bundle, now(), version],
            )?;
            tx.execute(
                "INSERT INTO state VALUES(1,?1,?2)",
                params![state.to_string(), revision],
            )?;
            self.quota(&tx, spec)?;
            tx.commit()?;
            self.catalog()?.execute(
                "INSERT INTO artifacts(id,created_at) VALUES(?1,?2)",
                params![id, now()],
            )?;
            Ok(
                json!({"artifact_id":id,"version":version,"revision":revision,"url":format!("/a/{id}")}),
            )
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(dir);
        }
        result
    }
    pub fn snapshot(&self, id: &str, version: Option<i64>) -> Result<(i64, Spec, String)> {
        let c = self.artifact(id)?;
        let row: Option<(i64,String,String)> = c.query_row("SELECT version,spec,bundle FROM versions WHERE version=COALESCE(?1,(SELECT MAX(version) FROM versions))", [version], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?;
        let (v, s, b) = row.ok_or_else(Error::missing)?;
        Ok((v, serde_json::from_str(&s)?, b))
    }
    pub fn test_copy(&self, id: &str) -> Result<(Store, String, i64, i64)> {
        let (version, spec, bundle, state, revision) = self.copy_snapshot(id)?;
        let dir = tempfile::tempdir()?;
        let mut copy = Store::new(dir.path().into())?
            .with_limits(self.max_artifact_bytes, self.max_asset_bytes);
        copy._temporary = Some(std::sync::Arc::new(dir));
        copy.create_snapshot(
            id,
            &spec,
            &state,
            &bundle,
            (version, revision),
            Some(self.dir(id)?.join("assets")),
        )?;
        Ok((copy, id.into(), version, revision))
    }
    fn copy_snapshot(&self, id: &str) -> Result<(i64, Spec, String, Value, i64)> {
        // Read state and its matching code version in one SQLite snapshot.
        let mut connection = self.artifact(id)?;
        let tx = connection.transaction()?;
        let (version, spec, bundle): (i64, String, String) = tx.query_row(
            "SELECT version,spec,bundle FROM versions ORDER BY version DESC LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        let (state, revision): (String, i64) =
            tx.query_row("SELECT json,revision FROM state WHERE id=1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
        tx.commit()?;
        Ok((
            version,
            serde_json::from_str(&spec)?,
            bundle,
            serde_json::from_str(&state)?,
            revision,
        ))
    }
    pub fn duplicate(&self, id: &str) -> Result<Value> {
        let (_, mut spec, bundle, state, _) = self.copy_snapshot(id)?;
        let suffix = " (copy)";
        while spec.title.len() + suffix.len() > 160 {
            spec.title.pop();
        }
        spec.title.push_str(suffix);
        self.create_snapshot(
            &Uuid::new_v4().to_string(),
            &spec,
            &state,
            &bundle,
            (1, 0),
            Some(self.dir(id)?.join("assets")),
        )
    }
    pub fn snapshot_for_edit(&self, id: &str, expected: i64) -> Result<(Spec, String)> {
        let (version, spec, bundle) = self.snapshot(id, None)?;
        if version != expected {
            return Err(Error::conflict());
        }
        Ok((spec, bundle))
    }
    pub fn live_state(
        &self,
        id: &str,
        cursor: Option<crate::live::Cursor>,
    ) -> Result<Option<crate::live::Snapshot>> {
        let c = self.artifact(id)?;
        let (version, revision) = cursor.map(|c| (c.version, c.revision)).unwrap_or((-1, -1));
        // A single SQLite statement pairs the state with both committed counters.
        let row = c.query_row("SELECT version, revision, json FROM state CROSS JOIN (SELECT MAX(version) AS version FROM versions) WHERE id=1 AND (version != ?1 OR revision != ?2)", [version, revision], |r| {
            Ok((crate::live::Cursor { version: r.get(0)?, revision: r.get(1)? }, r.get::<_, String>(2)?))
        }).optional()?;
        row.map(|(cursor, raw)| {
            Ok(crate::live::Snapshot {
                cursor,
                state: serde_json::from_str(&raw)?,
            })
        })
        .transpose()
    }
    pub fn get(&self, id: &str, version: Option<i64>, owner: bool) -> Result<Value> {
        let mut c = self.artifact(id)?;
        let tx = c.transaction()?;
        let current: i64 = tx.query_row("SELECT MAX(version) FROM versions", [], |r| r.get(0))?;
        let v = version.unwrap_or(current);
        let raw: String = tx
            .query_row("SELECT spec FROM versions WHERE version=?1", [v], |r| {
                r.get(0)
            })
            .optional()?
            .ok_or_else(Error::missing)?;
        let mut spec: Value = serde_json::from_str(&raw)?;
        let (raw_state, revision): (String, i64) =
            tx.query_row("SELECT json,revision FROM state WHERE id=1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
        let versions = {
            let mut stmt =
                tx.prepare("SELECT version,created_at FROM versions ORDER BY version DESC")?;
            stmt.query_map([], |r| {
                Ok(json!({"version":r.get::<_,i64>(0)?,"created_at":r.get::<_,i64>(1)?}))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?
        };
        if !owner {
            spec.as_object_mut().unwrap().remove("source");
            spec.as_object_mut().unwrap().remove("actions");
            spec.as_object_mut().unwrap().remove("components");
        }
        let pinned: bool =
            self.catalog()?
                .query_row("SELECT pinned FROM artifacts WHERE id=?1", [id], |r| {
                    r.get(0)
                })?;
        Ok(
            json!({"artifact_id":id,"version":v,"current_version":current,"revision":revision,"state":serde_json::from_str::<Value>(&raw_state)?,"spec":spec,"versions":versions,"pinned":pinned}),
        )
    }
    pub fn save_version(
        &self,
        id: &str,
        expected: i64,
        spec: &Spec,
        bundle: &str,
    ) -> Result<Value> {
        self.save_version_with_asset(id, expected, spec, bundle, None)
    }
    fn save_version_with_asset(
        &self,
        id: &str,
        expected: i64,
        spec: &Spec,
        bundle: &str,
        asset: Option<(PathBuf, Vec<u8>)>,
    ) -> Result<Value> {
        let mut c = self.artifact(id)?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version: i64 = tx.query_row("SELECT MAX(version) FROM versions", [], |r| r.get(0))?;
        if version != expected {
            return Err(Error::conflict());
        }
        tx.execute(
            "INSERT INTO versions VALUES(?1,?2,?3,?4)",
            params![version + 1, serde_json::to_string(spec)?, bundle, now()],
        )?;
        self.quota(&tx, spec)?;
        if let Some((path, bytes)) = &asset {
            use std::io::Write;
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(path)?;
            if let Err(e) = file.write_all(bytes).and_then(|_| file.sync_all()) {
                let _ = fs::remove_file(path);
                return Err(e.into());
            }
        }
        if let Err(e) = tx.commit() {
            if let Some((path, _)) = asset {
                let _ = fs::remove_file(path);
            }
            return Err(e.into());
        }
        self.changes.publish(id);
        Ok(json!({"artifact_id":id,"version":version+1}))
    }
    pub fn register(&self, r: Register) -> Result<Value> {
        let (mut spec, bundle) = self.snapshot_for_edit(&r.artifact_id, r.expected_version)?;
        if spec.kind == Kind::Presentation {
            return Err(Error::bad(
                "Presentation controls are server-owned; update slides instead",
            ));
        }
        let action = Action {
            source: r.source,
            input_schema: r.input_schema,
        };
        validate_action(&r.name, &action)?;
        spec.actions.insert(r.name, action);
        validate_spec(&spec)?;
        self.save_version(&r.artifact_id, r.expected_version, &spec, &bundle)
    }
    pub fn upload(&self, u: Upload) -> Result<Value> {
        if u.name.is_empty()
            || u.name.len() > 160
            || u.name.contains(['/', '\\'])
            || u.name.chars().any(char::is_control)
        {
            return Err(Error::bad(
                "Asset name must be a plain filename <=160 bytes",
            ));
        }
        if !matches!(
            u.mime.as_str(),
            "image/png"
                | "image/jpeg"
                | "image/webp"
                | "image/gif"
                | "image/avif"
                | "video/mp4"
                | "video/webm"
                | "audio/mpeg"
                | "audio/ogg"
                | "audio/wav"
        ) {
            return Err(Error::bad("Unsupported asset MIME type"));
        }
        if u.data_base64.len() > self.max_asset_bytes.div_ceil(3) * 4 {
            return Err(Error(
                axum::http::StatusCode::PAYLOAD_TOO_LARGE,
                "Asset exceeds MAX_ASSET_BYTES".into(),
                None,
            ));
        }
        let data = base64::engine::general_purpose::STANDARD
            .decode(&u.data_base64)
            .map_err(|_| Error::bad("Invalid base64"))?;
        if data.is_empty() {
            return Err(Error::bad("Asset is empty"));
        }
        if data.len() > self.max_asset_bytes {
            return Err(Error(
                axum::http::StatusCode::PAYLOAD_TOO_LARGE,
                "Asset exceeds MAX_ASSET_BYTES".into(),
                None,
            ));
        }
        let (mut spec, bundle) = self.snapshot_for_edit(&u.artifact_id, u.expected_version)?;
        if spec.assets.len() >= 128 {
            return Err(Error::bad("At most 128 assets per artifact"));
        }
        let id = Uuid::new_v4().to_string();
        let asset = Asset {
            id: id.clone(),
            name: u.name,
            mime: u.mime,
            bytes: data.len(),
        };
        let path = self.dir(&u.artifact_id)?.join("assets").join(&id);
        spec.assets.push(asset.clone());
        match self.save_version_with_asset(
            &u.artifact_id,
            u.expected_version,
            &spec,
            &bundle,
            Some((path.clone(), data)),
        ) {
            Ok(mut value) => {
                value["asset"] = serde_json::to_value(asset)?;
                Ok(value)
            }
            Err(e) => {
                let _ = fs::remove_file(path);
                Err(e)
            }
        }
    }
    pub fn asset(&self, id: &str, asset_id: &str) -> Result<(Asset, Vec<u8>)> {
        let aid = uuid(asset_id)?;
        let (_, spec, _) = self.snapshot(id, None)?;
        let asset = spec
            .assets
            .into_iter()
            .find(|a| a.id == aid)
            .ok_or_else(Error::missing)?;
        let data = fs::read(self.dir(id)?.join("assets").join(aid))?;
        Ok((asset, data))
    }
    pub fn action(&self, id: &str, call: ActionCall, actor: &Actor) -> Result<Value> {
        if call.input.to_string().len() > 64_000 {
            return Err(Error::bad("Action input exceeds 64 KB"));
        }
        uuid(&call.request_id)?;
        let mut c = self.artifact(id)?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let fingerprint = hash(&json!({"action":call.action,"input":call.input,"version":call.expected_version,"revision":call.expected_revision}).to_string());
        let prior: Option<(String, String)> = tx
            .query_row(
                "SELECT fingerprint,response FROM receipts WHERE actor_id=?1 AND request_id=?2",
                params![actor.id, call.request_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((fp, response)) = prior {
            if fp != fingerprint {
                return Err(Error::bad(
                    "request_id was already used for a different request",
                ));
            }
            return Ok(serde_json::from_str(&response)?);
        }
        let (version, raw): (i64, String) = tx.query_row(
            "SELECT version,spec FROM versions ORDER BY version DESC LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if version != call.expected_version {
            return Err(Error::conflict());
        }
        let spec: Spec = serde_json::from_str(&raw)?;
        let action = spec
            .actions
            .get(&call.action)
            .ok_or_else(|| Error::bad("Unknown action"))?;
        let validator = jsonschema::validator_for(&action.input_schema).map_err(Error::internal)?;
        if !validator.is_valid(&call.input) {
            return Err(Error::bad("Action input does not match input_schema"));
        }
        let (state, revision): (String, i64) =
            tx.query_row("SELECT json,revision FROM state WHERE id=1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })?;
        if revision != call.expected_revision {
            return Err(Error::conflict());
        }
        let result = sandbox::execute(
            &action.source,
            &serde_json::from_str(&state)?,
            &call.input,
            &serde_json::to_value(actor)?,
        )?;
        let response = json!({"state":result.state,"revision":revision+1,"version":version,"logs":result.logs});
        tx.execute(
            "UPDATE state SET json=?1,revision=?2 WHERE id=1",
            params![result.state.to_string(), revision + 1],
        )?;
        tx.execute(
            "INSERT INTO receipts VALUES(?1,?2,?3,?4)",
            params![actor.id, call.request_id, fingerprint, response.to_string()],
        )?;
        tx.execute(
            "INSERT INTO events VALUES(?1,?2,?3,?4,?5,?6)",
            params![
                revision + 1,
                call.action,
                actor.id,
                actor.name,
                version,
                now()
            ],
        )?;
        // Guest actions cannot grow response-sized retry logs without bound.
        // Evicted requests still cannot execute twice: their expected revisions are stale.
        tx.execute("DELETE FROM receipts WHERE rowid NOT IN (SELECT rowid FROM receipts ORDER BY rowid DESC LIMIT 64)",[])?;
        tx.execute(
            "DELETE FROM events WHERE revision <= ?1",
            [revision + 1 - 1000],
        )?;
        self.quota(&tx, &spec)?;
        tx.commit()?;
        self.changes.publish(id);
        Ok(response)
    }
    fn invitation_code(&self, share_id: &str, code_hash: &str) -> String {
        let mut mac = self.invitation_key.clone();
        mac.update(share_id.as_bytes());
        mac.update(code_hash.as_bytes());
        format!("{:x}", mac.finalize().into_bytes())
    }

    fn invitation_url(&self, share_id: &str, code_hash: &str) -> String {
        format!(
            "/s/{share_id}#code={}",
            self.invitation_code(share_id, code_hash)
        )
    }

    pub fn create_share(&self, id: &str, name: &str, can_edit: bool) -> Result<Value> {
        let mut result = self.create_shares(id, &[name.to_owned()], can_edit)?;
        Ok(result["shares"][0].take())
    }
    pub fn create_shares(&self, id: &str, names: &[String], can_edit: bool) -> Result<Value> {
        self.artifact(id)?;
        if names.is_empty() || names.len() > 20 {
            return Err(Error::bad("Add between 1 and 20 people at a time"));
        }
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut shares = Vec::new();
        for name in names {
            let name = name.trim();
            if name.is_empty() || name.len() > 80 || name.chars().any(char::is_control) {
                return Err(Error::bad(
                    "Recipient name must be 1–80 bytes without control characters",
                ));
            }
            let share_id = Uuid::new_v4().to_string();
            let code = token();
            tx.execute("INSERT INTO shares(id,artifact_id,name,code_hash,can_edit,created_at) VALUES(?1,?2,?3,?4,?5,?6)", params![share_id,id,name,hash(&code),can_edit,now()])?;
            shares.push(json!({"share_id":share_id,"artifact_id":id,"name":name,"can_edit":can_edit,"code":code,"url":format!("/s/{share_id}"),"invitation_url":self.invitation_url(&share_id, &hash(&code))}));
        }
        tx.commit()?;
        Ok(json!({"shares":shares}))
    }
    pub fn update_share(&self, share_id: &str, can_edit: bool) -> Result<Value> {
        if self.catalog()?.execute(
            "UPDATE shares SET can_edit=?1 WHERE id=?2 AND revoked=0",
            params![can_edit, uuid(share_id)?],
        )? == 0
        {
            return Err(Error::missing());
        }
        Ok(json!({"share_id":share_id,"can_edit":can_edit}))
    }
    pub fn rotate_share(&self, share_id: &str) -> Result<Value> {
        let share_id = uuid(share_id)?;
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (id, name, can_edit): (String, String, bool) = tx
            .query_row(
                "SELECT artifact_id,name,can_edit FROM shares WHERE id=?1 AND revoked=0",
                [&share_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .ok_or_else(Error::missing)?;
        let code = token();
        tx.execute(
            "UPDATE shares SET code_hash=?1 WHERE id=?2",
            params![hash(&code), share_id],
        )?;
        tx.execute("DELETE FROM sessions WHERE share_id=?1", [&share_id])?;
        tx.commit()?;
        Ok(
            json!({"share_id":share_id,"artifact_id":id,"name":name,"can_edit":can_edit,"code":code,"url":format!("/s/{share_id}"),"invitation_url":self.invitation_url(&share_id, &hash(&code))}),
        )
    }
    pub fn revoke_all_shares(&self, id: &str) -> Result<Value> {
        self.set_general_access(id, "private", false)?;
        Ok(json!({"revoked":true}))
    }
    pub fn general_access(&self, id: &str) -> Result<Value> {
        let c = self.catalog()?;
        let public: Option<(String, bool)> = c
            .query_row(
                "SELECT id,can_edit FROM public_links WHERE artifact_id=?1 AND enabled=1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((link, can_edit)) = public {
            return Ok(json!({"mode":"public","url":format!("/p/{link}"),"can_edit":can_edit}));
        }
        let invited: bool = c.query_row(
            "SELECT EXISTS(SELECT 1 FROM shares WHERE artifact_id=?1 AND revoked=0)",
            [id],
            |r| r.get(0),
        )?;
        Ok(json!({"mode":if invited {"invited"} else {"private"},"can_edit":false}))
    }
    pub fn set_general_access(&self, id: &str, mode: &str, can_edit: bool) -> Result<Value> {
        self.artifact(id)?;
        if !matches!(mode, "private" | "invited" | "public") {
            return Err(Error::bad("Access must be private, invited, or public"));
        }
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if mode == "public" {
            // Re-enabling always creates a fresh link. Old URLs and sessions stay revoked.
            tx.execute("INSERT INTO public_links(artifact_id,id,enabled,can_edit) VALUES(?1,?2,1,?3) ON CONFLICT(artifact_id) DO UPDATE SET id=CASE WHEN enabled=1 THEN id ELSE excluded.id END, enabled=1, can_edit=excluded.can_edit", params![id, Uuid::new_v4().to_string(), can_edit])?;
        } else {
            tx.execute("DELETE FROM public_sessions WHERE link_id IN (SELECT id FROM public_links WHERE artifact_id=?1)", [id])?;
            tx.execute(
                "UPDATE public_links SET enabled=0 WHERE artifact_id=?1",
                [id],
            )?;
            if mode == "private" {
                tx.execute("UPDATE shares SET revoked=1 WHERE artifact_id=?1", [id])?;
            }
        }
        tx.commit()?;
        self.general_access(id)
    }
    pub fn open_public(&self, link: &str, name: &str) -> Result<(String, String)> {
        let name = name.trim();
        if name.is_empty() || name.len() > 80 || name.chars().any(char::is_control) {
            return Err(Error::bad(
                "Name must be 1–80 bytes without control characters",
            ));
        }
        let link = uuid(link)?;
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let id: String = tx
            .query_row(
                "SELECT artifact_id FROM public_links WHERE id=?1 AND enabled=1",
                [&link],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(Error::missing)?;
        tx.execute("DELETE FROM public_sessions WHERE expires<?1", [now()])?;
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM public_sessions", [], |r| r.get(0))?;
        if count >= 10_000 {
            return Err(Error(
                axum::http::StatusCode::TOO_MANY_REQUESTS,
                "Too many active visitors; try again later".into(),
                None,
            ));
        }
        let value = token();
        tx.execute(
            "INSERT INTO public_sessions VALUES(?1,?2,?3,?4,?5)",
            params![
                hash(&value),
                link,
                Uuid::new_v4().to_string(),
                name,
                now() + 86400 * 7
            ],
        )?;
        tx.commit()?;
        Ok((id, value))
    }
    pub fn export(&self, id: &str, version: Option<i64>, source: bool) -> Result<Value> {
        // get() reads the selected version and current state in one SQLite snapshot.
        // Export only this artifact's content, never the catalog or session records.
        let data = self.get(id, version, true)?;
        let mut result = json!({
            "format":"open-artifact", "format_version":1,
            "artifact_id":id, "version":data["version"], "revision":data["revision"],
            "title":data["spec"]["title"], "state":data["state"]
        });
        if source {
            result["spec"] = data["spec"].clone();
            let mut assets = Vec::new();
            for asset in data["spec"]["assets"].as_array().unwrap() {
                let asset_id = asset["id"].as_str().unwrap();
                let bytes = fs::read(self.dir(id)?.join("assets").join(uuid(asset_id)?))?;
                let mut asset = asset.clone();
                asset["data_base64"] =
                    json!(base64::engine::general_purpose::STANDARD.encode(bytes));
                assets.push(asset);
            }
            result["assets"] = json!(assets);
        }
        Ok(result)
    }
    pub fn record_open(&self, token: &str, id: &str, link: &str) -> Result<()> {
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let actor = Self::session_actor(&tx, token, id, link)?;
        // Named sessions share the invitation ID. Public sessions have individual actor IDs.
        let key = if actor.id == link { link } else { "public" };
        tx.execute(
            "INSERT INTO share_opens(artifact_id,link_key,open_count,last_opened_at) VALUES(?1,?2,1,?3)
             ON CONFLICT(artifact_id,link_key) DO UPDATE SET open_count=open_count+1, last_opened_at=MAX(last_opened_at,excluded.last_opened_at)",
            params![id, key, now()],
        )?;
        tx.commit()?;
        Ok(())
    }
    pub fn shares(&self, id: &str) -> Result<Value> {
        self.artifact(id)?;
        let c = self.catalog()?;
        let mut s = c.prepare("SELECT s.id,s.name,s.can_edit,s.revoked,s.code_hash,COALESCE(o.open_count,0),o.last_opened_at
            FROM shares s LEFT JOIN share_opens o ON o.artifact_id=s.artifact_id AND o.link_key=s.id
            WHERE s.artifact_id=?1 ORDER BY s.created_at DESC")?;
        let shares = s.query_map([id], |r| {
            let share_id: String = r.get(0)?;
            let revoked: bool = r.get(3)?;
            let mut share = json!({"share_id":share_id,"name":r.get::<_,String>(1)?,"can_edit":r.get::<_,bool>(2)?,"revoked":revoked,"open_count":r.get::<_,i64>(5)?,"last_opened_at":r.get::<_,Option<i64>>(6)?});
            if !revoked {
                let code_hash: String = r.get(4)?;
                share["invitation_url"] = json!(self.invitation_url(&share_id, &code_hash));
            }
            Ok(share)
        })?.collect::<std::result::Result<Vec<_>,_>>()?;
        let public_opens = c.query_row(
            "SELECT open_count,last_opened_at FROM share_opens WHERE artifact_id=?1 AND link_key='public'",
            [id],
            |r| Ok(json!({"open_count":r.get::<_,i64>(0)?, "last_opened_at":r.get::<_,i64>(1)?})),
        ).optional()?;
        Ok(
            json!({"shares":shares,"general_access":self.general_access(id)?,"public_opens":public_opens}),
        )
    }
    pub fn revoke(&self, share_id: &str) -> Result<Value> {
        if self
            .catalog()?
            .execute("UPDATE shares SET revoked=1 WHERE id=?1", [uuid(share_id)?])?
            == 0
        {
            return Err(Error::missing());
        }
        Ok(json!({"revoked":true}))
    }
    pub fn session(&self, share_id: Option<&str>) -> Result<String> {
        let value = token();
        let c = self.catalog()?;
        c.execute("DELETE FROM sessions WHERE expires<?1", [now()])?;
        c.execute(
            "INSERT INTO sessions VALUES(?1,?2,?3)",
            params![hash(&value), share_id, now() + 86400 * 7],
        )?;
        Ok(value)
    }
    pub fn redeem(&self, share_id: &str, code: &str) -> Result<(String, String)> {
        let mut c = self.catalog()?;
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let share_id = uuid(share_id)?;
        let (id, code_hash): (String, String) = tx
            .query_row(
                "SELECT artifact_id,code_hash FROM shares WHERE id=?1 AND revoked=0",
                [&share_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(Error::unauthorized)?;
        if !crate::auth::equal(&hash(code), &code_hash)
            && !crate::auth::equal(code, &self.invitation_code(&share_id, &code_hash))
        {
            return Err(Error::unauthorized());
        }
        // Rotation cannot slip between checking the old code and creating a session.
        let value = token();
        tx.execute("DELETE FROM sessions WHERE expires<?1", [now()])?;
        tx.execute(
            "INSERT INTO sessions VALUES(?1,?2,?3)",
            params![hash(&value), share_id, now() + 86400 * 7],
        )?;
        tx.commit()?;
        Ok((id, value))
    }
    pub fn owner_session(&self, token: &str) -> Result<bool> {
        Ok(self
            .catalog()?
            .query_row(
                "SELECT 1 FROM sessions WHERE token_hash=?1 AND share_id IS NULL AND expires>?2",
                params![hash(token), now()],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    }
    pub fn share_session(&self, token: &str, id: &str, link: &str) -> Result<Actor> {
        Self::session_actor(&self.catalog()?, token, id, link)
    }
    fn session_actor(c: &Connection, token: &str, id: &str, link: &str) -> Result<Actor> {
        let actor = c.query_row("SELECT shares.id,shares.name,shares.can_edit FROM sessions JOIN shares ON sessions.share_id=shares.id WHERE token_hash=?1 AND artifact_id=?2 AND expires>?3 AND revoked=0 AND shares.id=?4", params![hash(token),id,now(),link], |r| Ok(Actor {id:r.get(0)?,name:r.get(1)?,role:if r.get::<_,bool>(2)? {"editor"} else {"viewer"}.into()})).optional()?;
        if let Some(actor) = actor {
            return Ok(actor);
        }
        c.query_row("SELECT actor_id,name,can_edit FROM public_sessions JOIN public_links ON public_sessions.link_id=public_links.id WHERE token_hash=?1 AND artifact_id=?2 AND expires>?3 AND enabled=1 AND public_links.id=?4", params![hash(token),id,now(),link], |r| Ok(Actor {id:r.get(0)?,name:r.get(1)?,role:if r.get::<_,bool>(2)? {"editor"} else {"viewer"}.into()})).optional()?.ok_or_else(Error::unauthorized)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn spec() -> Spec {
        serde_json::from_value(json!({"title":"Test","source":"export default ()=>null", "css":"", "actions":{},"assets":[]})).unwrap()
    }
    #[test]
    fn library_copy_keeps_state_and_assets_after_shared_original_is_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path().into()).unwrap();
        let original = store.create(spec(), json!({"count":7}), "bundle").unwrap();
        let id = original["artifact_id"].as_str().unwrap();
        let uploaded = store
            .upload(Upload {
                artifact_id: id.into(),
                expected_version: 1,
                name: "photo.png".into(),
                mime: "image/png".into(),
                data_base64: "AQID".into(),
            })
            .unwrap();
        let asset = uploaded["asset"]["id"].as_str().unwrap();
        let invite = store.create_share(id, "Guest", true).unwrap();
        let share = invite["share_id"].as_str().unwrap();
        let (_, session) = store
            .redeem(share, invite["code"].as_str().unwrap())
            .unwrap();
        let public = store.set_general_access(id, "public", false).unwrap();
        let link = public["url"].as_str().unwrap().trim_start_matches("/p/");
        let (_, public_session) = store.open_public(link, "Reader").unwrap();
        let copy = store.duplicate(id).unwrap();
        let other = copy["artifact_id"].as_str().unwrap();
        assert_eq!(store.general_access(other).unwrap()["mode"], "private");
        store.delete(id).unwrap();
        assert!(store.artifact(id).is_err());
        assert!(store.share_session(&session, id, share).is_err());
        assert!(store.share_session(&public_session, id, link).is_err());
        assert_eq!(store.asset(other, asset).unwrap().1, [1, 2, 3]);
        assert_eq!(
            store.get(other, None, true).unwrap()["state"],
            json!({"count":7})
        );
    }
    #[test]
    fn unavailable_artifact_does_not_hide_healthy_entries() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path().into()).unwrap();
        let healthy = store.create(spec(), json!({}), "bundle").unwrap();
        let missing = Uuid::new_v4().to_string();
        store
            .catalog()
            .unwrap()
            .execute(
                "INSERT INTO artifacts(id,created_at) VALUES(?1,0)",
                [&missing],
            )
            .unwrap();
        let assets = store.dir(&missing).unwrap().join("assets");
        fs::create_dir_all(&assets).unwrap();
        let retained = assets.join(Uuid::new_v4().to_string());
        fs::write(&retained, b"saved asset").unwrap();
        let recovered = Store::new(dir.path().into()).unwrap();
        let listed = recovered.list().unwrap();
        assert_eq!(listed["artifacts"][0]["id"], healthy["artifact_id"]);
        assert_eq!(listed["unavailable"][0]["id"], missing);
        assert_eq!(fs::read(retained).unwrap(), b"saved asset");
    }
    #[test]
    fn version_must_match_at_snapshot_and_at_commit() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::new(dir.path().into()).unwrap();
        let created = store.create(spec(), json!({}), "old bundle").unwrap();
        let id = created["artifact_id"].as_str().unwrap();
        assert!(matches!(
            store.snapshot_for_edit(id, 2),
            Err(Error(axum::http::StatusCode::CONFLICT, _, _))
        ));
        let (snapshot, bundle) = store.snapshot_for_edit(id, 1).unwrap();
        store.save_version(id, 1, &snapshot, "new bundle").unwrap();
        assert_eq!(
            store.save_version(id, 1, &snapshot, &bundle).unwrap_err().0,
            axum::http::StatusCode::CONFLICT
        );
        assert_eq!(store.snapshot(id, None).unwrap().2, "new bundle");
    }
    #[test]
    fn legacy_components_and_explicit_empty_components_are_distinct() {
        let legacy = spec();
        assert!(!legacy.components.is_empty());
        let mut raw = serde_json::to_value(legacy).unwrap();
        raw["components"] = json!({});
        assert!(
            serde_json::from_value::<Spec>(raw)
                .unwrap()
                .components
                .is_empty()
        );
    }
    #[test]
    fn pins_migrate_and_survive_restart_and_asset_recovery() {
        let dir = tempfile::tempdir().unwrap();
        connect(dir.path().join("catalog.sqlite"))
            .unwrap()
            .execute_batch(
                "CREATE TABLE artifacts(id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)",
            )
            .unwrap();
        let s = Store::new(dir.path().into()).unwrap();
        let first = s.create(spec(), json!({}), "bundle").unwrap()["artifact_id"]
            .as_str()
            .unwrap()
            .to_owned();
        s.create(spec(), json!({}), "bundle").unwrap();
        s.pin(&first, true).unwrap();
        let uploaded = s
            .upload(Upload {
                artifact_id: first.clone(),
                expected_version: 1,
                name: "a.png".into(),
                mime: "image/png".into(),
                data_base64: base64::engine::general_purpose::STANDARD.encode([1, 2, 3]),
            })
            .unwrap();
        let aid = uploaded["asset"]["id"].as_str().unwrap();
        let orphan = s
            .dir(&first)
            .unwrap()
            .join("assets")
            .join(Uuid::new_v4().to_string());
        fs::write(&orphan, b"interrupted upload").unwrap();
        s.catalog()
            .unwrap()
            .execute(
                "ALTER TABLE artifacts ADD COLUMN folder TEXT NOT NULL DEFAULT 'Projects'",
                [],
            )
            .unwrap();
        let s = Store::new(dir.path().into()).unwrap();
        assert!(!orphan.exists());
        assert_eq!(s.asset(&first, aid).unwrap().1, vec![1, 2, 3]);
        assert_eq!(s.list().unwrap()["artifacts"][0]["id"], first);
        assert_eq!(s.list().unwrap()["artifacts"][0]["pinned"], true);
        assert_eq!(
            s.pin(&Uuid::new_v4().to_string(), true).unwrap_err().0,
            axum::http::StatusCode::NOT_FOUND
        );
    }
    #[test]
    fn library_tracks_code_and_state_edits_without_pin_changing_edit_time() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::new(dir.path().into()).unwrap();
        let first = s.create(spec(), json!({}), "bundle").unwrap()["artifact_id"]
            .as_str()
            .unwrap()
            .to_owned();
        let mut actionable = spec();
        actionable.actions.insert(
            "save".into(),
            Action {
                source: "state.saved=true; return state;".into(),
                input_schema: json!({"type":"object"}),
            },
        );
        let second = s.create(actionable, json!({}), "bundle").unwrap()["artifact_id"]
            .as_str()
            .unwrap()
            .to_owned();
        for (id, time) in [(&first, 100), (&second, 200)] {
            s.artifact(id)
                .unwrap()
                .execute("UPDATE versions SET created_at=?1", [time])
                .unwrap();
        }
        assert_eq!(s.list().unwrap()["artifacts"][0]["id"], second);
        assert_eq!(s.list().unwrap()["artifacts"][0]["updated_at"], 200);
        s.save_version(&first, 1, &spec(), "updated bundle")
            .unwrap();
        s.artifact(&first)
            .unwrap()
            .execute("UPDATE versions SET created_at=300 WHERE version=2", [])
            .unwrap();
        assert_eq!(s.list().unwrap()["artifacts"][0]["id"], first);
        s.action(
            &second,
            ActionCall {
                action: "save".into(),
                input: json!({}),
                expected_revision: 0,
                expected_version: 1,
                request_id: Uuid::new_v4().to_string(),
            },
            &Actor::owner("Owner"),
        )
        .unwrap();
        s.artifact(&second)
            .unwrap()
            .execute("UPDATE events SET created_at=400", [])
            .unwrap();
        assert_eq!(s.list().unwrap()["artifacts"][0]["id"], second);
        assert_eq!(s.list().unwrap()["artifacts"][0]["updated_at"], 400);
        s.pin(&first, true).unwrap();
        let items = s.list().unwrap();
        assert_eq!(items["artifacts"][0]["id"], first);
        assert_eq!(items["artifacts"][0]["updated_at"], 300);
        assert_eq!(items["artifacts"][1]["updated_at"], 400);
    }

    #[test]
    fn quotas_roll_back_versions_assets_and_state() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::new(dir.path().into())
            .unwrap()
            .with_limits(1024 * 1024, 100_000);
        let id = s.create(spec(), json!({}), "bundle").unwrap()["artifact_id"]
            .as_str()
            .unwrap()
            .to_owned();
        let too_large = s
            .save_version(&id, 1, &spec(), &"x".repeat(1024 * 1024))
            .unwrap_err();
        assert_eq!(too_large.0, axum::http::StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(s.snapshot(&id, None).unwrap().0, 1);
        // Both database growth and uploaded bytes count toward the same quota.
        s.save_version(&id, 1, &spec(), &"x".repeat(480_000))
            .unwrap();
        let err = s
            .upload(Upload {
                artifact_id: id.clone(),
                expected_version: 2,
                name: "x.png".into(),
                mime: "image/png".into(),
                data_base64: base64::engine::general_purpose::STANDARD.encode(vec![0; 99_999]),
            })
            .unwrap_err();
        assert_eq!(err.0, axum::http::StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(
            fs::read_dir(s.dir(&id).unwrap().join("assets"))
                .unwrap()
                .count(),
            0
        );
        assert_eq!(s.snapshot(&id, None).unwrap().0, 2);
        let mut next = spec();
        next.actions.insert(
            "grow".into(),
            Action {
                source: "state.large='a'.repeat(800000); return state;".into(),
                input_schema: json!({"type":"object"}),
            },
        );
        // A separate artifact still works after the first reaches its quota.
        let other = s.create(next, json!({}), "bundle").unwrap()["artifact_id"]
            .as_str()
            .unwrap()
            .to_owned();
        let e = s
            .action(
                &other,
                ActionCall {
                    action: "grow".into(),
                    input: json!({}),
                    expected_revision: 0,
                    expected_version: 1,
                    request_id: Uuid::new_v4().to_string(),
                },
                &Actor::owner("Owner"),
            )
            .unwrap_err();
        assert_eq!(e.0, axum::http::StatusCode::PAYLOAD_TOO_LARGE);
        let saved = s.get(&other, None, true).unwrap();
        assert_eq!(saved["revision"], 0);
        assert_eq!(saved["state"], json!({}));
        assert_eq!(
            s.artifact(&other)
                .unwrap()
                .query_row("SELECT COUNT(*) FROM receipts", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
        let failed = s
            .create(spec(), json!({}), &"x".repeat(2 * 1024 * 1024))
            .unwrap_err();
        assert_eq!(failed.0, axum::http::StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(s.list().unwrap()["artifacts"].as_array().unwrap().len(), 2);
    }
}
