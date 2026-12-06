import {
  mkdir,
  readFile,
  writeFile,
  rm,
  rmdir,
  lstat,
  chmod,
} from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { homedir } from "node:os";
import { createHash, randomBytes } from "node:crypto";

export function serverOrigin(value = "http://localhost:3000") {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        (url.hostname === "localhost" ||
          url.hostname === "[::1]" ||
          /^127\.(\d{1,3}\.){2}\d{1,3}$/.test(url.hostname)))
    )
  )
    throw Error("Use an HTTPS server address, or HTTP on localhost.");
  return url.origin;
}
function directory() {
  return (
    process.env.OPEN_ARTIFACT_CLIENT_CONFIG_DIR ||
    join(homedir(), ".config/open-artifact/clients")
  );
}
function loginPath(origin) {
  return join(directory(), createHash("sha256").update(origin).digest("hex"));
}
// A single conditional SQLite update makes replacing a login atomic with
// respect to refreshes running in other adapter processes.
async function withLogin(origin, operation, { replace = false } = {}) {
  const dir = directory();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!(await lstat(dir)).isDirectory())
    throw Error("Client config directory must not be a symlink.");
  await chmod(dir, 0o700);
  const base = loginPath(origin);
  const legacy = base + ".json";
  const path = base + ".sqlite";
  await writeFile(path, "", { flag: "a", mode: 0o600 });
  const db = new DatabaseSync(path);
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS login (id INTEGER PRIMARY KEY CHECK(id=1), generation TEXT NOT NULL, credentials TEXT NOT NULL)",
    );
    if (replace) {
      const result = operation(db);
      await rm(legacy, { force: true });
      return result;
    }
    let raw;
    try {
      raw = await readFile(legacy, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (raw !== undefined) {
      try {
        JSON.parse(raw);
      } catch {
        throw Error(
          "Could not read client login. Run open-artifact login again.",
        );
      }
      db.prepare("INSERT OR IGNORE INTO login VALUES(1, ?, ?)").run(
        randomBytes(16).toString("hex"),
        raw,
      );
      await rm(legacy, { force: true });
    }
    return operation(db);
  } finally {
    db.close();
  }
}
export async function saveCredentials(origin, credentials) {
  await withLogin(
    origin,
    (db) =>
      db
        .prepare("INSERT OR REPLACE INTO login VALUES(1, ?, ?)")
        .run(randomBytes(16).toString("hex"), JSON.stringify(credentials)),
    { replace: true },
  );
}
async function currentLogin(origin) {
  return withLogin(origin, (db) => {
    const row = db
      .prepare("SELECT generation, credentials FROM login WHERE id=1")
      .get();
    return (
      row && {
        generation: row.generation,
        credentials: JSON.parse(row.credentials),
      }
    );
  });
}
export async function readCredentials(origin) {
  return (await currentLogin(origin))?.credentials ?? null;
}
export async function tokenRequest(origin, body) {
  const res = await fetch(origin + "/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, resource: origin + "/mcp" }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw Error(
      `Login could not be completed (HTTP ${res.status}). Run open-artifact login again.`,
    );
  const data = await res.json();
  return { ...data, expires_at: Date.now() + data.expires_in * 1000 };
}
export async function accessToken(origin) {
  if (process.env.ARTIFACT_API_TOKEN) return process.env.ARTIFACT_API_TOKEN;
  while (true) {
    const login = await currentLogin(origin);
    if (!login) throw Error(`Sign in first: open-artifact login ${origin}`);
    if (login.credentials.expires_at > Date.now() + 30000)
      return login.credentials.access_token;
    const lock = loginPath(origin) + "." + login.generation + ".lock";
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch (e) {
      if (e.code === "EEXIST")
        throw Error(
          "Another client is refreshing its login. Retry shortly; if it stopped, run open-artifact login again.",
        );
      throw e;
    }
    try {
      const current = await currentLogin(origin);
      if (current?.generation !== login.generation) continue;
      const credentials = current.credentials;
      if (credentials.expires_at > Date.now() + 30000)
        return credentials.access_token;
      const renewed = await tokenRequest(origin, {
        grant_type: "refresh_token",
        client_id: credentials.client_id,
        refresh_token: credentials.refresh_token,
      });
      const saved = await withLogin(origin, (db) =>
        db
          .prepare("UPDATE login SET credentials=? WHERE generation=?")
          .run(
            JSON.stringify({ ...credentials, ...renewed }),
            current.generation,
          ),
      );
      if (saved.changes) return renewed.access_token;
    } finally {
      await rmdir(lock);
    }
  }
}
