//! Tauri shell. Thin on purpose: it owns paths, the log sink and the async
//! bridge, and every model run goes through kscore, the same code the bench
//! binary runs. Nothing here decides how a model behaves.

use base64::Engine as _;
use kscore::download::Downloader;
use kscore::engine::Engine;
use kscore::jobs::{self, Ctx, MaskRect};
use kscore::log::{default_log_path, Logger};
use kscore::Manifest;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State};

struct AppState {
    manifest: Manifest,
    models_dir: PathBuf,
    out_dir: PathBuf,
    log_path: PathBuf,
    log: Logger,
    engine: Engine,
    threads: usize,
    tail: Arc<Mutex<Vec<Value>>>,
}

#[derive(Serialize)]
struct Settings {
    models_dir: String,
    out_dir: String,
    log_path: String,
    threads: usize,
    cores: usize,
}

#[derive(Serialize)]
struct FileStatus {
    name: String,
    size: u64,
    present: bool,
    verified: bool,
}

#[derive(Serialize)]
struct ModelStatus {
    id: String,
    ready: bool,
    files: Vec<FileStatus>,
}

#[tauri::command]
fn manifest(state: State<'_, AppState>) -> Manifest {
    state.manifest.clone()
}

#[tauri::command]
fn settings(state: State<'_, AppState>) -> Settings {
    Settings {
        models_dir: state.models_dir.display().to_string(),
        out_dir: state.out_dir.display().to_string(),
        log_path: state.log_path.display().to_string(),
        threads: state.threads,
        cores: std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
    }
}

#[tauri::command]
async fn status(state: State<'_, AppState>) -> Result<Vec<ModelStatus>, String> {
    let manifest = state.manifest.clone();
    let dir = state.models_dir.clone();
    let mut out = Vec::new();
    for m in &manifest.models {
        let mut files = Vec::new();
        let mut ready = true;
        for f in &m.files {
            let p = dir.join(&f.name);
            let present = p.is_file();
            let verified = present && kscore::download::sha256_file(&p).map(|h| h == f.sha256).unwrap_or(false);
            if !verified {
                ready = false;
            }
            files.push(FileStatus { name: f.name.clone(), size: f.size, present, verified });
        }
        out.push(ModelStatus { id: m.id.clone(), ready, files });
    }
    Ok(out)
}

#[tauri::command]
fn log_tail(state: State<'_, AppState>, lines: usize) -> Vec<Value> {
    let t = state.tail.lock().map(|t| t.clone()).unwrap_or_default();
    let start = t.len().saturating_sub(lines);
    t[start..].to_vec()
}

#[tauri::command]
async fn pick_photo() -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("images", &["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("E-IO-420 dialog: {e}"))?;
    Ok(picked.map(|p| p.display().to_string()))
}

#[tauri::command]
async fn read_image(path: String) -> Result<String, String> {
    let bytes = tokio::fs::read(&path).await.map_err(|e| format!("E-IO-421 read {path}: {e}"))?;
    let ext = PathBuf::from(&path)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        _ => "image/jpeg",
    };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let dir = if p.is_dir() { p } else { p.parent().map(|d| d.to_path_buf()).unwrap_or_default() };
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("E-IO-422 explorer: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(dir).spawn().map_err(|e| format!("E-IO-423 open: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(dir).spawn().map_err(|e| format!("E-IO-424 xdg-open: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn ensure_models(app: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    let st = app.state::<AppState>();
    let manifest = st.manifest.clone();
    let dir = st.models_dir.clone();
    let log = st.log.clone();
    tokio::task::spawn_blocking(move || {
        for id in ids {
            let Some(entry) = manifest.get(&id) else {
                return Err(format!("E-MDL-109 unknown model {id}"));
            };
            if entry.files.is_empty() {
                continue;
            }
            let handle = app.clone();
            let dl = Downloader {
                dir: dir.clone(),
                log: &log,
                on_progress: &move |p: kscore::download::Progress| {
                    let _ = handle.emit(
                        "download://progress",
                        serde_json::json!({"file": p.file, "done": p.done, "total": p.total}),
                    );
                },
            };
            dl.ensure(entry)?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("E-RUN-230 download task: {e}"))?
}

#[tauri::command]
async fn run(
    app: tauri::AppHandle,
    models: Vec<String>,
    photo: String,
    mask: Option<MaskRect>,
) -> Result<Vec<jobs::Outcome>, String> {
    let st = app.state::<AppState>();
    let manifest = st.manifest.clone();
    let models_dir = st.models_dir.clone();
    let out_dir = st.out_dir.clone();
    let log = st.log.clone();
    let threads = st.threads;
    let handle = app.clone();

    tokio::task::spawn_blocking(move || {
        let engine = match Engine::new(threads) {
            Ok(e) => e,
            Err(e) => return Err(e),
        };
        let mut out = Vec::new();
        for id in models {
            let Some(entry) = manifest.get(&id) else {
                return Err(format!("E-MDL-109 unknown model {id}"));
            };
            let emit = handle.clone();
            let progress = move |p: jobs::Progress| {
                let _ = emit.emit("run://progress", &p);
            };
            let run_id = format!(
                "{}-{}",
                chrono_stamp(),
                entry.id
            );
            let ctx = Ctx {
                engine: &engine,
                log: &log,
                models_dir: &models_dir,
                out_dir: &out_dir,
                mask,
                run_id,
                on_progress: &progress,
            };
            out.push(jobs::run(entry, std::path::Path::new(&photo), &ctx));
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("E-RUN-231 run task: {e}"))?
}

fn chrono_stamp() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("{secs}")
}

pub fn run() {
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    tauri::Builder::default()
        .setup(|app| {
            let base = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join("kstudio-model-lab");
            let models_dir = base.join("models");
            let out_dir = base.join("out");
            let log_path = default_log_path(&base);
            std::fs::create_dir_all(&models_dir).ok();
            std::fs::create_dir_all(&out_dir).ok();

            let tail: Arc<Mutex<Vec<Value>>> = Arc::new(Mutex::new(Vec::new()));
            let handle = app.handle().clone();
            let sink_tail = tail.clone();
            let log = Logger::new(Some(log_path.clone())).with_sink(Arc::new(move |v: Value| {
                if let Ok(mut t) = sink_tail.lock() {
                    t.push(v.clone());
                    if t.len() > 2000 {
                        t.remove(0);
                    }
                }
                let _ = handle.emit("log://line", v);
            }));
            log.info(
                "app.start",
                kscore::log::OK,
                serde_json::json!({"version": env!("CARGO_PKG_VERSION"), "models_dir": models_dir.display().to_string()}),
            );
            let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
            let engine = Engine::new(threads).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            app.manage(AppState {
                manifest: Manifest::embedded(),
                models_dir,
                out_dir,
                log_path,
                log,
                engine,
                threads,
                tail,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            manifest, settings, status, log_tail, pick_photo, read_image, reveal, ensure_models, run
        ])
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
