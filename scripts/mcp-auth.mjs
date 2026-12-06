import {
  mkdir,
  readFile,
  writeFile,
  rename,
  lstat,
  chmod,
} from "node:fs/promises";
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
function file(origin) {
  return join(
    directory(),
    createHash("sha256").update(origin).digest("hex") + ".json",
  );
}
export async function saveCredentials(origin, credentials) {
  const dir = directory();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!(await lstat(dir)).isDirectory() || (await lstat(dir)).isSymbolicLink())
    throw Error("Client config directory must not be a symlink.");
  await chmod(dir, 0o700);
  const temporary = file(origin) + "." + randomBytes(8).toString("hex");
  await writeFile(temporary, JSON.stringify(credentials), {
    mode: 0o600,
    flag: "wx",
  });
  await rename(temporary, file(origin));
}
export async function readCredentials(origin) {
  try {
    return JSON.parse(await readFile(file(origin), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw Error("Could not read client login. Run open-artifact login again.");
  }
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
  let credentials = await readCredentials(origin);
  if (!credentials) throw Error(`Sign in first: open-artifact login ${origin}`);
  if (credentials.expires_at <= Date.now() + 30000) {
    // Another adapter may have refreshed while this one was serving requests.
    // Lock refresh across processes: rotated refresh tokens must never be reused.
    // A new login must not inherit a lock abandoned by an interrupted login.
    const clientHash = createHash("sha256")
      .update(credentials.client_id)
      .digest("hex");
    const lock = file(origin) + "." + clientHash + ".lock";
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch (e) {
      if (e.code === "EEXIST")
        throw Error(
          "Another client is refreshing its login. Retry shortly; if it stopped, run open-artifact login again.",
        );
      throw e;
    }
    const { rmdir } = await import("node:fs/promises");
    try {
      credentials = await readCredentials(origin);
      if (credentials.expires_at <= Date.now() + 30000) {
        credentials = {
          ...credentials,
          ...(await tokenRequest(origin, {
            grant_type: "refresh_token",
            client_id: credentials.client_id,
            refresh_token: credentials.refresh_token,
          })),
        };
        await saveCredentials(origin, credentials);
      }
    } finally {
      await rmdir(lock);
    }
  }
  return credentials.access_token;
}
