use crate::error::{Error, Result};
use include_dir::{Dir, include_dir};
use std::collections::BTreeMap;

static UI: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/ui");
pub fn defaults() -> BTreeMap<String, String> {
    fn visit(dir: &Dir<'_>, out: &mut BTreeMap<String, String>) {
        for file in dir.files() {
            let path = file.path().to_string_lossy();
            if valid_path(&path) {
                out.insert(
                    path.to_string(),
                    file.contents_utf8().expect("UTF-8 component").into(),
                );
            }
        }
        for dir in dir.dirs() {
            visit(dir, out);
        }
    }
    let mut out = BTreeMap::new();
    visit(&UI, &mut out);
    out
}
pub fn valid_path(path: &str) -> bool {
    path.len() <= 160
        && ["components/", "hooks/", "lib/"]
            .iter()
            .any(|prefix| path.starts_with(prefix))
        && [".tsx", ".ts", ".jsx", ".js"]
            .iter()
            .any(|suffix| path.ends_with(suffix))
        && path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
        && path
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'/' | b'-' | b'_' | b'.'))
}
pub fn validate(files: &BTreeMap<String, String>) -> Result<()> {
    if files.len() > 128 || files.values().map(String::len).sum::<usize>() > 2_000_000 {
        return Err(Error::bad(
            "At most 128 component modules and 2 MB of component source",
        ));
    }
    for (path, source) in files {
        if !valid_path(path) {
            return Err(Error::bad(format!("Invalid component path: {path}")));
        }
        if source.len() > 64_000 {
            return Err(Error::bad(format!("Component exceeds 64 KB: {path}")));
        }
    }
    Ok(())
}
