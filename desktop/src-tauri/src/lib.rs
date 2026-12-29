#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Tauri's own updater: it verifies the signature of every update against the public
        // key in tauri.conf.json before anything is installed.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("error while running kstudio labs");
}
