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
///
/// isnet-general-use wants the half-offset input (x/255 - 0.5) and its output is
/// already a probability, while the u2net family wants ImageNet mean/std and a
/// min-max stretch. Measured on the runner with `--diag-model isnet`: ImageNet
/// input gave output mean 0.047 and 1.8% of the frame over 0.5 (mean alpha 11.9,
/// an almost empty cutout), half offset gave 0.203 and 13.8% (mean alpha 51.8).
pub fn run_u2net(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let size: u32 = entry.input_size.unwrap_or(match entry.id.as_str() {
        "isnet" => 1024,
        _ => 320,
    });
    let half_offset = entry.id.contains("isnet");
    run_simple_matte(entry, input, ctx, size, false, !half_offset, half_offset)
}

/// MODNet: 512 shortest edge, 0.5/0.5 normalisation, matte already in 0..1.
pub fn run_modnet(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_simple_matte(entry, input, ctx, entry.input_size.unwrap_or(512), false, false, false)
}

/// BiRefNet: 1024 square, ImageNet normalisation, logits out.
pub fn run_birefnet(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_simple_matte(entry, input, ctx, entry.input_size.unwrap_or(1024), true, false, false)
}

/// withoutBG open weights, the routed pipeline's matting branch:
/// backbone (448) -> route logits + f0..f3, then the coarse stage
/// (rgb_depth 518 + rgb_matting 448 + the four features) -> coarse_alpha.
/// The router's own category is logged; the BiRefNet branch is not taken here
/// because this row is the matting network, which is the hair case.
pub fn run_withoutbg(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    if entry.files.len() < 2 {
        return Err("E-MDL-112 withoutBG needs both the backbone and the coarse stage".to_string());
    }
    let backbone_path = ctx.models_dir.join(&entry.files[0].name);
    let coarse_path = ctx.models_dir.join(&entry.files[1].name);

    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 2, "backbone session");
    let mut backbone = ctx.engine.load(&backbone_path)?;
    ctx.progress(&entry.id, "load", 1, 2, "coarse session");
    let mut coarse = ctx.engine.load(&coarse_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 2, 2, &format!("sessions ready in {load_ms} ms"));

    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (ow, oh) = src.dimensions();
    let matte_in = imgutil::resize_rgb(&src, 448, 448);
    let depth_in = imgutil::resize_rgb(&src, 518, 518);
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{ow}x{oh} -> 448 + 518"));
    let m = tensor([1, 3, 448, 448], imgutil::to_nchw_unit(&matte_in))?;
    ctx.progress(&entry.id, "inference", 0, 2, "backbone");
    let bname = ctx.engine.input_name(&backbone, 0);
    let bouts = engine::run_named(&mut backbone, &bname, m)?;
    let (_, logits) = engine::output_named(&bouts, "route_logits")?;
    let (s0, d0) = engine::output_named(&bouts, "f0")?;
    let (s1, d1) = engine::output_named(&bouts, "f1")?;
    let (s2, d2) = engine::output_named(&bouts, "f2")?;
    let (s3, d3) = engine::output_named(&bouts, "f3")?;
    drop(bouts);
    drop(backbone);
    let route = route_category(&logits);
    ctx.progress(&entry.id, "inference", 1, 2, &format!("route: {route}"));

    let four = |sh: Vec<i64>, data: Vec<f32>| -> Result<ort::value::Tensor<f32>, String> {
        ort::value::Tensor::from_array((sh, data)).map_err(|e| format!("E-RUN-216 feature tensor: {e}"))
    };
    let t_depth = tensor([1, 3, 518, 518], imgutil::to_nchw_unit(&depth_in))?;
    let t_matte = tensor([1, 3, 448, 448], imgutil::to_nchw_unit(&matte_in))?;
    let outs = engine::run_withoutbg(&mut coarse, t_depth, t_matte, four(s0, d0)?, four(s1, d1)?, four(s2, d2)?, four(s3, d3)?)?;
    let raw = engine::first_f32(&outs)?;
    let run_ms = t1.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "inference", 2, 2, &format!("{run_ms} ms"));
    drop(outs);
    drop(coarse);

    if raw.len() < 448 * 448 {
        return Err(format!("E-POST-223 alpha output too small: {} values", raw.len()));
    }
    let mask_small = imgutil::mask_from_output(&raw, 448, 448, false, true);
    let mask = imgutil::resize_gray(&mask_small, ow, oh);
    let rgba = imgutil::cutout(&src, &mask);
    let out = ctx.out_path(&entry.id, "png");
    imgutil::save_rgba(&rgba, &out)?;
    ctx.progress(&entry.id, "encode", 1, 1, "png written");
    let total: u64 = mask.pixels().map(|p| p[0] as u64).sum();
    let mean_alpha = total as f32 / (ow as f32 * oh as f32);
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(out),
        text: Some(format!("route: {route}")),
        info: json!({"input_size": [ow, oh], "working_size": [448, 448], "depth_size": [518, 518],
                     "route": route, "route_logits": logits, "mean_alpha": mean_alpha}),
    })
}

fn route_category(logits: &[f32]) -> String {
    const CATS: [&str; 6] = ["fine_strand", "soft_detail", "transparency", "hard_opaque", "flat_scene", "vehicle"];
    let mut best = 0usize;
    for (i, v) in logits.iter().enumerate().take(6) {
        if *v > logits[best] {
            best = i;
        }
    }
    CATS.get(best).copied().unwrap_or("unknown").to_string()
}

fn run_simple_matte(
    entry: &ModelEntry,
    input: &Path,
    ctx: &Ctx,
    size: u32,
    sigmoid: bool,
    minmax: bool,
    half_offset: bool,
) -> Result<RunData, String> {
    let model_path = ctx.models_dir.join(&entry.files[0].name);
    // Preflight: a 1024 working size needs roughly 1.8 GB of activations on top
    // of the weights. On a smaller machine the same graph runs at 512 for about
    // a quarter of the memory, so fall back to that and say so, rather than
    // being killed by the OS or refusing outright.
    let mut size = size;
    let mut reduced_from: Option<u32> = None;
    let allow_heavy = std::env::var("KSLAB_NO_REDUCE").is_ok();
    if size >= 1024 && !allow_heavy {
        let need_mb = 1800u64;
        let free_mb = crate::sys::available_mb();
        if free_mb > 0 && free_mb < need_mb {
            reduced_from = Some(size);
            size = 512;
            ctx.log.warn(
                "model.preflight",
                "MDL-121",
                json!({"model": entry.id, "requested": reduced_from, "using": size,
                       "needed_mb": need_mb, "free_mb": free_mb,
                       "detail": "reduced working size to fit available memory"}),
            );
            ctx.progress(&entry.id, "preprocess", 0, 1, &format!("reduced to {size}x{size} to fit memory"));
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
    // Half offset for the isnet export: it was trained on x/255 - 0.5, and the
    // ImageNet scaling leaves its mask nearly empty (measured, see run_u2net).
    let (mean, std) = if half_offset {
        ([0.5f32, 0.5, 0.5], [1.0f32, 1.0, 1.0])
    } else {
        (IMAGENET_MEAN, IMAGENET_STD)
    };
    let data = imgutil::to_nchw(&small, mean, std);
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{}x{} -> {size}x{size}", ow, oh));

    let name = ctx.engine.input_name(&session, 0);
    let t = tensor([1, 3, size as i64, size as i64], data)?;
    ctx.progress(&entry.id, "inference", 0, 1, "single pass");
    let outs = match engine::run_named(&mut session, &name, t) {
        Ok(o) => o,
        Err(e) if e.contains("invalid dimensions") && reduced_from.is_some() => {
            let free_mb = crate::sys::available_mb();
            return Err(format!(
                "E-MDL-122 this export is fixed at {}x{} and needs about 2000 MB; only {free_mb} MB free",
                reduced_from.unwrap_or(size), reduced_from.unwrap_or(size)
            ));
        }
        Err(e) => return Err(e),
    };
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
        info: json!({"input_size": [ow, oh], "working_size": [size, size],
                     "reduced_from": reduced_from, "mean_alpha": mean_alpha,
                     "normalisation": if half_offset { "half-offset" } else { "imagenet" },
                     "output_stretch": if minmax { "min-max" } else { "as-is" }}),
    })
}
