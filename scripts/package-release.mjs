import { cp, mkdir, readFile, writeFile, rm, chmod } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
const target = process.argv[2];
const windows = target === "x86_64-pc-windows-msvc";
if (
  !windows &&
  !/^(x86_64|aarch64)-(unknown-linux-musl|apple-darwin)$/.test(target || "")
)
  throw Error("Pass a supported Rust target");
const expectedArch = target.startsWith("aarch64") ? "arm64" : "x64";
const expectedPlatform = windows
  ? "win32"
  : target.endsWith("darwin")
    ? "darwin"
    : "linux";
if (process.arch !== expectedArch || process.platform !== expectedPlatform)
  throw Error(
    "Package releases on a native runner so Node and native dependencies match the target",
  );
const name = `open-artifact-${target}`,
  root = resolve("release", name);
await rm(root, { recursive: true, force: true });
await mkdir(join(root, "bin"), { recursive: true });
const manifest = await readFile("Cargo.toml", "utf8"),
  version = manifest.match(/^version = "([^"]+)"/m)[1];
await cp(
  `target/${target}/release/open-artifact${windows ? ".exe" : ""}`,
  join(root, windows ? "bin/open-artifact.exe" : "bin/open-artifact"),
);
await cp(process.execPath, join(root, windows ? "bin/node.exe" : "bin/node"));
await chmod(join(root, windows ? "bin/node.exe" : "bin/node"), 0o755);
// Official Node distributions include its license and third-party notices.
await cp(
  resolve(dirname(process.execPath), windows ? "LICENSE" : "../LICENSE"),
  join(root, "NODE-LICENSE"),
);
for (const name of ["node_modules", "dist", "web", "ui", "skills"])
  await cp(name, join(root, name), { recursive: true, dereference: true });
await rm(join(root, "node_modules/.bin"), { recursive: true, force: true });
await mkdir(join(root, "scripts"));
for (const name of [
  "compile.mjs",
  "review-browser.mjs",
  "mcp-stdio.mjs",
  "mcp-auth.mjs",
  "mcp-login.mjs",
  "local-service.mjs",
  "install-runtime.mjs",
])
  await cp(join("scripts", name), join(root, "scripts", name));
for (const name of ["package.json", "package-lock.json", "LICENSE"])
  await cp(name, join(root, name));
await writeFile(join(root, "VERSION"), version + "\n");
const tar = spawnSync(
  "tar",
  ["-czf", `release/${name}.tar.gz`, "-C", "release", name],
  { stdio: "inherit" },
);
if (tar.status !== 0) process.exit(tar.status || 1);
console.log(
  `Packaged ${name}, with Node ${process.version} and local dependencies`,
);
