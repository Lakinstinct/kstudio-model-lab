// Face detection (YuNet ONNX, MediaPipe landmarks) and passport-spec auto-crop.
import { getSession, canvasOf, log } from './core.js';

const PRESETS = {
  in: { label: 'India 35x45 mm', w: 413, h: 531, headMin: 0.7, headMax: 0.8 },
  us: { label: 'US 2x2 in', w: 600, h: 600, headMin: 0.5, headMax: 0.69 },
  schengen: { label: 'Schengen 35x45 mm', w: 413, h: 531, headMin: 0.7, headMax: 0.8 },
  uk: { label: 'UK 35x45 mm', w: 413, h: 531, headMin: 0.65, headMax: 0.75 },
};

function iou(a, b) {
  const x1 = Math.max(a.x, b.x),
    y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w),
    y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

export async function runYunet(model, bitmap, onProgress) {
  const { session, ort } = await getSession(model, onProgress);
  const S = 640; // this export is fixed at 640x640
  const k = Math.min(S / bitmap.width, S / bitmap.height);
  const dw = bitmap.width * k,
    dh = bitmap.height * k;
  const ox = (S - dw) / 2,
    oy = (S - dh) / 2;
  const c = canvasOf(S, S);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  ctx.drawImage(bitmap, ox, oy, dw, dh);
  const d = ctx.getImageData(0, 0, S, S).data;
  const n = S * S;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = d[i * 4];
    data[n + i] = d[i * 4 + 1];
    data[2 * n + i] = d[i * 4 + 2];
  }
  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, S, S]),
  });
  const byStride = {};
  for (const nm of session.outputNames) {
    const m = nm.match(/^(cls|obj|bbox|kps)_(\d+)$/);
    if (!m) continue;
    (byStride[m[2]] ||= {})[m[1]] = out[nm].data;
  }
  const dets = [];
  for (const [strideStr, parts] of Object.entries(byStride)) {
    const st = Number(strideStr);
    const cols = Math.ceil(S / st),
      rows = Math.ceil(S / st);
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const idx = r * cols + col;
        const cls = parts.cls ? parts.cls[idx] : 1;
        const obj = parts.obj ? parts.obj[idx] : 1;
        const score = Math.sqrt(Math.max(0, cls) * Math.max(0, obj));
        if (score < 0.6) continue;
        const b = parts.bbox.slice(idx * 4, idx * 4 + 4);
        const cx = (col + b[0]) * st,
          cy = (r + b[1]) * st;
        const bw = Math.exp(b[2]) * st,
          bh = Math.exp(b[3]) * st;
        const kps = parts.kps ? parts.kps.slice(idx * 10, idx * 10 + 10) : [];
        const pts = [];
        for (let q = 0; q < 5; q++)
          pts.push({ x: (col + kps[q * 2]) * st, y: (r + kps[q * 2 + 1]) * st });
        dets.push({ score, x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh, kps: pts });
      }
    }
  }
  dets.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const det of dets) {
    if (keep.every((q) => iou(q, det) < 0.3)) keep.push(det);
  }
  const back = (x, y) => ({ x: (x - ox) / k, y: (y - oy) / k });
  const scaled = keep.slice(0, 10).map((q) => {
    const p0 = back(q.x, q.y);
    return {
      ...q,
      x: p0.x,
      y: p0.y,
      w: q.w / k,
      h: q.h / k,
      kps: q.kps.map((pt) => back(pt.x, pt.y)),
    };
  });
  return { dets: scaled, meta: { input: `${S}x${S}`, found: scaled.length } };
}

let mpFace = null;
export async function runMediaPipeFace(model, bitmap) {
  const vision =
    await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
  if (!mpFace) {
    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    );
    mpFace = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model.url, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 4,
      outputFaceBlendshapes: false,
    });
    log('info', 'mediapipe face landmarker ready');
  }
  const res = mpFace.detect(bitmap);
  const faces = (res.faceLandmarks || []).map((lm) => {
    const xs = lm.map((p) => p.x * bitmap.width),
      ys = lm.map((p) => p.y * bitmap.height);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    const w = Math.max(...xs) - x,
      h = Math.max(...ys) - y;
    return { x, y, w, h, score: 1, landmarks: lm, count: lm.length };
  });
  return { dets: faces, meta: { found: faces.length, landmarks: faces[0]?.count || 0 } };
}

export function presetList() {
  return PRESETS;
}

// Crop to passport spec using the face box: head height target, eyes on the 45% line.
export function passportCrop(bitmap, det, presetKey, opts = {}) {
  const p = PRESETS[presetKey] || PRESETS.in;
  const headH = det.h;
  const targetHead = ((p.headMin + p.headMax) / 2) * p.h;
  const scale = targetHead / headH;
  const outW = p.w,
    outH = p.h;
  const eyeY = det.kps && det.kps.length ? (det.kps[0].y + det.kps[1].y) / 2 : det.y + det.h * 0.42;
  const faceCx = det.x + det.w / 2;
  // map source -> output: output = (src - offset) * scale
  const eyeLineOut = outH * 0.45;
  const offY = eyeY - eyeLineOut / scale;
  const offX = faceCx - outW / 2 / scale;
  const c = canvasOf(outW, outH);
  const ctx = c.getContext('2d');
  ctx.fillStyle = opts.bg || '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, offX, offY, outW / scale, outH / scale, 0, 0, outW, outH);
  return {
    canvas: c,
    meta: {
      preset: p.label,
      headPct: Math.round((targetHead / outH) * 100),
      scale: +scale.toFixed(3),
      eyeLinePct: 45,
    },
  };
}
