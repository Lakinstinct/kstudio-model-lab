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

fn arg(name: &str) -> Option<String> {    let args: Vec<String> = std::env::args().collect();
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

    if let Some(id) = arg("--diag-model") {
        diag(&engine, &manifest, &models_dir, &id, &arg("--photo").expect("--photo is required"));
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

/// Read a model's real outputs instead of assuming them: names, dtypes, and for
/// every f32 output the range and how much of it is positive. Then the mean alpha
/// the photo would get under each normalisation the runners use, so the right one
/// is chosen from numbers rather than guessed. This is how the ISNet row was fixed:
/// its output is logits, and min-max alone left the mask almost empty.
fn diag(engine: &Engine, manifest: &Manifest, models_dir: &PathBuf, id: &str, photo: &str) {
    const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
    const STD: [f32; 3] = [0.229, 0.224, 0.225];
    let Some(entry) = manifest.get(id) else {
        println!("DIAG {id}: unknown model");
        return;
    };
    if entry.files.is_empty() {
        println!("DIAG {id}: no model file");
        return;
    }
    let path = models_dir.join(&entry.files[0].name);
    println!("DIAG {id}: {}", path.display());
    let mut session = match engine.load(&path) {
        Ok(s) => s,
        Err(e) => {
            println!("DIAG {id}: LOAD FAILED {e}");
            return;
        }
    };
    for o in session.inputs() {
        println!("  IN  {} {:?}", o.name(), o.dtype());
    }
    let out_names: Vec<String> = session.outputs().iter().map(|o| o.name().to_string()).collect();
    for (i, n) in out_names.iter().enumerate() {
        println!("  OUT [{i}] {n} {:?}", session.outputs()[i].dtype());
    }
    let size = entry.input_size.unwrap_or(if id.contains("isnet") { 1024 } else { 320 });
    let src = match kscore::imgutil::load_rgb(std::path::Path::new(photo)) {
        Ok(s) => s,
        Err(e) => {
            println!("DIAG {id}: photo failed {e}");
            return;
        }
    };
    let (ow, oh) = src.dimensions();
    let small = kscore::imgutil::resize_rgb(&src, size, size);
    let data = kscore::imgutil::to_nchw(&small, MEAN, STD);
    let name = engine.input_name(&session, 0);
    let t = match kscore::engine::tensor([1, 3, size as i64, size as i64], data) {
        Ok(t) => t,
        Err(e) => {
            println!("DIAG {id}: tensor {e}");
            return;
        }
    };
    let outs = match kscore::engine::run_named(&mut session, &name, t) {
        Ok(o) => o,
        Err(e) => {
            println!("DIAG {id}: run failed {e}");
            return;
        }
    };
    let mut per_output: Vec<(String, Vec<f32>)> = Vec::new();
    for (i, oname) in out_names.iter().enumerate() {
        match kscore::engine::output_f32(&outs, i) {
            Ok(d) => {
                let n = d.len();
                let (mut lo, mut hi, mut sum, mut pos) = (f32::INFINITY, f32::NEG_INFINITY, 0f64, 0usize);
                for x in d.iter() {
                    lo = lo.min(*x);
                    hi = hi.max(*x);
                    sum += *x as f64;
                    if *x > 0.0 {
                        pos += 1;
                    }
                }
                println!(
                    "  OUTPUT[{i}] {oname} n={n} min={lo:.4} max={hi:.4} mean={:.4} >0: {:.1}%",
                    sum / n.max(1) as f64,
                    100.0 * pos as f64 / n.max(1) as f64
                );
                per_output.push((oname.clone(), d));
            }
            Err(e) => println!("  OUTPUT[{i}] {oname} not f32: {e}"),
        }
    }
    drop(outs);
    // The same photo through the two normalisations the family uses, because the mask
    // being empty is usually the input scaling rather than the output: ImageNet mean/std
    // for the u2net family, half-offset (0.5/1.0) for isnet-general-use.
    for (label, mean, std) in [
        ("imagenet mean/std", MEAN, STD),
        ("half offset 0.5/1.0", [0.5f32, 0.5, 0.5], [1.0f32, 1.0, 1.0]),
    ] {
        let d2 = kscore::imgutil::to_nchw(&small, mean, std);
        let Ok(t2) = kscore::engine::tensor([1, 3, size as i64, size as i64], d2) else {
            continue;
        };
        let Ok(o2) = kscore::engine::run_named(&mut session, &name, t2) else {
            println!("  {label}: run failed");
            continue;
        };
        match kscore::engine::output_f32(&o2, 0) {
            Ok(d) => {
                let n = d.len();
                let mean_v: f64 = d.iter().map(|x| *x as f64).sum::<f64>() / n.max(1) as f64;
                let over_half = d.iter().filter(|x| **x > 0.5).count() as f64;
                let mask = kscore::imgutil::mask_from_output(&d, size, size, false, false);
                let total: u64 = mask.pixels().map(|p| p[0] as u64).sum();
                println!(
                    "  {label}: output mean {mean_v:.4}, >0.5 {:.1}% of frame, mean alpha {:.1}",
                    100.0 * over_half / n.max(1) as f64,
                    total as f64 / (size as f64 * size as f64)
                );
            }
            Err(e) => println!("  {label}: {e}"),
        }
    }

    if let Some((oname, raw)) = per_output.first() {
        println!("  first output {oname}: {} values, photo {ow}x{oh}, working {size}x{size}", raw.len());
        for (label, sig, mm) in [
            ("sigmoid off, min-max on", false, true),
            ("sigmoid on, min-max off", true, false),
            ("sigmoid on, min-max on", true, true),
            ("sigmoid off, min-max off", false, false),
        ] {
            let mask = kscore::imgutil::mask_from_output(raw, size, size, sig, mm);
            let total: u64 = mask.pixels().map(|p| p[0] as u64).sum();
            let mean_alpha = total as f64 / (size as f64 * size as f64);
            let bright = mask.pixels().filter(|p| p[0] > 127).count() as f64;
            println!(
                "  {label}: mean alpha {mean_alpha:.1}, subject {:.1}% of frame",
                100.0 * bright / (size as f64 * size as f64)
            );
        }
    }
}
