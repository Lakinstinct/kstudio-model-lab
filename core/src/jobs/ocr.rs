//! Document OCR for invoices and receipts: PP-OCR detection (DB) then
//! recognition (CTC). Two ONNX files, both Apache-2.0, no Paddle install.

use super::{Ctx, RunData};
use crate::engine::{self, tensor};
use crate::imgutil;
use crate::manifest::ModelEntry;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

const DET_LIMIT: u32 = 960;
const DET_THRESHOLD: f32 = 0.3;
const BOX_THRESHOLD: f32 = 0.5;
const REC_H: u32 = 48;
const REC_MAX_W: u32 = 320;

pub fn run_ppocr(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    if entry.files.len() < 2 {
        return Err("E-MDL-108 OCR entry needs a detection and a recognition file".to_string());
    }
    let det_path = ctx.models_dir.join(&entry.files[0].name);
    let rec_path = ctx.models_dir.join(&entry.files[1].name);

    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 2, "detection session");
    let mut det = ctx.engine.load(&det_path)?;
    ctx.progress(&entry.id, "load", 1, 2, "recognition session");
    let mut rec = ctx.engine.load(&rec_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 2, 2, &format!("sessions ready in {load_ms} ms"));

    let dict = load_dict(ctx)?;
    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (ow, oh) = src.dimensions();
    let scale = (DET_LIMIT as f32 / ow.max(oh) as f32).min(1.0);
    let dw = (((ow as f32 * scale) / 32.0).round() as u32 * 32).max(32);
    let dh = (((oh as f32 * scale) / 32.0).round() as u32 * 32).max(32);
    let det_img = imgutil::resize_rgb(&src, dw, dh);
    let data = imgutil::to_nchw(&det_img, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("{ow}x{oh} -> {dw}x{dh}"));

    let name = ctx.engine.input_name(&det, 0);
    let t = tensor([1, 3, dh as i64, dw as i64], data)?;
    ctx.progress(&entry.id, "inference", 0, 1, "text detection");
    let outs = engine::run_named(&mut det, &name, t)?;
    let prob = engine::first_f32(&outs)?;
    drop(outs);
    drop(det);
    if prob.len() < (dw * dh) as usize {
        return Err(format!("E-POST-221 detector returned {} values for {dw}x{dh}", prob.len()));
    }
    let boxes = find_boxes(&prob, dw, dh);
    ctx.progress(&entry.id, "postprocess", 1, 1, &format!("{} text boxes", boxes.len()));
    if boxes.is_empty() {
        return Err("E-POST-222 no text found on this image".to_string());
    }

    // Sort reading order: top to bottom, then left to right.
    let mut boxes = boxes;
    boxes.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal).then(a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal)));

    let rec_name = ctx.engine.input_name(&rec, 0);
    let total = boxes.len() as u64;
    let mut lines: Vec<String> = Vec::new();
    let mut detail = Vec::new();
    for (i, (bx, by, bw, bh, score)) in boxes.iter().enumerate() {
        let pad = 3.0;
        let crop = imgutil::crop_rgb(
            &src,
            ((bx - pad) * ow as f32 / dw as f32).round() as i32,
            ((by - pad) * oh as f32 / dh as f32).round() as i32,
            ((bw + 2.0 * pad) * ow as f32 / dw as f32).round() as u32,
            ((bh + 2.0 * pad) * oh as f32 / dh as f32).round() as u32,
        );
        let cw = ((crop.width() as f32 * REC_H as f32 / crop.height().max(1) as f32).round() as u32).clamp(16, REC_MAX_W);
        let rec_img = imgutil::resize_rgb(&crop, cw, REC_H);
        let mut padded = image::ImageBuffer::new(REC_MAX_W, REC_H);
        for (x, y, p) in rec_img.enumerate_pixels() {
            if x < REC_MAX_W {
                padded.put_pixel(x, y, *p);
            }
        }
        let d = imgutil::to_nchw(&padded, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
        let t = tensor([1, 3, REC_H as i64, REC_MAX_W as i64], d)?;
        let outs = engine::run_named(&mut rec, &rec_name, t)?;
        let logits = engine::first_f32(&outs)?;
        drop(outs);
        let text = ctc_decode(&logits, &dict);
        detail.push(json!({"box": [bx, by, bw, bh], "det_score": score, "text": text}));
        lines.push(text);
        ctx.progress(&entry.id, "inference", (i + 1) as u64, total, &format!("line {}/{}", i + 1, total));
    }
    let run_ms = t1.elapsed().as_millis() as u64;
    drop(rec);

    let joined = lines.join("\n");
    let txt_path = ctx.out_path(&entry.id, "txt");
    std::fs::write(&txt_path, &joined).map_err(|e| format!("E-IO-410 write text: {e}"))?;
    ctx.progress(&entry.id, "encode", 1, 1, "text written");
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(txt_path),
        text: Some(joined),
        info: json!({"lines": detail, "count": lines.len(), "det_size": [dw, dh], "dict": dict.len()}),
    })
}

fn load_dict(ctx: &Ctx) -> Result<Vec<String>, String> {
    let p = ctx.models_dir.join("ppocr_keys_v1.txt");
    let txt = std::fs::read_to_string(&p).map_err(|e| format!("E-IO-411 dictionary {}: {e}", p.display()))?;
    Ok(txt.lines().map(|l| l.trim_end_matches('\r').to_string()).collect())
}

/// DB postprocess: threshold the probability map, take connected components,
/// and turn each one into a padded box. Boxes only; no polygon unclipping.
fn find_boxes(prob: &[f32], w: u32, h: u32) -> Vec<(f32, f32, f32, f32, f32)> {
    let (w, h) = (w as usize, h as usize);
    let mut seen = vec![false; w * h];
    let mut boxes = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    for start in 0..w * h {
        if seen[start] || prob[start] < DET_THRESHOLD {
            continue;
        }
        let mut minx = w;
        let mut maxx = 0;
        let mut miny = h;
        let mut maxy = 0;
        let mut count = 0usize;
        let mut sum = 0f32;
        stack.push(start);
        seen[start] = true;
        while let Some(i) = stack.pop() {
            let x = i % w;
            let y = i / w;
            minx = minx.min(x);
            maxx = maxx.max(x);
            miny = miny.min(y);
            maxy = maxy.max(y);
            count += 1;
            sum += prob[i];
            if x > 0 && !seen[i - 1] && prob[i - 1] >= DET_THRESHOLD {
                seen[i - 1] = true;
                stack.push(i - 1);
            }
            if x + 1 < w && !seen[i + 1] && prob[i + 1] >= DET_THRESHOLD {
                seen[i + 1] = true;
                stack.push(i + 1);
            }
            if y > 0 && !seen[i - w] && prob[i - w] >= DET_THRESHOLD {
                seen[i - w] = true;
                stack.push(i - w);
            }
            if y + 1 < h && !seen[i + w] && prob[i + w] >= DET_THRESHOLD {
                seen[i + w] = true;
                stack.push(i + w);
            }
        }
        if count < 12 {
            continue;
        }
        let score = sum / count as f32;
        if score < BOX_THRESHOLD {
            continue;
        }
        let bw = (maxx - minx) as f32;
        let bh = (maxy - miny) as f32;
        if bw < 4.0 || bh < 4.0 {
            continue;
        }
        let pad = (bw.min(bh) * 0.15).max(1.0);
        boxes.push((minx as f32 - pad, miny as f32 - pad, bw + 2.0 * pad, bh + 2.0 * pad, score));
    }
    boxes
}

/// CTC greedy decode: argmax per step, collapse repeats, drop blanks.
fn ctc_decode(logits: &[f32], dict: &[String]) -> String {
    // Shape is [1, T, C].
    let classes = dict.len() + 2;
    if logits.is_empty() || logits.len() % classes != 0 {
        return String::new();
    }
    let steps = logits.len() / classes;
    let mut out = String::new();
    let mut prev = usize::MAX;
    for t in 0..steps {
        let row = &logits[t * classes..(t + 1) * classes];
        let mut best = 0usize;
        let mut bestv = f32::NEG_INFINITY;
        for (i, v) in row.iter().enumerate() {
            if *v > bestv {
                bestv = *v;
                best = i;
            }
        }
        if best != 0 && best != prev {
            if best <= dict.len() {
                out.push_str(&dict[best - 1]);
            } else {
                out.push(' ');
            }
        }
        prev = best;
    }
    out
}
