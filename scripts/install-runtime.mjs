import {
  cp,
  mkdir,
  writeFile,
  readFile,
  lstat,
  symlink,
  rename,
  rm,
  chmod,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
const src = resolve(process.argv[2]),
  home = homedir();
const base = resolve(
  process.env.OPEN_ARTIFACT_INSTALL_DIR ||
    join(home, ".local/share/open-artifact"),
);
const configDir = resolve(
  process.env.OPEN_ARTIFACT_CONFIG_DIR || join(home, ".config/open-artifact"),
);
const binDir = resolve(
  process.env.OPEN_ARTIFACT_BIN_DIR || join(home, ".local/bin"),
);
for (const path of [base, configDir, binDir]) {
  if (/[\n\r\0]/.test(path))
    throw Error("Installation paths must not contain control characters");
  await mkdir(path, { recursive: true, mode: 0o700 });
}
const version = (await readFile(join(src, "VERSION"), "utf8")).trim();
if (!/^\d+\.\d+\.\d+(?:[.-][A-Za-z0-9.-]+)?$/.test(version))
  throw Error("Invalid release version");
const current = join(base, "current"),
  config = join(configDir, "config.json");
try {
  if (!(await lstat(current)).isSymbolicLink())
    throw Error("current must be an installation symlink");
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
let settings;
try {
  if ((await lstat(config)).isSymbolicLink())
    throw Error("Config must not be a symlink");
  const rawConfig = await readFile(config, "utf8");
  try {
    settings = JSON.parse(rawConfig);
  } catch {
    throw Error(
      "Invalid JSON in the existing configuration; nothing was replaced",
    );
  }
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  settings = {
    username: "admin",
    password: randomBytes(18).toString("hex"),
    api_token: randomBytes(32).toString("hex"),
    public_url: "http://localhost:3000",
    allow_outside_requests: false,
    data_dir: join(base, "data"),
    max_artifact_bytes: 268435456,
    max_asset_bytes: 16777216,
  };
  await writeFile(config, JSON.stringify(settings, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
}
await chmod(config, 0o600);
const destination = join(
  base,
  "versions",
  `${version}-${randomBytes(5).toString("hex")}`,
);
await mkdir(join(base, "versions"), { recursive: true, mode: 0o700 });
await cp(src, destination, { recursive: true, dereference: true });
const check = spawnSync(
  join(destination, "bin/open-artifact"),
  ["--config", config, "--check-config"],
  { stdio: "inherit", env: { ...process.env, APP_DIR: destination } },
);
if (check.status !== 0) {
  await rm(destination, { recursive: true, force: true });
  throw Error("Configuration validation failed; previous runtime retained");
}
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'";
const launcher = `#!/bin/sh\nset -eu\nexport APP_DIR=${quote(current)}\nexport ARTIFACT_CONFIG="\${ARTIFACT_CONFIG:-${config.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("$", "\\$").replaceAll("`", "\\`")}}"\nif [ "\${1:-}" = service ]; then\n shift\n exec "$APP_DIR/bin/node" "$APP_DIR/scripts/local-service.mjs" ${quote(base)} ${quote(config)} ${quote(join(binDir, "open-artifact"))} "$@"\nfi\nexec "$APP_DIR/bin/open-artifact" "$@"\n`;
await writeFile(join(binDir, ".open-artifact.new"), launcher, { mode: 0o700 });
await rm(join(base, "current.new"), { force: true });
await symlink(destination, join(base, "current.new"));
await rename(join(base, "current.new"), current);
await rename(join(binDir, ".open-artifact.new"), join(binDir, "open-artifact"));
console.log(
  `Installed Open Artifact ${version}. Login and API token are stored in ${config} (readable only by you).`,
);
console.log(`Command: ${join(binDir, "open-artifact")}`);
if (process.env.OPEN_ARTIFACT_NO_SERVICE === "1")
  console.log("Background service skipped because OPEN_ARTIFACT_NO_SERVICE=1.");
else {
  const result = spawnSync(
    join(current, "bin/node"),
    [
      join(current, "scripts/local-service.mjs"),
      base,
      config,
      join(binDir, "open-artifact"),
      "install",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0)
    throw Error(
      "Installed, but background service setup failed. Run open-artifact service install after fixing the reported problem.",
    );
}
console.log(
  `Server address: ${settings.public_url || "http://localhost:3000"}`,
);
