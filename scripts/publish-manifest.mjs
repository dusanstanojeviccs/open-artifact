import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const {
  IMAGE: image,
  GITHUB_REF_NAME: release,
  CERTIFICATE_IDENTITY: identity,
} = process.env;
const digests = await readdir(process.env.DIGEST_DIRECTORY);
if (digests.length !== 2 || digests.some((d) => !/^[a-f0-9]{64}$/.test(d)))
  throw Error(
    "Both native architecture digests are required before publishing.",
  );
if (!/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(release) || !identity)
  throw Error("Expected a release tag and signing identity");

function docker(...args) {
  return execFileSync("docker", ["buildx", "imagetools", ...args], {
    encoding: "utf8",
  });
}
const metadata = join(process.env.RUNNER_TEMP, "manifest-metadata.json");
docker(
  "create",
  "--metadata-file",
  metadata,
  "--tag",
  `${image}:staging-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
  ...digests.map((d) => `${image}@sha256:${d}`),
);
const digest = JSON.parse(await readFile(metadata, "utf8"))[
  "containerimage.descriptor"
]?.digest;
if (!/^sha256:[a-f0-9]{64}$/.test(digest))
  throw Error("Manifest digest missing");
const source = `${image}@${digest}`;
const manifest = JSON.parse(
  docker("inspect", source, "--format", "{{json .Manifest}}"),
);
const platforms = new Set(
  (manifest.manifests || [])
    .filter((m) => m.platform?.os === "linux")
    .map((m) => m.platform.architecture),
);
if (
  manifest.digest !== digest ||
  !platforms.has("amd64") ||
  !platforms.has("arm64")
)
  throw Error(
    "Staged manifest has the wrong digest or is missing an architecture",
  );
execFileSync("cosign", ["sign", "--yes", source], { stdio: "inherit" });
execFileSync(
  "cosign",
  [
    "verify",
    source,
    "--certificate-identity",
    identity,
    "--certificate-oidc-issuer",
    "https://token.actions.githubusercontent.com",
  ],
  { stdio: "inherit" },
);

const version = release.slice(1);
const tags = [version];
if (!version.includes("-")) {
  // Checkout fetches all tags after this job acquires the shared publishing lock.
  const stable = execFileSync(
    "git",
    ["tag", "--merged", "origin/main", "--sort=-v:refname"],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
  const minor = version.split(".").slice(0, 2).join(".");
  if (stable.find((tag) => tag.startsWith(`v${minor}.`)) === release)
    tags.push(minor);
  if (stable[0] === release) tags.push("latest");
}
docker(
  "create",
  ...tags.flatMap((tag) => ["--tag", `${image}:${tag}`]),
  source,
);
console.log(`Published ${tags.join(", ")} at ${digest}`);
