//! Background removal and matting.
//!
//! Three families, one shape: resize to the model's working size, run, turn
//! the output into a soft mask, resize the mask back to the photo, composite.
//! The working size is the only thing that differs, so a failure to fit in
//! memory is reported with the size that was attempted.

use super::{Ctx, RunData};
use crate::engine::{self, tensor};
use crate::imgutil;
use crate::manifest::ModelEntry;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

const IMAGENET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const IMAGENET_STD: [f32; 3] = [0.229, 0.224, 0.225];

/// u2net, u2netp, isnet-general-use, silueta: one image in, one 1x1xHxW mask out.
pub fn run_u2net(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let size: u32 = entry.input_size.unwrap_or(match entry.id.as_str() {
        "isnet" => 1024,
        _ => 320,
    });
    run_simple_matte(entry, input, ctx, size, false, true)
}

/// MODNet: 512 shortest edge, 0.5/0.5 normalisation, matte already in 0..1.
pub fn run_modnet(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_simple_matte(entry, input, ctx, entry.input_size.unwrap_or(512), false, false)
}

/// BiRefNet: 1024 square, ImageNet normalisation, logits out.
pub fn run_birefnet(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_simple_matte(entry, input, ctx, entry.input_size.unwrap_or(1024), true, false)
}

fn run_simple_matte(
    entry: &ModelEntry,
    input: &Path,
    ctx: &Ctx,
    size: u32,
    sigmoid: bool,
    minmax: bool,
) -> Result<RunData, String> {
    let model_path = ctx.models_dir.join(&entry.files[0].name);
    // Preflight: a 1024 working size needs roughly 1.6 GB of activations on
    // top of the weights. Refusing with a code beats being killed by the OS.
    if size >= 1024 {
        let need_mb = 1800u64;
        let free_mb = crate::sys::available_mb();
        if free_mb > 0 && free_mb < need_mb {
            return Err(format!(
                "E-MDL-120 needs about {need_mb} MB free for a {size}x{size} pass, only {free_mb} MB available"
            ));
        }
    }
    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 1, "opening ONNX session");
    let mut session = ctx.engine.load(&model_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 1, 1, &format!("session ready in {load_ms} ms"));

    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (ow, oh) = src.dimensions();
    let small = imgutil::resize_rgb(&src, size, size);
    let data = imgutil::to_nchw(&small, IMAGENET_MEAN, IMAGENET_STD);
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{}x{} -> {size}x{size}", ow, oh));

    let name = ctx.engine.input_name(&session, 0);
    let t = tensor([1, 3, size as i64, size as i64], data)?;
    ctx.progress(&entry.id, "inference", 0, 1, "single pass");
    let outs = engine::run_named(&mut session, &name, t)?;
    let raw = engine::first_f32(&outs)?;
    let run_ms = t1.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "inference", 1, 1, &format!("{run_ms} ms"));
    drop(outs);
    drop(session);

    let t2 = Instant::now();
    if raw.len() < (size * size) as usize {
        return Err(format!("E-POST-213 mask output too small: {} values", raw.len()));
    }
    let mask_small = imgutil::mask_from_output(&raw, size, size, sigmoid, minmax);
    let mask = imgutil::resize_gray(&mask_small, ow, oh);
    let rgba = imgutil::cutout(&src, &mask);
    let out = ctx.out_path(&entry.id, "png");
    imgutil::save_rgba(&rgba, &out)?;
    ctx.progress(&entry.id, "encode", 1, 1, &format!("{} ms", t2.elapsed().as_millis()));

    // Mean alpha is a quick honesty check: a mask that is all 0 or all 255
    // means the model ran but did not find a subject.
    let total: u64 = mask.pixels().map(|p| p[0] as u64).sum();
    let mean_alpha = total as f32 / (ow as f32 * oh as f32);
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(out),
        text: None,
        info: json!({"input_size": [ow, oh], "working_size": [size, size], "mean_alpha": mean_alpha}),
    })
}
