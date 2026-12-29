// OCR: tesseract.js (LSTM) and PP-OCRv4 det+rec through ONNX Runtime.
import { getSession, canvasOf, log } from './core.js';

let tessPromise = null;
async function loadTesseract() {
  if (globalThis.Tesseract) return globalThis.Tesseract;
  if (tessPromise) return tessPromise;
  tessPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload = () =>
      globalThis.Tesseract
        ? resolve(globalThis.Tesseract)
        : reject(new Error('tesseract.js did not attach'));
    s.onerror = () => reject(new Error('could not load tesseract.js'));
    document.head.appendChild(s);
  });
  return tessPromise;
}

export async function runTesseract(model, bitmap, onProgress) {
  const T = await loadTesseract();
  const langPath =
    model.traineddata === 'best'
      ? 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_best'
      : 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0';
  onProgress?.({ phase: 'load', loaded: 0, total: 0 });
  const worker = await T.createWorker(model.lang || 'eng', 1, {
    langPath,
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.({ phase: 'run', progress: m.progress });
    },
  });
  const src = canvasOf(bitmap.width, bitmap.height);
  src.getContext('2d').drawImage(bitmap, 0, 0);
  const { data } = await worker.recognize(src);
  await worker.terminate();
  const c = canvasOf(bitmap.width, bitmap.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#111';
  ctx.font = '16px ui-monospace, monospace';
  const lines = (data.text || '').split('\n').filter((l) => l.trim());
  lines.slice(0, 40).forEach((l, i) => ctx.fillText(l.slice(0, 90), 12, 28 + i * 20));
  return {
    display: c,
    text: data.text,
    meta: {
      lines: lines.length,
      words: (data.words || []).length,
      confidence: Math.round(data.confidence || 0),
    },
  };
}

const DICT_URL =
  'https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/main/ppocr/utils/ppocr_keys_v1.txt';
let dictPromise = null;
function loadDict() {
  if (dictPromise) return dictPromise;
  dictPromise = fetch(DICT_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`dict HTTP ${r.status}`);
      return r.text();
    })
    .then((t) => t.split('\n').map((s) => s.replace(/\r$/, '')));
  return dictPromise;
}

function boxesFromProb(prob, w, h, thresh = 0.3) {
  const seen = new Uint8Array(w * h);
  const boxes = [];
  const stack = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (seen[i] || prob[i] < thresh) continue;
      stack.length = 0;
      stack.push(i);
      seen[i] = 1;
      let minX = x,
        maxX = x,
        minY = y,
        maxY = y,
        count = 0;
      while (stack.length) {
        const p = stack.pop();
        count++;
        const px = p % w,
          py = (p - px) / w;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = px + dx,
            ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (!seen[ni] && prob[ni] >= thresh) {
            seen[ni] = 1;
            stack.push(ni);
          }
        }
      }
      if (count > 12) boxes.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
    }
  }
  return boxes;
}

export async function runRapidOCR(model, bitmap, onProgress) {
  const dict = await loadDict();
  const detUrl =
    'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx';
  const recUrl =
    'https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_rec_infer.onnx';
  const det = await getSession({ id: 'rapidocr-det', url: detUrl }, onProgress);
  const rec = await getSession({ id: 'rapidocr-rec', url: recUrl }, onProgress);
  const maxSide = 960;
  const r = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round((bitmap.width * r) / 32) * 32;
  const h = Math.round((bitmap.height * r) / 32) * 32;
  const c = canvasOf(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    t[i] = (d[i * 4] / 255 - 0.485) / 0.229;
    t[n + i] = (d[i * 4 + 1] / 255 - 0.456) / 0.224;
    t[2 * n + i] = (d[i * 4 + 2] / 255 - 0.406) / 0.225;
  }
  const detOut = await det.session.run({
    [det.session.inputNames[0]]: new det.ort.Tensor('float32', t, [1, 3, h, w]),
  });
  const om = detOut[det.session.outputNames[0]];
  const oh = om.dims[2],
    ow = om.dims[3];
  const prob = om.data;
  const sx = w / ow,
    sy = h / oh;
  let boxes = boxesFromProb(prob, ow, oh, 0.3).map((b) => ({
    x: b.x * sx,
    y: b.y * sy,
    w: b.w * sx,
    h: b.h * sy,
  }));
  boxes.sort((a, b) => (Math.abs(a.y - b.y) > 10 ? a.y - b.y : a.x - b.x));
  boxes = boxes.slice(0, 60);
  const words = [];
  for (const b of boxes) {
    const pad = 3;
    const bx = Math.max(0, b.x - pad),
      by = Math.max(0, b.y - pad);
    const bw = Math.min(w - bx, b.w + pad * 2),
      bh = Math.min(h - by, b.h + pad * 2);
    if (bw < 4 || bh < 4) continue;
    const rh = 48;
    const rw = Math.max(16, Math.min(480, Math.round((bw / bh) * rh)));
    const rc = canvasOf(rw, rh);
    const rctx = rc.getContext('2d', { willReadFrequently: true });
    rctx.drawImage(c, bx, by, bw, bh, 0, 0, rw, rh);
    const rd = rctx.getImageData(0, 0, rw, rh).data;
    const rn = rw * rh;
    const rt = new Float32Array(3 * rn);
    for (let i = 0; i < rn; i++) {
      rt[i] = (rd[i * 4] / 255 - 0.5) / 0.5;
      rt[rn + i] = (rd[i * 4 + 1] / 255 - 0.5) / 0.5;
      rt[2 * rn + i] = (rd[i * 4 + 2] / 255 - 0.5) / 0.5;
    }
    const recOut = await rec.session.run({
      [rec.session.inputNames[0]]: new rec.ort.Tensor('float32', rt, [1, 3, rh, rw]),
    });
    const ro = recOut[rec.session.outputNames[0]];
    const [, steps, classes] = ro.dims;
    let text = '',
      prev = -1,
      score = 0,
      chars = 0;
    for (let s = 0; s < steps; s++) {
      let best = 0,
        bi = 0;
      for (let k = 0; k < classes; k++) {
        const v = ro.data[s * classes + k];
        if (v > best) {
          best = v;
          bi = k;
        }
      }
      if (bi !== 0 && bi !== prev) {
        const ch = dict[bi - 1];
        if (ch !== undefined) {
          text += ch;
          score += best;
          chars++;
        }
      }
      prev = bi;
    }
    if (text.trim())
      words.push({
        text: text.trim(),
        conf: chars ? score / chars : 0,
        box: { x: bx, y: by, w: bw, h: bh },
      });
  }
  const text = words.map((x) => x.text).join('\n');
  const out = canvasOf(bitmap.width, bitmap.height);
  const octx = out.getContext('2d');
  octx.drawImage(bitmap, 0, 0);
  octx.strokeStyle = '#7cc4ff';
  octx.lineWidth = 2;
  for (const wd of words) octx.strokeRect(wd.box.x / r, wd.box.y / r, wd.box.w / r, wd.box.h / r);
  const avg = words.length ? words.reduce((a, b) => a + b.conf, 0) / words.length : 0;
  log('info', `rapidocr: ${words.length} text boxes`);
  return {
    display: out,
    text,
    meta: { lines: words.length, confidence: Math.round(avg * 100), det: `${ow}x${oh}` },
  };
}

export async function runOcr(model, bitmap, onProgress) {
  if (model.kind === 'tesseract') return runTesseract(model, bitmap, onProgress);
  return runRapidOCR(model, bitmap, onProgress);
}
