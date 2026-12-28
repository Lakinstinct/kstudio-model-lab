//! Face detection with YuNet and a passport auto-crop from its five landmarks.
//!
//! The crop follows the passport photo rules the studio already uses: 35x45 mm
//! at 300 dpi (413x531 px), head height 75 percent of the frame, eye line 44
//! percent from the top. Those constants are logged with every run so a crop
//! that looks wrong can be traced to the rule, not guessed at.

use super::{Ctx, RunData};
use crate::engine::{self, tensor};
use crate::imgutil;
use crate::manifest::ModelEntry;
use serde_json::json;
use std::path::Path;
use std::time::Instant;

const SCORE_THRESHOLD: f32 = 0.6;
const NMS_IOU: f32 = 0.3;
const HEAD_HEIGHT_RATIO: f32 = 0.75;
const EYE_LINE_RATIO: f32 = 0.44;
const OUT_W: u32 = 413;
const OUT_H: u32 = 531;

#[derive(Clone, Debug)]
struct Face {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    score: f32,
    kps: Vec<(f32, f32)>,
}

pub fn run_yunet(entry: &ModelEntry, input: &Path, ctx: &Ctx) -> Result<RunData, String> {
    let model_path = ctx.models_dir.join(&entry.files[0].name);
    let t0 = Instant::now();
    ctx.progress(&entry.id, "load", 0, 1, "opening ONNX session");
    let mut session = ctx.engine.load(&model_path)?;
    let load_ms = t0.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "load", 1, 1, &format!("session ready in {load_ms} ms"));

    let t1 = Instant::now();
    let src = imgutil::load_rgb(input)?;
    let (ow, oh) = src.dimensions();
    // This YuNet export has a fixed 640x640 input, so the photo is stretched to
    // fit and the boxes are mapped back by the per-axis scale.
    let work = imgutil::resize_rgb(&src, 640, 640);
    let (w, h) = work.dimensions();
    let data = imgutil::to_nchw_bgr_raw(&work);
    let t = tensor([1, 3, h as i64, w as i64], data)?;
    ctx.progress(&entry.id, "preprocess", 1, 1, &format!("detect at {w}x{h}"));
    let name = ctx.engine.input_name(&session, 0);
    ctx.progress(&entry.id, "inference", 0, 1, "single pass");
    let outs = engine::run_named(&mut session, &name, t)?;

    let mut faces: Vec<Face> = Vec::new();
    for stride in [8u32, 16, 32] {
        let cols = w / stride;
        let rows = h / stride;
        let cls = get(&outs, &format!("cls_{stride}"))?;
        let obj = get(&outs, &format!("obj_{stride}"))?;
        let bbox = get(&outs, &format!("bbox_{stride}"))?;
        let kps = get(&outs, &format!("kps_{stride}"))?;
        let n = (rows * cols) as usize;
        for i in 0..n.min(cls.len()).min(obj.len()) {
            let score = (cls[i].max(0.0) * obj[i].max(0.0)).sqrt();
            if score < SCORE_THRESHOLD {
                continue;
            }
            let col = (i as u32 % cols) as f32;
            let row = (i as u32 / cols) as f32;
            let cx = (col + bbox[4 * i]) * stride as f32;
            let cy = (row + bbox[4 * i + 1]) * stride as f32;
            let bw = bbox[4 * i + 2].exp() * stride as f32;
            let bh = bbox[4 * i + 3].exp() * stride as f32;
            let mut pts = Vec::new();
            for k in 0..5 {
                let lx = (col + kps[10 * i + 2 * k]) * stride as f32;
                let ly = (row + kps[10 * i + 2 * k + 1]) * stride as f32;
                pts.push((lx, ly));
            }
            faces.push(Face { x: cx - bw / 2.0, y: cy - bh / 2.0, w: bw, h: bh, score, kps: pts });
        }
    }
    let run_ms = t1.elapsed().as_millis() as u64;
    ctx.progress(&entry.id, "inference", 1, 1, &format!("{run_ms} ms, {} raw faces", faces.len()));
    drop(outs);
    drop(session);

    faces = nms(faces, NMS_IOU);
    if faces.is_empty() {
        return Err("E-POST-215 no face above the detection threshold".to_string());
    }
    // Scale detections back to the original photo.
    let sx = ow as f32 / w as f32;
    let sy = oh as f32 / h as f32;
    for f in faces.iter_mut() {
        f.x *= sx;
        f.y *= sy;
        f.w *= sx;
        f.h *= sy;
        for p in f.kps.iter_mut() {
            p.0 *= sx;
            p.1 *= sy;
        }
    }
    faces.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));

    let t2 = Instant::now();
    let best = &faces[0];
    let (crop_x, crop_y, crop_w, crop_h) = passport_box(best, ow, oh);
    let crop = imgutil::crop_rgb(&src, crop_x.round() as i32, crop_y.round() as i32, crop_w.round() as u32, crop_h.round() as u32);
    let out_img = imgutil::resize_rgb(&crop, OUT_W, OUT_H);
    let out = ctx.out_path(&entry.id, "png");
    imgutil::save_rgb(&out_img, &out)?;
    ctx.progress(&entry.id, "postprocess", 1, 1, &format!("{} ms, crop written", t2.elapsed().as_millis()));

    let list: Vec<_> = faces
        .iter()
        .map(|f| json!({"x": f.x, "y": f.y, "w": f.w, "h": f.h, "score": f.score, "landmarks": f.kps}))
        .collect();
    Ok(RunData {
        load_ms,
        run_ms,
        output: Some(out),
        text: Some(format!("{} face(s), best score {:.3}", faces.len(), best.score)),
        info: json!({
            "faces": list,
            "crop": {"x": crop_x, "y": crop_y, "w": crop_w, "h": crop_h, "out": [OUT_W, OUT_H],
                     "head_height_ratio": HEAD_HEIGHT_RATIO, "eye_line_ratio": EYE_LINE_RATIO},
        }),
    })
}

fn get<'a>(outs: &'a ort::session::SessionOutputs<'_>, name: &str) -> Result<Vec<f32>, String> {
    let v = outs
        .get(name)
        .ok_or_else(|| format!("E-POST-216 YuNet output '{name}' missing"))?;
    let (_s, d) = v
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("E-POST-217 '{name}' not f32: {e}"))?;
    Ok(d.to_vec())
}

fn nms(mut faces: Vec<Face>, iou_thr: f32) -> Vec<Face> {
    faces.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    let mut keep: Vec<Face> = Vec::new();
    for f in faces {
        if keep.iter().all(|k| iou(&f, k) < iou_thr) {
            keep.push(f);
        }
    }
    keep
}

fn iou(a: &Face, b: &Face) -> f32 {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = (a.x + a.w).min(b.x + b.w);
    let y1 = (a.y + a.h).min(b.y + b.h);
    let inter = (x1 - x0).max(0.0) * (y1 - y0).max(0.0);
    let uni = a.w * a.h + b.w * b.h - inter;
    if uni <= 0.0 { 0.0 } else { inter / uni }
}

/// Passport frame from the eye line and the chin: head height is 75 percent of
/// the frame, the eye line sits 44 percent down from the top.
fn passport_box(f: &Face, ow: u32, oh: u32) -> (f32, f32, f32, f32) {
    let eye_y = (f.kps[0].1 + f.kps[1].1) / 2.0;
    let eye_x = (f.kps[0].0 + f.kps[1].0) / 2.0;
    let chin_y = f.y + f.h;
    let eye_to_chin = (chin_y - eye_y).max(1.0);
    // The eye line sits near 45 percent of head height from the crown.
    let head_h = eye_to_chin / 0.52;
    let frame_h = head_h / HEAD_HEIGHT_RATIO;
    let frame_w = frame_h * 35.0 / 45.0;
    let top = eye_y - frame_h * EYE_LINE_RATIO;
    let left = eye_x - frame_w / 2.0;
    let left = left.clamp(0.0, (ow as f32 - frame_w).max(0.0));
    let top = top.clamp(0.0, (oh as f32 - frame_h).max(0.0));
    (left, top, frame_w.min(ow as f32), frame_h.min(oh as f32))
}
