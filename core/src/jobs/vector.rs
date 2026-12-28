//! Image to editable SVG with VTracer. No model file: the tracer is compiled
//! into the app, so this job runs with nothing downloaded and no network.

use super::{Ctx, RunData};
use crate::manifest::ModelEntry;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

pub fn run_vtracer(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let t1 = Instant::now();
    ctx.progress(&entry.id, "preprocess", 0, 1, "reading image");
    let out = ctx.out_path(&entry.id, "svg");
    let mut config = vtracer::Config::default();
    config.filter_speckle = 4;
    config.color_precision = 6;
    ctx.progress(&entry.id, "inference", 0, 1, "tracing colour layers");
    vtracer::convert_image_to_svg(input, &out, config)
        .map_err(|e| format!("E-POST-220 vtracer: {e}"))?;
    let run_ms = t1.elapsed().as_millis() as u64;
    let svg = std::fs::read_to_string(&out).map_err(|e| format!("E-IO-409 read svg: {e}"))?;
    let paths = svg.matches("<path").count();
    let bytes = svg.len();
    ctx.progress(&entry.id, "encode", 1, 1, &format!("{paths} paths"));
    Ok(RunData {
        load_ms: 0,
        run_ms,
        output: Some(out),
        text: Some(svg),
        info: json!({"paths": paths, "bytes": bytes, "filter_speckle": 4, "color_precision": 6}),
    })
}
