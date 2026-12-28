//! Real-ESRGAN x4, tiled so a 12 MP photo does not need 12 MP of activations.
//! Tiles are reported as they finish, which is the live movement he asked for.

use super::{Ctx, RunData};
use crate::engine::{self, tensor};
use crate::imgutil;
use crate::manifest::ModelEntry;
use image::RgbImage;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

const TILE: u32 = 128;
const OVERLAP: u32 = 16;
const SCALE: u32 = 4;

pub fn run_esrgan(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let model_path = ctx.models_dir.join(&entry.files[0].name);
    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 1, "opening ONNX session");
    let mut session = ctx.engine.load(&model_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 1, 1, &format!("session ready in {load_ms} ms"));

    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (w, h) = src.dimensions();
    // Cap the source at 1600 on the long edge: 4x of anything bigger is a
    // print job, not a test.
    let src = if w.max(h) > 1600 {
        let s = 1600.0 / w.max(h) as f32;
        imgutil::resize_rgb(&src, (w as f32 * s) as u32, (h as f32 * s) as u32)
    } else {
        src.clone()
    };
    let (w, h) = src.dimensions();

    let step = TILE - 2 * OVERLAP;
    let tiles_x = (w + step - 1) / step;
    let tiles_y = (h + step - 1) / step;
    let total_tiles = (tiles_x * tiles_y) as u64;
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{w}x{h} -> {} tiles", total_tiles));

    let mut out: RgbImage = image::ImageBuffer::new(w * SCALE, h * SCALE);
    let name = ctx.engine.input_name(&session, 0);
    let mut done = 0u64;
    for ty in 0..tiles_y {
        for tx in 0..tiles_x {
            // Tile with a border, then keep only its centre so seams do not show.
            let cx = tx * step;
            let cy = ty * step;
            let x0 = cx.saturating_sub(OVERLAP);
            let y0 = cy.saturating_sub(OVERLAP);
            let x1 = (cx + step + OVERLAP).min(w);
            let y1 = (cy + step + OVERLAP).min(h);
            let tile = imgutil::crop_rgb(&src, x0 as i32, y0 as i32, x1 - x0, y1 - y0);
            let (tw, th) = tile.dimensions();
            let data = imgutil::to_nchw_unit(&tile);
            let t = tensor([1, 3, th as i64, tw as i64], data)?;
            let outs = engine::run_named(&mut session, &name, t)?;
            let raw = engine::first_f32(&outs)?;
            drop(outs);
            let (ow, oh) = (tw * SCALE, th * SCALE);
            if raw.len() < (3 * ow * oh) as usize {
                return Err(format!("E-POST-214 upscaler returned {} values for {ow}x{oh}", raw.len()));
            }
            let plane = (ow * oh) as usize;
            // Where this tile's centre lands in the output.
            let keep_x0 = cx.saturating_sub(x0) * SCALE;
            let keep_y0 = cy.saturating_sub(y0) * SCALE;
            let keep_w = step.min(w - cx) * SCALE;
            let keep_h = step.min(h - cy) * SCALE;
            for y in 0..keep_h {
                for x in 0..keep_w {
                    let sx = keep_x0 + x;
                    let sy = keep_y0 + y;
                    let si = sy as usize * ow as usize + sx as usize;
                    let val = |c: usize| (raw[c * plane + si].clamp(0.0, 1.0) * 255.0).round() as u8;
                    out.put_pixel(cx * SCALE + x, cy * SCALE + y, image::Rgb([val(0), val(1), val(2)]));
                }
            }
            done += 1;
            ctx.progress(&entry.id, "inference", done, total_tiles, &format!("tile {done}/{total_tiles}"));
        }
    }
    let run_ms = t1.elapsed().as_millis() as u64;
    drop(session);

    let out_path = ctx.out_path(&entry.id, "png");
    imgutil::save_rgb(&out, &out_path)?;
    ctx.progress(&entry.id, "encode", 1, 1, "png written");
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(out_path),
        text: None,
        info: json!({"input": [w, h], "output": [w * SCALE, h * SCALE], "tiles": total_tiles, "tile": TILE, "overlap": OVERLAP}),
    })
}
