#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // --selftest runs one model headlessly, which is how CI proves the built
    // binary works. Anything else opens the window.
    if std::env::args().any(|a| a == "--selftest") {
        std::process::exit(kstudio_model_lab_lib::selftest());
    }
    kstudio_model_lab_lib::run()
}
