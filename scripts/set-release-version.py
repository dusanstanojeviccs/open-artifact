"""Set the Rust package version and print the corresponding release tag."""

import re
import sys
import tomllib
from pathlib import Path

version = sys.argv[1].removeprefix("v")
component = r"(?:0|[1-9][0-9]*)"
if not re.fullmatch(rf"{component}\.{component}\.{component}", version):
    sys.exit("Enter a stable version such as 0.1.5 or v0.1.5.")

manifest = Path("Cargo.toml")
lockfile = Path("Cargo.lock")
package = tomllib.loads(manifest.read_text())["package"]
if tuple(map(int, version.split("."))) <= tuple(map(int, package["version"].split("-")[0].split("."))):
    sys.exit(f"Choose a version newer than {package['version']}.")

# Preserve Cargo's formatting and leave dependency versions untouched.
for path, section in [(manifest, "[package]"), (lockfile, "[[package]]")]:
    prefix = f'{section}\nname = "{package["name"]}"\nversion = "'
    old = prefix + package["version"] + '"'
    contents = path.read_text()
    if contents.count(old) != 1:
        sys.exit(f"Expected one matching package version in {path}.")
    path.write_text(contents.replace(old, prefix + version + '"'))

print(f"v{version}")
