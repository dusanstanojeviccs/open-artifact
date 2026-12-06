#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { openSync } from "node:fs";
import { ReadStream, WriteStream } from "node:tty";
import { createInterface } from "node:readline/promises";
import { spawn } from "node:child_process";
import { serverOrigin, tokenRequest, saveCredentials } from "./mcp-auth.mjs";

const origin = serverOrigin(process.argv[2] || process.env.ARTIFACT_SERVER_URL);
const verifier = randomBytes(32).toString("base64url");
const redirect = origin + "/oauth/complete";
const registered = await fetch(origin + "/oauth/register", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    client_name: "Open Artifact terminal",
    redirect_uris: [redirect],
    token_endpoint_auth_method: "none",
  }),
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});
if (!registered.ok)
  throw Error(`Could not start login (HTTP ${registered.status}).`);
const { client_id } = await registered.json();
const query = new URLSearchParams({
  client_id,
  redirect_uri: redirect,
  response_type: "code",
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  resource: origin + "/mcp",
  scope: "artifacts",
  state: randomBytes(24).toString("hex"),
});
const url = `${origin}/oauth/authorize?${query}`;
console.error(
  `Sign in in your browser, then paste the one-time code here:\n${url}`,
);
const browser = spawn(
  process.platform === "darwin" ? "open" : "xdg-open",
  [url],
  { stdio: "ignore", detached: true },
);
browser.on("error", () => {});
browser.unref();
let input, output, rl;
try {
  input = new ReadStream(openSync("/dev/tty", "r"));
  output = new WriteStream(openSync("/dev/tty", "w"));
  rl = createInterface({ input, output, terminal: true });
  const code = (await rl.question("Connection code: ")).trim();
  if (!/^[a-f0-9]{64}$/.test(code))
    throw Error("Copy the complete connection code from the browser.");
  const tokens = await tokenRequest(origin, {
    grant_type: "authorization_code",
    client_id,
    redirect_uri: redirect,
    code_verifier: verifier,
    code,
  });
  await saveCredentials(origin, { client_id, ...tokens });
  console.error(
    "Connected. Your client can now use open-artifact mcp. Manage access at " +
      origin +
      "/connections",
  );
} finally {
  rl?.close();
  input?.destroy();
  output?.destroy();
}
