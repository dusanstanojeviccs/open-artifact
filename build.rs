fn main() {
    // include_dir embeds the catalog. A new template must also trigger an incremental rebuild.
    println!("cargo:rerun-if-changed=src/templates");
    println!("cargo:rerun-if-changed=ui");
}
