// Opt-in check against installed clients. No model calls or account credentials.
// Linux + bubblewrap isolates each client's home and config without changing ours.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import {
  clientSetup,
  skillCommand,
  SKILL_DIRECTORIES,
  SKILL_FILES,
  CURSOR_TERMINAL_COMMAND,
} from "../website/lib/clients.mjs";

const root = resolve(".");
assert.ok(
  existsSync(resolve("target/debug/open-artifact")),
  "Build the server with cargo build --locked first.",
);
const toolRoot = resolve(
  process.env.CLIENT_TEST_TOOL_ROOT || join(homedir(), ".local/share/mise"),
);
await mkdir(join(root, ".config.local"), { recursive: true });
const dir = await mkdtemp(join(root, ".config.local", "clients-"));
const socket = createServer();
await new Promise((r) => socket.listen(0, "127.0.0.1", r));
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const origin = `http://127.0.0.1:${port}`;
const password = randomBytes(24).toString("hex");
await writeFile(
  join(dir, "server.json"),
  JSON.stringify({
    username: "client-test",
    password,
    port,
    public_url: origin,
    data_dir: join(dir, "data"),
  }),
  { mode: 0o600 },
);
const serverEnv = { ...process.env };
for (const key of [
  "ARTIFACT_CONFIG",
  "ARTIFACT_USERNAME",
  "ARTIFACT_PASSWORD",
  "ARTIFACT_API_TOKEN",
  "PUBLIC_URL",
  "PORT",
  "HOST",
  "ALLOW_OUTSIDE_REQUESTS",
  "DATA_DIR",
  "RAILWAY_PUBLIC_DOMAIN",
])
  delete serverEnv[key];
const server = spawn(
  resolve("target/debug/open-artifact"),
  ["--config", join(dir, "server.json")],
  { stdio: "ignore", env: serverEnv },
);
const serverDone = new Promise((r) => server.once("exit", r));
let browser;
const report = [];
const selected = process.argv.slice(2);
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(origin + "/healthz")).ok) {
        ready = true;
        break;
      }
    } catch {}
    if (server.exitCode !== null) throw Error("Test server stopped");
    await delay(50);
  }
  assert.ok(ready, "The temporary artifact server did not start");
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    headless: true,
  });
  const context = await browser.newContext();
  await context.request.post(origin + "/api/login", {
    data: { username: "client-test", password },
  });
  for (const id of selected.length
    ? selected
    : ["claude", "cursor", "codex", "opencode"]) {
    const workspace = join(dir, id, "work"),
      home = join(dir, id, "home");
    await mkdir(join(workspace, "bin"), { recursive: true });
    await mkdir(join(home, ".codex"), { recursive: true });
    await writeFile(
      join(home, ".codex/config.toml"),
      'mcp_oauth_credentials_store = "file"\n',
    );
    await writeFile(
      join(workspace, "bin/xdg-open"),
      '#!/bin/sh\nprintf "%s" "$1" > /tmp/oa-work/authorize-url\n',
      { mode: 0o700 },
    );
    const safeEnv = Object.fromEntries(
      [
        "HOME",
        "USER",
        "LOGNAME",
        "PATH",
        "LANG",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
      ]
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    );
    const env = {
      ...safeEnv,
      PATH: "/tmp/oa-work/bin:" + safeEnv.PATH,
      BROWSER: "/tmp/oa-work/bin/xdg-open",
      TERM: "dumb",
      NO_COLOR: "1",
      DISABLE_AUTOUPDATER: "1",
      OPENCODE_DISABLE_AUTOUPDATE: "1",
    };
    const sandbox = [
      "--ro-bind",
      "/",
      "/",
      "--bind",
      home,
      homedir(),
      ...(existsSync(toolRoot) ? ["--ro-bind", toolRoot, toolRoot] : []),
      "--tmpfs",
      "/tmp",
      "--bind",
      workspace,
      "/tmp/oa-work",
      "--tmpfs",
      "/run/user",
      "--dev",
      "/dev",
      "--proc",
      "/proc",
      "--unshare-pid",
      "--die-with-parent",
      "--chdir",
      "/tmp/oa-work",
      "--",
    ];
    const binary = id === "cursor" ? "cursor-agent" : id;
    const version = execFileSync(binary, ["--version"], {
      encoding: "utf8",
    }).trim();
    async function run(command, authenticate = false) {
      await rm(join(workspace, "authorize-url"), { force: true });
      const child = spawn(
        "bwrap",
        [...sandbox, "script", "-q", "-e", "-c", command, "/dev/null"],
        { env, stdio: ["pipe", "pipe", "pipe"] },
      );
      let output = "",
        exited = false,
        status;
      child.stdout.on("data", (d) => (output += d));
      child.stderr.on("data", (d) => (output += d));
      const done = new Promise((r) =>
        child.once("exit", (code) => {
          exited = true;
          status = code;
          r();
        }),
      );
      let approved = false;
      try {
        for (let i = 0; i < 600 && !exited; i++) {
          if (authenticate && !approved) {
            let url;
            try {
              url = await readFile(join(workspace, "authorize-url"), "utf8");
            } catch {}
            url ||= output
              .replace(/\x1b\[[0-9;]*m/g, "")
              .match(
                /http:\/\/(?:127\.0\.0\.1|localhost):\d+\/oauth\/authorize\?[^\s]+/,
              )?.[0];
            if (url) {
              const page = await context.newPage();
              await page.goto(url);
              await page
                .getByRole("button", { name: "Connect", exact: true })
                .click();
              await page
                .waitForURL((u) => u.pathname !== "/oauth/authorize", {
                  waitUntil: "commit",
                })
                .catch((e) => {
                  if (!e.message.includes("ERR_CONNECTION_REFUSED")) throw e;
                });
              approved = true;
              await page.close();
            }
          }
          await delay(100);
        }
        assert.ok(
          exited,
          `${id}: timed out running ${command}\n${output.slice(-2500)}`,
        );
        assert.equal(status, 0, `${id}: ${command}\n${output.slice(-2500)}`);
        return output;
      } catch (error) {
        throw Error(
          `${id}: ${command}\n${error.message.replace(/http:\/\/[^\s]+/g, "[test URL]")}\n${output.replace(/http:\/\/[^\s]+/g, "[test URL]").slice(-1800)}`,
        );
      } finally {
        if (!exited) {
          child.kill("SIGTERM");
          await done;
        }
      }
    }
    const setup = clientSetup(id, origin);
    if (id === "cursor") {
      await mkdir(join(workspace, ".cursor"));
      await writeFile(join(workspace, setup.file), setup.code);
      const [enable, login, list] = CURSOR_TERMINAL_COMMAND.split("\n");
      await run(enable);
      await run(login, true);
      const tools = await run(list);
      assert.match(tools, /get_building_skill/);
      assert.match(tools, /create_artifact/);
    } else {
      for (const command of setup.code.split("\n")) {
        const output = await run(command, /mcp (add|login|auth)/.test(command));
        if (id === "claude" && command.includes("mcp get"))
          assert.match(output, /Connected/);
        if (id === "opencode" && command.includes("mcp list"))
          assert.match(output, /connected/i);
        if (id === "codex" && command.includes("mcp list"))
          assert.match(output, /OAuth/i);
      }
    }
    await run(skillCommand(id));
    for (const file of SKILL_FILES)
      assert.equal(
        await readFile(join(workspace, SKILL_DIRECTORIES[id], file), "utf8"),
        await readFile(join(root, "skills/build-artifact", file), "utf8"),
      );
    if (id === "opencode")
      assert.match(await run("opencode debug skill"), /build-artifact/);
    report.push({ client: id, version, mcp: "passed", skillFiles: "passed" });
    console.log(
      `PASS ${id} ${version}: real registration, browser OAuth, connection check, all skill files.`,
    );
  }
  await mkdir("evals/results", { recursive: true });
  await writeFile(
    "evals/results/client-setup.json",
    JSON.stringify(report, null, 2),
  );
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill("SIGTERM");
    await serverDone;
  }
  await rm(dir, { recursive: true, force: true });
}
