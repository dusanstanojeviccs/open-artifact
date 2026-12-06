import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

test("release promotion verifies and signs a staged digest before advancing eligible tags", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oa-publish-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const digests = join(dir, "digests");
  await mkdir(digests);
  const image = "example/artifact",
    digest = "sha256:" + "c".repeat(64);
  const calls = join(dir, "calls");
  for (const command of ["docker", "git", "cosign"]) {
    await writeFile(
      join(dir, command),
      `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.TEST_CALLS, JSON.stringify([${JSON.stringify(command)},...args])+"\\n");
if (args.includes("--metadata-file")) fs.writeFileSync(args[args.indexOf("--metadata-file")+1],JSON.stringify({"containerimage.descriptor":{digest:process.env.DIGEST}}));
if (args[2] === "inspect") console.log(JSON.stringify({digest:process.env.DIGEST, manifests:process.env.ARCHES.split(",").map(architecture=>({platform:{os:"linux",architecture}}))}));
if (args[0] === "tag") console.log("v1.0.0\\nv0.1.4\\nv0.1.3");
if (args[0] === process.env.FAIL) process.exit(1);
`,
      { mode: 0o700 },
    );
  }
  async function run(extra = {}) {
    await writeFile(calls, "");
    const result = spawnSync(
      process.execPath,
      [resolve("scripts/publish-manifest.mjs")],
      {
        env: {
          ...process.env,
          PATH: dir + ":" + process.env.PATH,
          IMAGE: image,
          DIGEST: digest,
          TEST_CALLS: calls,
          DIGEST_DIRECTORY: digests,
          ARCHES: "amd64,arm64,unknown",
          RUNNER_TEMP: dir,
          GITHUB_RUN_ID: "42",
          GITHUB_RUN_ATTEMPT: "2",
          GITHUB_REF_NAME: "v1.0.0",
          CERTIFICATE_IDENTITY: "test-identity",
          ...extra,
        },
        encoding: "utf8",
      },
    );
    const commands = (await readFile(calls, "utf8"))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map(JSON.parse);
    return { result, commands };
  }
  await writeFile(join(digests, "a".repeat(64)), "");
  assert.notEqual((await run()).result.status, 0);
  await writeFile(join(digests, "b".repeat(64)), "");
  for (const extra of [
    { ARCHES: "amd64" },
    { FAIL: "verify" },
    { FAIL: "sign" },
  ]) {
    const { result, commands } = await run(extra);
    assert.notEqual(result.status, 0);
    assert.equal(commands.filter((cmd) => cmd.includes("create")).length, 1);
    assert.ok(commands[0].includes(image + ":staging-42-2"));
  }
  for (const [version, tags] of [
    ["1.0.0", ["1.0.0", "1.0", "latest"]],
    ["0.1.3", ["0.1.3"]],
    ["0.1.4", ["0.1.4", "0.1"]],
    ["2.0.0-rc.1", ["2.0.0-rc.1"]],
  ]) {
    const { result, commands } = await run({ GITHUB_REF_NAME: "v" + version });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(commands[1][4], image + "@" + digest);
    assert.equal(commands[2][1], "sign");
    assert.equal(commands[3][1], "verify");
    assert.deepEqual(commands.at(-1), [
      "docker",
      "buildx",
      "imagetools",
      "create",
      ...tags.flatMap((tag) => ["--tag", image + ":" + tag]),
      image + "@" + digest,
    ]);
  }
});
