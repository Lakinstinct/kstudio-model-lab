//! One runner per job. Every runner reports the same way: stage progress
//! events while it works, one structured log line per stage, and an outcome
//! that carries its own error code if it fails.

pub mod bg;
pub mod color;
pub mod face;
pub mod inpaint;
pub mod ocr;
pub mod upscale;
pub mod vector;

use crate::engine::Engine;
use crate::log::{Logger, OK};
use crate::manifest::ModelEntry;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::time::Instant;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Default)]
pub struct MaskRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Progress {
    pub run: String,
    pub model: String,
    pub stage: String,
    pub done: u64,
    pub total: u64,
    pub note: String,
}

pub struct Ctx<'a> {
    pub engine: &'a Engine,
    pub log: &'a Logger,
    pub models_dir: &'a Path,
    pub out_dir: &'a Path,
    pub mask: Option<MaskRect>,
    pub run_id: String,
    pub on_progress: &'a (dyn Fn(Progress) + Send + Sync),
}

impl Ctx<'_> {
    pub fn progress(&self, model: &str, stage: &str, done: u64, total: u64, note: &str) {
        (self.on_progress)(Progress {
            run: self.run_id.clone(),
            model: model.to_string(),
            stage: stage.to_string(),
            done,
            total,
            note: note.to_string(),
        });
        self.log.info(
            "run.progress",
            OK,
            json!({"run": self.run_id, "model": model, "stage": stage, "done": done, "total": total, "note": note}),
        );
    }

    pub fn out_path(&self, model: &str, ext: &str) -> PathBuf {
        self.out_dir.join(format!("{}-{}.{}", self.run_id, model, ext))
    }
}

#[derive(Clone, Debug)]
pub struct RunData {
    pub load_ms: u64,
    pub run_ms: u64,
    pub output: Option<PathBuf>,
    pub text: Option<String>,
    pub info: serde_json::Value,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Outcome {
    pub model: String,
    pub name: String,
    pub ok: bool,
    pub code: String,
    pub message: String,
    pub load_ms: u64,
    pub run_ms: u64,
    pub total_ms: u64,
    pub peak_mb: u64,
    pub cpu_ms: u64,
    pub output: Option<String>,
    pub text: Option<String>,
    pub info: serde_json::Value,
}

/// Run one model on one photo. Never panics out: a failure becomes an outcome
/// with its code and the measured reason.
pub fn run(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Outcome {
    let started = Instant::now();
    let before = crate::sys::sample();
    let result = if entry.kind.is_empty() {
        Err(format!(
            "E-MDL-111 no runner for this model: {}",
            if entry.needs_note.is_empty() { entry.notes.clone() } else { entry.needs_note.clone() }
        ))
    } else {
        match entry.kind.as_str() {
        "matte_u2net" => bg::run_u2net(entry, input, ctx),
        "matte_modnet" => bg::run_modnet(entry, input, ctx),
        "matte_birefnet" => bg::run_birefnet(entry, input, ctx),
        "matte_withoutbg" => bg::run_withoutbg(entry, input, ctx),
        "upscale_esrgan" => upscale::run_esrgan(entry, input, ctx),
        "face_yunet" => face::run_yunet(entry, input, ctx),
        "color_classic" => color::run_classic(entry, input, ctx),
        "inpaint_lama" => inpaint::run_lama(entry, input, ctx),
        "inpaint_migan" => inpaint::run_migan(entry, input, ctx),
        "vector_vtracer" => vector::run_vtracer(entry, input, ctx),
        "ocr_ppocr" => ocr::run_ppocr(entry, input, ctx),
        other => Err(format!("E-MDL-107 unknown runner '{other}'")),
        }
    };
    let total_ms = started.elapsed().as_millis() as u64;
    let after = crate::sys::sample();
    let peak_mb = after.peak_kb.max(before.peak_kb) / 1024;
    let cpu_ms = after.cpu_ms.saturating_sub(before.cpu_ms);

    match result {
        Ok(d) => {
            ctx.log.info(
                "model.run",
                OK,
                json!({
                    "run": ctx.run_id, "model": entry.id, "job": entry.job.id(),
                    "file": entry.files.first().map(|f| f.name.clone()).unwrap_or_default(),
                    "load_ms": d.load_ms, "run_ms": d.run_ms, "total_ms": total_ms,
                    "peak_mb": peak_mb, "cpu_ms": cpu_ms, "outcome": "ok",
                    "output": d.output.as_ref().map(|p| p.display().to_string()),
                }),
            );
            Outcome {
                model: entry.id.clone(),
                name: entry.name.clone(),
                ok: true,
                code: OK.to_string(),
                message: "ok".to_string(),
                load_ms: d.load_ms,
                run_ms: d.run_ms,
                total_ms,
                peak_mb,
                cpu_ms,
                output: d.output.map(|p| p.display().to_string()),
                text: d.text,
                info: d.info,
            }
        }
        Err(e) => {
            let (code, msg) = split_code(&e);
            ctx.log.error(
                "model.run",
                &code,
                json!({
                    "run": ctx.run_id, "model": entry.id, "job": entry.job.id(),
                    "total_ms": total_ms, "peak_mb": peak_mb, "outcome": "fail",
                    "detail": msg,
                }),
            );
            Outcome {
                model: entry.id.clone(),
                name: entry.name.clone(),
                ok: false,
                code,
                message: msg,
                load_ms: 0,
                run_ms: 0,
                total_ms,
                peak_mb,
                cpu_ms,
                output: None,
                text: None,
                info: json!({}),
            }
        }
    }
}

fn split_code(e: &str) -> (String, String) {
    match e.split_once(' ') {
        Some((code, rest)) if code.starts_with("E-") => (code.to_string(), rest.to_string()),
        _ => ("E-RUN-299".to_string(), e.to_string()),
    }
}
