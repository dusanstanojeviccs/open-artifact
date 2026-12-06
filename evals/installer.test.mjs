import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  cp,
  mkdir,
  writeFile,
  readFile,
  stat,
  readlink,
  rm,
  readdir,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { manageService } from "../scripts/local-service.mjs";

test("installer prompts on the controlling terminal and never echoes the password", () => {
  const result = spawnSync("python3", ["evals/installer-tty.py"], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

// Release CI supplies its real archive. Regular checks build a fixture from the
// current binary and dependencies and exercise the identical install path.
test(
  "precompiled installer: checksums, upgrade, local compilation and persistent service setup",
  { timeout: 600000 },
  async (t) => {
    await mkdir("release", { recursive: true });
    const dir = await mkdtemp(resolve("release", "install-test-")),
      target =
        process.env.RELEASE_TARGET ||
        `${process.arch === "arm64" ? "aarch64" : "x86_64"}-${process.platform === "darwin" ? "apple-darwin" : "unknown-linux-musl"}`,
      name = `open-artifact-${target}`;
    t.after(() => rm(dir, { recursive: true, force: true }));
    const downloads = join(dir, "downloads/latest"),
      archive = join(downloads, name + ".tar.gz");
    await mkdir(downloads, { recursive: true });
    const existing = resolve("release", name + ".tar.gz");
    if (process.env.RELEASE_TARGET) {
      assert.ok(existsSync(existing), "Release archive required");
      await cp(existing, archive);
    } else {
      const runtime = join(dir, name);
      await mkdir(join(runtime, "bin"), { recursive: true });
      await mkdir(join(runtime, "scripts"));
      await cp(
        "target/debug/open-artifact",
        join(runtime, "bin/open-artifact"),
      );
      spawnSync("strip", [join(runtime, "bin/open-artifact")]);
      await cp(process.execPath, join(runtime, "bin/node"));
      for (const entry of ["dist", "web", "ui", "skills", "node_modules"])
        await cp(entry, join(runtime, entry), {
          recursive: true,
          dereference: true,
        });
      await rm(join(runtime, "node_modules/.bin"), {
        recursive: true,
        force: true,
      });
      for (const entry of [
        "compile.mjs",
        "review-browser.mjs",
        "mcp-stdio.mjs",
        "mcp-auth.mjs",
        "mcp-login.mjs",
        "install-runtime.mjs",
        "local-service.mjs",
      ])
        await cp(join("scripts", entry), join(runtime, "scripts", entry));
      for (const entry of ["package.json", "package-lock.json", "LICENSE"])
        await cp(entry, join(runtime, entry));
      await writeFile(
        join(runtime, "VERSION"),
        (await readFile("Cargo.toml", "utf8")).match(
          /^version = "([^"]+)"/m,
        )[1] + "\n",
      );
      const r = spawnSync("tar", ["-czf", archive, "-C", dir, name], {
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      await rm(runtime, { recursive: true, force: true });
    }
    const checksum = () =>
      readFile(archive).then((x) =>
        createHash("sha256").update(x).digest("hex"),
      );
    const base = join(dir, "installation's folder $test"),
      configDir = join(dir, "config"),
      binDir = join(dir, "bin");
    const env = {
      ...process.env,
      TMPDIR: dir,
      OPEN_ARTIFACT_RELEASES_URL: pathToFileURL(join(dir, "downloads")).href,
      OPEN_ARTIFACT_INSTALL_DIR: base,
      OPEN_ARTIFACT_CONFIG_DIR: configDir,
      OPEN_ARTIFACT_BIN_DIR: binDir,
      OPEN_ARTIFACT_NO_SERVICE: "1",
      ARTIFACT_USERNAME: "installer-admin",
      ARTIFACT_PASSWORD: randomBytes(20).toString("hex"),
    };
    // A minimal PATH also proves no npm/cargo is called by the installer/runtime.
    const commandDir = join(dir, "commands");
    await mkdir(commandDir);
    for (const tool of [
      "bash",
      "curl",
      "tar",
      "uname",
      "mktemp",
      "id",
      "awk",
      "sha256sum",
      "shasum",
      "rm",
      "gzip",
    ]) {
      const lookup = spawnSync("which", [tool], { encoding: "utf8" });
      if (lookup.status === 0) {
        const { symlink } = await import("node:fs/promises");
        await symlink(lookup.stdout.trim(), join(commandDir, tool));
      }
    }
    env.PATH = commandDir;
    env.XDG_CONFIG_HOME = join(dir, "service-config");
    env.OPEN_ARTIFACT_SERVICE_TEST_LOG = join(dir, "service-commands.log");
    for (const command of ["systemctl", "loginctl", "launchctl"]) {
      await writeFile(
        join(commandDir, command),
        '#!/bin/sh\nprintf "%s\\n" "$0 $*" >> "$OPEN_ARTIFACT_SERVICE_TEST_LOG"\nexit "${OPEN_ARTIFACT_SERVICE_TEST_STATUS:-0}"\n',
        { mode: 0o700 },
      );
    }
    // Run the default auto-service installation on Linux using command stubs
    // and an isolated XDG config directory. Never change the owner's services.
    if (process.platform === "linux") delete env.OPEN_ARTIFACT_NO_SERVICE;
    function install() {
      return spawnSync("/bin/bash", [resolve("scripts/install.sh")], {
        env,
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 1024 * 1024,
      });
    }
    await t.test(
      "rejects altered downloads without changing the existing install",
      async () => {
        await writeFile(
          join(downloads, "checksums.txt"),
          `${"0".repeat(64)}  ${name}.tar.gz\n`,
        );
        const r = install();
        assert.notEqual(r.status, 0);
        assert.match(r.stderr, /Checksum mismatch/);
        assert.equal(existsSync(base), false);
      },
    );
    await writeFile(
      join(downloads, "checksums.txt"),
      `${await checksum()}  ${name}.tar.gz\n`,
    );
    let credentials, oldRuntime;
    await t.test(
      "installs precompiled runtime with the chosen private admin login",
      async () => {
        const r = install();
        assert.equal(r.status, 0, r.stderr + r.stdout);
        credentials = JSON.parse(
          await readFile(join(configDir, "config.json"), "utf8"),
        );
        assert.equal(credentials.allow_outside_requests, false);
        assert.ok(credentials.password.length >= 12);
        assert.equal(credentials.username, env.ARTIFACT_USERNAME);
        assert.equal(credentials.password, env.ARTIFACT_PASSWORD);
        assert.equal(credentials.api_token, undefined);
        assert.ok(!r.stdout.includes(credentials.password));

        assert.equal(
          (await stat(join(configDir, "config.json"))).mode & 0o777,
          0o600,
        );
        if (process.platform === "linux") {
          const commands = await readFile(
            env.OPEN_ARTIFACT_SERVICE_TEST_LOG,
            "utf8",
          );
          assert.match(commands, /loginctl enable-linger/);
          assert.match(
            commands,
            /systemctl --user enable open-artifact.service/,
          );
          assert.match(
            commands,
            /systemctl --user restart open-artifact.service/,
          );
          assert.match(
            await readFile(
              join(env.XDG_CONFIG_HOME, "systemd/user/open-artifact.service"),
              "utf8",
            ),
            /Restart=always/,
          );
        }
        const status = spawnSync(
          join(binDir, "open-artifact"),
          ["service", "status"],
          { env, encoding: "utf8" },
        );
        assert.equal(status.status, 0, status.stderr);
        const commands = await readFile(
          env.OPEN_ARTIFACT_SERVICE_TEST_LOG,
          "utf8",
        );
        assert.match(
          commands,
          process.platform === "linux"
            ? /systemctl --user status open-artifact.service/
            : /launchctl print gui/,
        );
        const failed = spawnSync(
          join(binDir, "open-artifact"),
          ["service", "status"],
          {
            env: { ...env, OPEN_ARTIFACT_SERVICE_TEST_STATUS: "1" },
            encoding: "utf8",
          },
        );
        assert.notEqual(
          failed.status,
          0,
          "A service manager failure must reach the installed CLI",
        );
        oldRuntime = await readlink(join(base, "current"));
        const version = spawnSync(
          join(binDir, "open-artifact"),
          ["--version"],
          { env, encoding: "utf8" },
        );
        assert.equal(version.status, 0, version.stderr);
        assert.ok(
          version.stdout.includes(
            (await readFile("Cargo.toml", "utf8")).match(
              /^version = "([^"]+)"/m,
            )[1],
          ),
        );
      },
    );
    const socket = createServer();
    await new Promise((r) => socket.listen(0, "127.0.0.1", r));
    const port = socket.address().port;
    await new Promise((r) => socket.close(r));
    const origin = `http://127.0.0.1:${port}`;
    credentials.port = port;
    credentials.public_url = origin;
    await writeFile(
      join(configDir, "config.json"),
      JSON.stringify(credentials),
      { mode: 0o600 },
    );
    let server,
      log = "",
      artifact,
      cookie;
    async function start() {
      server = spawn(join(binDir, "open-artifact"), [], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      server.stderr.on("data", (d) => (log += d));
      server.stdout.on("data", (d) => (log += d));
      for (let i = 0; i < 100; i++) {
        if (server.exitCode !== null) throw Error(log);
        try {
          if ((await fetch(origin + "/healthz")).ok) {
            const signedIn = await fetch(origin + "/api/login", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                username: credentials.username,
                password: credentials.password,
              }),
            });
            assert.equal(signedIn.status, 200);
            cookie = signedIn.headers.get("set-cookie").split(";")[0];
            return;
          }
        } catch {}
        await delay(100);
      }
      throw Error(log);
    }
    async function stop() {
      if (server?.exitCode === null) {
        const exited = new Promise((r) => server.once("exit", r));
        server.kill("SIGTERM");
        await exited;
      }
    }
    t.after(stop);
    async function tool(name, args) {
      const r = await fetch(origin + "/api/tools/" + name, {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: origin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
      });
      const d = await r.json();
      assert.equal(r.status, 200, JSON.stringify(d));
      return d;
    }
    await t.test(
      "installed bundle builds React, Tailwind and shadcn with no system Node/npm",
      async () => {
        await start();
        artifact = await tool("create_artifact", {
          title: "Installed app",
          source:
            "import {Button} from '@/components/ui/button'; export default function App(){return <Button className='text-red-500'>Local runtime</Button>}",
          initial_state: { saved: "keep me" },
        });
        const saved = await tool("get_artifact", {
          artifact_id: artifact.artifact_id,
        });
        assert.equal(saved.state.saved, "keep me");
        await stop();
      },
    );
    await t.test(
      "upgrading preserves config, data and a recoverable previous runtime",
      async () => {
        const before = await readFile(join(configDir, "config.json"), "utf8");
        const r = install();
        assert.equal(r.status, 0, r.stderr + r.stdout);
        assert.equal(
          await readFile(join(configDir, "config.json"), "utf8"),
          before,
        );
        assert.notEqual(await readlink(join(base, "current")), oldRuntime);
        assert.ok(existsSync(oldRuntime));
        await start();
        const saved = await tool("get_artifact", {
          artifact_id: artifact.artifact_id,
        });
        assert.equal(saved.state.saved, "keep me");
        await stop();
      },
    );
    await t.test(
      "invalid upgrade config does not replace the running version",
      async () => {
        const before = await readlink(join(base, "current"));
        const bad = {
          ...credentials,
          allow_outside_requests: false,
          host: "0.0.0.0",
        };
        await writeFile(join(configDir, "config.json"), JSON.stringify(bad));
        const r = install();
        assert.notEqual(r.status, 0);
        assert.equal(await readlink(join(base, "current")), before);
        await writeFile(
          join(configDir, "config.json"),
          JSON.stringify(credentials),
        );
      },
    );
    await t.test(
      "service commands enable boot persistence on Linux and login persistence on macOS",
      async () => {
        for (const platform of ["linux", "darwin"]) {
          const home = join(dir, "service-" + platform),
            calls = [];
          const run = (cmd, args) => {
            calls.push([cmd, args]);
            return true;
          };
          await manageService({
            platform,
            home,
            base,
            launcher: join(binDir, "open-artifact"),
            action: "install",
            run,
          });
          if (platform === "linux") {
            const unit = await readFile(
              join(home, ".config/systemd/user/open-artifact.service"),
              "utf8",
            );
            assert.match(unit, /Restart=always/);
            assert.match(unit, /UMask=0077/);
            assert.ok(
              calls.some(
                ([c, a]) => c === "loginctl" && a[0] === "enable-linger",
              ),
            );
            assert.ok(
              calls.some(([c, a]) => c === "systemctl" && a.includes("enable")),
            );
          } else {
            const plist = await readFile(
              join(home, "Library/LaunchAgents/sh.openartifact.server.plist"),
              "utf8",
            );
            assert.match(plist, /<key>KeepAlive<\/key><true\/>/);
            assert.ok(
              calls.some(([c, a]) => c === "launchctl" && a[0] === "bootstrap"),
            );
          }
          for (const action of [
            "status",
            "stop",
            "start",
            "restart",
            "uninstall",
          ])
            await manageService({
              platform,
              home,
              base,
              launcher: join(binDir, "open-artifact"),
              action,
              run,
            });
          assert.ok(
            existsSync(join(credentials.data_dir, "catalog.sqlite")),
            "Uninstall preserves data",
          );
        }
        await assert.rejects(
          manageService({
            platform: "linux",
            home: join(dir, "fail"),
            base,
            launcher: join(binDir, "open-artifact"),
            action: "install",
            run: () => false,
          }),
          /lingering/,
        );
      },
    );
  },
);

test("installer refuses malformed configuration without logging its contents", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oa-config-eval-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const configDir = join(dir, "config"),
    src = join(dir, "source");
  await mkdir(configDir);
  await mkdir(src);
  await writeFile(join(src, "VERSION"), "0.1.0");
  const secret = "never-include-this-password-in-output";
  await writeFile(join(configDir, "config.json"), `{"password":"${secret}",`);
  const r = spawnSync(process.execPath, ["scripts/install-runtime.mjs", src], {
    encoding: "utf8",
    env: {
      ...process.env,
      OPEN_ARTIFACT_INSTALL_DIR: join(dir, "runtime"),
      OPEN_ARTIFACT_CONFIG_DIR: configDir,
      OPEN_ARTIFACT_BIN_DIR: join(dir, "bin"),
      OPEN_ARTIFACT_NO_SERVICE: "1",
      ARTIFACT_USERNAME: "installer-admin",
      ARTIFACT_PASSWORD: randomBytes(20).toString("hex"),
    },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Invalid JSON in the existing configuration/);
  assert.ok(!(r.stdout + r.stderr).includes(secret));
});
