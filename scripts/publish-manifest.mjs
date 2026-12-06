import { readdir, appendFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const image = process.env.IMAGE;
const digests = await readdir(process.env.DIGEST_DIRECTORY);
if (digests.length !== 2 || digests.some((d) => !/^[a-f0-9]{64}$/.test(d)))
  throw Error(
    "Both native architecture digests are required before publishing.",
  );
const tags = JSON.parse(process.env.IMAGE_METADATA).tags;
if (!tags?.length || tags.some((t) => !t.startsWith(image + ":")))
  throw Error("Invalid image tags");
execFileSync(
  "docker",
  [
    "buildx",
    "imagetools",
    "create",
    ...tags.flatMap((t) => ["--tag", t]),
    ...digests.map((d) => `${image}@sha256:${d}`),
  ],
  { stdio: "inherit" },
);
const manifest = JSON.parse(
  execFileSync(
    "docker",
    [
      "buildx",
      "imagetools",
      "inspect",
      tags[0],
      "--format",
      "{{json .Manifest}}",
    ],
    { encoding: "utf8" },
  ),
);
if (!/^sha256:[a-f0-9]{64}$/.test(manifest.digest))
  throw Error("Published image digest missing");
const platforms = new Set(
  (manifest.manifests || [])
    .filter((m) => m.platform?.os === "linux")
    .map((m) => m.platform.architecture),
);
if (!platforms.has("amd64") || !platforms.has("arm64"))
  throw Error("Published manifest is missing an architecture");
await appendFile(process.env.GITHUB_OUTPUT, `digest=${manifest.digest}\n`);
console.log(
  `Published and checked ${image}@${manifest.digest} for amd64 and arm64.`,
);
