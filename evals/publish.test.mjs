import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

test("release manifest requires both builds and exports the combined digest", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oa-publish-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const digests = join(dir, "digests");
  await mkdir(digests);
  const image = "dusanstanojeviccs/open-artifact";
  const digest = "sha256:" + "c".repeat(64);
  const calls = join(dir, "calls");
  const output = join(dir, "output");
  await writeFile(
    join(dir, "docker"),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.TEST_CALLS, JSON.stringify(args) + '\\n');
if (args[2] === 'inspect') console.log(JSON.stringify({
  digest: ${JSON.stringify(digest)},
  manifests: JSON.parse(process.env.TEST_ARCHES).map(architecture => ({platform: {os: 'linux', architecture}}))
}));
`,
    { mode: 0o700 },
  );
  const env = {
    ...process.env,
    PATH: dir + ":" + process.env.PATH,
    IMAGE: image,
    DIGEST_DIRECTORY: digests,
    IMAGE_METADATA: JSON.stringify({
      tags: [image + ":0.1.3", image + ":latest"],
    }),
    GITHUB_OUTPUT: output,
    TEST_CALLS: calls,
    TEST_ARCHES: JSON.stringify(["amd64", "arm64", "unknown"]),
  };
  const run = (extra = {}) =>
    spawnSync(process.execPath, [resolve("scripts/publish-manifest.mjs")], {
      env: { ...env, ...extra },
      encoding: "utf8",
    });
  await writeFile(join(digests, "a".repeat(64)), "");
  const incomplete = run();
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.stderr, /Both native architecture digests/);
  await assert.rejects(readFile(calls), { code: "ENOENT" });
  await writeFile(join(digests, "b".repeat(64)), "");
  const invalidTags = run({
    IMAGE_METADATA: JSON.stringify({ tags: ["other/image:latest"] }),
  });
  assert.notEqual(invalidTags.status, 0);
  await assert.rejects(readFile(calls), { code: "ENOENT" });
  const success = run();
  assert.equal(success.status, 0, success.stderr);
  assert.equal(await readFile(output, "utf8"), `digest=${digest}\n`);
  const commands = (await readFile(calls, "utf8"))
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.deepEqual(commands[0], [
    "buildx",
    "imagetools",
    "create",
    "--tag",
    image + ":0.1.3",
    "--tag",
    image + ":latest",
    image + "@sha256:" + "a".repeat(64),
    image + "@sha256:" + "b".repeat(64),
  ]);
  await rm(output);
  const missingArchitecture = run({ TEST_ARCHES: JSON.stringify(["amd64"]) });
  assert.notEqual(missingArchitecture.status, 0);
  assert.match(missingArchitecture.stderr, /missing an architecture/);
  await assert.rejects(readFile(output), { code: "ENOENT" });
});
