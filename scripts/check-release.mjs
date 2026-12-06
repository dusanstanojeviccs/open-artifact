import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const version = (await readFile("Cargo.toml", "utf8")).match(
  /^version = "([^"]+)"/m,
)[1];
const ref = process.env.GITHUB_REF;
if (ref !== `refs/tags/v${version}`)
  throw Error("Release tag must match the Cargo.toml version");
execFileSync("git", ["merge-base", "--is-ancestor", "HEAD", "origin/main"]);
console.log(`Validated release v${version} from main`);
