//! Headless bench: the same runners the window uses, driven from a terminal so
//! a model can be proved on a machine with no display, and so the numbers in
//! the report come from the real code path.

use kscore::download::Downloader;
use kscore::engine::Engine;
use kscore::jobs::{self, Ctx, MaskRect};
use kscore::log::{default_log_path, Logger};
use kscore::Manifest;
use serde_json::json;
use std::path::PathBuf;
use std::sync::Arc;

fn arg(name: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    let mut i = 0;
    while i < args.len() {
        if args[i] == name {
            return args.get(i + 1).cloned();
        }
        if let Some(rest) = args[i].strip_prefix(&format!("{name}=")) {
            return Some(rest.to_string());
        }
        i += 1;
    }
    None
}

fn flag(name: &str) -> bool {
    std::env::args().any(|a| a == name)
}

fn main() {
    let manifest = Manifest::embedded();
    let models_dir = PathBuf::from(arg("--models").unwrap_or_else(|| "./models".into()));
    let out_dir = PathBuf::from(arg("--out").unwrap_or_else(|| "./out".into()));
    std::fs::create_dir_all(&out_dir).ok();
    let log = Logger::new(Some(default_log_path(&out_dir)));
    let threads = arg("--threads").and_then(|v| v.parse().ok()).unwrap_or(4usize);
    let engine = match Engine::new(threads) {
        Ok(e) => e,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };

    if let Some(path) = arg("--probe-model") {
        match engine.load(std::path::Path::new(&path)) {
            Ok(s) => {
                for o in s.inputs() {
                    println!("IN  {} {:?}", o.name(), o.dtype());
                }
                for o in s.outputs() {
                    println!("OUT {} {:?}", o.name(), o.dtype());
                }
            }
            Err(e) => println!("LOAD FAILED {e}"),
        }
        return;
    }

    if flag("--probe") {
        for m in &manifest.models {
            if m.files.is_empty() {
                println!("{}\t(no model file: {})", m.id, m.kind);
                continue;
            }
            let p = models_dir.join(&m.files[0].name);
            match engine.load(&p) {
                Ok(s) => {
                    let ins: Vec<String> = s.inputs().iter().map(|o| format!("{}={:?}", o.name(), o.dtype())).collect();
                    let outs: Vec<String> = s.outputs().iter().map(|o| o.name().to_string()).collect();
                    println!("{}\tin: {}\tout: {}", m.id, ins.join(","), outs.join(","));
                }
                Err(e) => println!("{}\tLOAD FAILED {e}", m.id),
            }
        }
        return;
    }

    let photo = PathBuf::from(arg("--photo").expect("--photo is required"));
    let ids: Vec<String> = match arg("--models-list") {
        Some(list) => list.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
        None => match arg("--job") {
            Some(job) => manifest.models.iter().filter(|m| m.job.id() == job).map(|m| m.id.clone()).collect(),
            None => manifest.models.iter().map(|m| m.id.clone()).collect(),
        },
    };
    let mask = arg("--mask").map(|v| {
        let p: Vec<f32> = v.split(',').filter_map(|x| x.parse().ok()).collect();
        MaskRect { x: p[0], y: p[1], w: p[2], h: p[3] }
    });

    let printer = Arc::new(|p: jobs::Progress| {
        eprintln!(
            "  [{}] {} {}/{} {}",
            p.model,
            p.stage,
            p.done,
            p.total,
            p.note
        );
    });
    let no_download = flag("--no-download");

    let mut results = Vec::new();
    for id in &ids {
        let Some(entry) = manifest.get(id) else {
            eprintln!("unknown model {id}");
            continue;
        };
        if !entry.files.is_empty() && !no_download {
            let dl = Downloader { dir: models_dir.clone(), log: &log, on_progress: &|p| {
                eprintln!("  [{}] download {}/{}", p.file, p.done, p.total);
            }};
            if let Err(e) = dl.ensure(entry) {
                eprintln!("download failed for {id}: {e}");
                continue;
            }
        }
        let run_id = format!("bench-{}", id);
        let ctx = Ctx {
            engine: &engine,
            log: &log,
            models_dir: &models_dir,
            out_dir: &out_dir,
            mask,
            run_id,
            on_progress: &*printer,
        };
        eprintln!("== {} ({})", entry.id, entry.name);
        let outcome = jobs::run(entry, &photo, &ctx);
        println!("{}", serde_json::to_string(&outcome).unwrap());
        results.push(outcome);
    }

    let ok = results.iter().filter(|r| r.ok).count();
    eprintln!("\n{ok}/{} models ran", results.len());
    let summary = json!({
        "photo": photo.display().to_string(),
        "threads": threads,
        "results": results,
    });
    println!("SUMMARY {}", summary);
}
