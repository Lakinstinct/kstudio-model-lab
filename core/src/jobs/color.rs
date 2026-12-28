//! Colour correction with no model: grey-world white balance followed by a
//! 1st/99th percentile stretch. Deterministic, instant, and it is the baseline
//! the learned models have to beat on his own photos.

use super::{Ctx, RunData};
use crate::imgutil;
use crate::manifest::ModelEntry;
use image::RgbImage;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

pub fn run_classic(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (w, h) = src.dimensions();
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{w}x{h}"));

    let mut sum = [0f64; 3];
    for p in src.pixels() {
        for c in 0..3 {
            sum[c] += p[c] as f64;
        }
    }
    let n = (w as f64 * h as f64).max(1.0);
    let mean = [sum[0] / n, sum[1] / n, sum[2] / n];
    let grey = (mean[0] + mean[1] + mean[2]) / 3.0;
    let gain = [
        (grey / mean[0].max(1.0)).clamp(0.6, 1.7),
        (grey / mean[1].max(1.0)).clamp(0.6, 1.7),
        (grey / mean[2].max(1.0)).clamp(0.6, 1.7),
    ];
    ctx.progress(&entry.id, "inference", 0, 1, "white balance gains applied");

    let mut out: RgbImage = image::ImageBuffer::new(w, h);
    let mut hist = [0u32; 256];
    for (x, y, p) in src.enumerate_pixels() {
        let mut q = [0u8; 3];
        for c in 0..3 {
            q[c] = ((p[c] as f32 * gain[c] as f32).round()).clamp(0.0, 255.0) as u8;
        }
        let lum = ((q[0] as u32 * 299 + q[1] as u32 * 587 + q[2] as u32 * 114) / 1000) as usize;
        hist[lum.min(255)] += 1;
        out.put_pixel(x, y, image::Rgb(q));
    }
    // Percentile stretch on luminance.
    let total = (w * h) as u32;
    let mut acc = 0u32;
    let (mut lo, mut hi) = (0usize, 255usize);
    for (i, v) in hist.iter().enumerate() {
        acc += v;
        if acc as f32 >= total as f32 * 0.01 {
            lo = i;
            break;
        }
    }
    acc = 0;
    for (i, v) in hist.iter().enumerate().rev() {
        acc += v;
        if acc as f32 >= total as f32 * 0.01 {
            hi = i;
            break;
        }
    }
    let span = (hi.saturating_sub(lo)).max(1) as f32;
    ctx.progress(&entry.id, "inference", 1, 1, &format!("stretch {lo}..{hi}"));
    for p in out.pixels_mut() {
        for c in 0..3 {
            let v = ((p[c] as f32 - lo as f32) / span * 255.0).clamp(0.0, 255.0) as u8;
            p[c] = v;
        }
    }
    let run_ms = t1.elapsed().as_millis() as u64;
    let path = ctx.out_path(&entry.id, "png");
    imgutil::save_rgb(&out, &path)?;
    ctx.progress(&entry.id, "encode", 1, 1, "png written");
    Ok(RunData {
        load_ms: 0,
        run_ms,
        output: Some(path),
        text: None,
        info: json!({"gain": gain, "stretch": [lo, hi], "note": "grey-world + percentile stretch, no model"}),
    })
}
