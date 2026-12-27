fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "load_workspace", "save_workspace", "import_file", "export_file",
        ]),
    ))
    .expect("Sound Design Tauri manifest generation failed");
}
