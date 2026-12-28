//! Object and blemish cleanup. The mask comes from the rectangle drawn in the
//! UI; without one the run uses a centred box and says so in the log, so a
//! surprising result can always be traced back to the mask that was used.

use super::{Ctx, RunData};
use crate::engine::{self, tensor};
use crate::imgutil;
use crate::manifest::ModelEntry;
use image::{GrayImage, RgbImage};
use serde_json::json;
use std::path::Path;
use std::time::Instant;

pub fn run_lama(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_inpaint(entry, input, ctx, 0)
}

pub fn run_migan(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    run_inpaint(entry, input, ctx, 512)
}

fn run_inpaint(entry: &ModelEntry, input: &Path, ctx: &Ctx, fixed: u32) -> Result<RunData, String> {
    let model_path = ctx.models_dir.join(&entry.files[0].name);
    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 1, "opening ONNX session");
    let mut session = ctx.engine.load(&model_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 1, 1, &format!("session ready in {load_ms} ms"));

    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (ow, oh) = src.dimensions();
    let (w, h) = if fixed > 0 {
        (fixed, fixed)
    } else {
        let long = ow.max(oh).min(1024);
        let s = long as f32 / ow.max(oh) as f32;
        let w = (((ow as f32 * s) / 8.0).round() as u32 * 8).max(64);
        let h = (((oh as f32 * s) / 8.0).round() as u32 * 8).max(64);
        (w, h)
    };

    let rect = ctx.mask.unwrap_or(super::MaskRect { x: 0.35, y: 0.35, w: 0.3, h: 0.3 });
    let mask_small = build_mask(w, h, rect);
    let small = imgutil::resize_rgb(&src, w, h);
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{ow}x{oh} -> {w}x{h}, mask {:.0}%", rect.w * rect.h * 100.0));

    let img_t = tensor([1, 3, h as i64, w as i64], imgutil::to_nchw_unit(&small))?;
    let mut m: Vec<f32> = mask_small.pixels().map(|p| if p[0] > 127 { 1.0 } else { 0.0 }).collect();
    // LaMa wants 0/1, MI-GAN the same.
    if m.is_empty() {
        return Err("E-POST-218 empty mask".to_string());
    }
    m.shrink_to_fit();
    let mask_t = tensor([1, 1, h as i64, w as i64], m)?;
    ctx.progress(&entry.id, "inference", 0, 1, "single pass");
    let outs = engine::run_pair(&mut session, img_t, mask_t)?;
    let raw = engine::first_f32(&outs)?;
    let run_ms = t1.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "inference", 1, 1, &format!("{run_ms} ms"));
    drop(outs);
    drop(session);

    if raw.len() < (3 * w * h) as usize {
        return Err(format!("E-POST-219 inpainter returned {} values for {w}x{h}", raw.len()));
    }
    // Models disagree on scale: 0..1 or 0..255.
    let max = raw.iter().cloned().fold(0f32, f32::max);
    let scale = if max > 2.0 { 1.0 } else { 255.0 };
    let plane = (w * h) as usize;
    let mut patched: RgbImage = image::ImageBuffer::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let i = y as usize * w as usize + x as usize;
            let px = [
                (raw[i] * scale).clamp(0.0, 255.0) as u8,
                (raw[plane + i] * scale).clamp(0.0, 255.0) as u8,
                (raw[2 * plane + i] * scale).clamp(0.0, 255.0) as u8,
            ];
            patched.put_pixel(x, y, image::Rgb(px));
        }
    }
    let patched_full = imgutil::resize_rgb(&patched, ow, oh);
    let mask_full = imgutil::resize_gray(&mask_small, ow, oh);
    let mut out: RgbImage = image::ImageBuffer::new(ow, oh);
    for y in 0..oh {
        for x in 0..ow {
            let a = mask_full.get_pixel(x, y)[0] as f32 / 255.0;
            let s = src.get_pixel(x, y);
            let p = patched_full.get_pixel(x, y);
            let mix = |i: usize| (p[i] as f32 * a + s[i] as f32 * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x, y, image::Rgb([mix(0), mix(1), mix(2)]));
        }
    }
    let path = ctx.out_path(&entry.id, "png");
    imgutil::save_rgb(&out, &path)?;
    ctx.progress(&entry.id, "encode", 1, 1, "png written");
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(path),
        text: None,
        info: json!({"working_size": [w, h], "mask": {"x": rect.x, "y": rect.y, "w": rect.w, "h": rect.h}, "output_scale": scale}),
    })
}

fn build_mask(w: u32, h: u32, r: super::MaskRect) -> GrayImage {
    let mut m: GrayImage = image::ImageBuffer::new(w, h);
    let x0 = (r.x.clamp(0.0, 1.0) * w as f32) as u32;
    let y0 = (r.y.clamp(0.0, 1.0) * h as f32) as u32;
    let x1 = ((r.x + r.w).clamp(0.0, 1.0) * w as f32) as u32;
    let y1 = ((r.y + r.h).clamp(0.0, 1.0) * h as f32) as u32;
    for y in y0..y1.min(h) {
        for x in x0..x1.min(w) {
            m.put_pixel(x, y, image::Luma([255]));
        }
    }
    m
}
