// Background removal and matting: ONNX segmentation models and the MediaPipe selfie segmenter.
import { getSession, fitCanvas, toNCHW, maskToAlpha, composite, canvasOf, log } from './core.js';

function f32ToF16(f32) {
  const out = new Uint16Array(f32.length);
  const buf = new DataView(new ArrayBuffer(4));
  for (let i = 0; i < f32.length; i++) {
    buf.setFloat32(0, f32[i]);
    const x = buf.getUint32(0);
    const sign = (x >>> 16) & 0x8000;
    let exp = ((x >>> 23) & 0xff) - 127 + 15;
    const mant = x & 0x7fffff;
    if (exp <= 0) {
      out[i] = sign;
      continue;
    }
    if (exp >= 31) {
      out[i] = sign | 0x7c00;
      continue;
    }
    out[i] = sign | (exp << 10) | (mant >>> 13);
  }
  return out;
}

function f16ToF32(u16) {
  const out = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) {
    const h = u16[i];
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >>> 10) & 0x1f;
    const mant = h & 0x3ff;
    if (exp === 0) out[i] = sign * Math.pow(2, -14) * (mant / 1024);
    else if (exp === 31) out[i] = mant ? NaN : sign * Infinity;
    else out[i] = sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
  }
  return out;
}

export async function runOnnxSeg(model, bitmap, _opts = {}, onProgress) {
  const side = model.side || 1024;
  const { session, ort, backend } = await getSession(model, onProgress);
  const square = fitCanvas(bitmap, side);
  const data = toNCHW(square, model.norm || 'imagenet');
  const dims = [1, 3, side, side];
  const tensor = model.fp16Input
    ? new ort.Tensor('float16', f32ToF16(data), dims)
    : new ort.Tensor('float32', data, dims);
  const feeds = {};
  feeds[session.inputNames[0]] = tensor;
  const out = await session.run(feeds);
  const outName = session.outputNames[0];
  const raw = out[outName];
  let arr = raw.data;
  if (arr instanceof Uint16Array) arr = f16ToF32(arr);
  const [, , mh, mw] = raw.dims.length === 4 ? raw.dims : [1, 1, side, side];
  const alpha = maskToAlpha(arr, mw, mh, bitmap.width, bitmap.height, model.post || 'sigmoid');
  const bg = opts.bg || 'checker';
  const display = composite(bitmap, alpha, bg);
  return { alpha, display, meta: { side, backend, outputs: session.outputNames.length } };
}

let mpSegmenter = null;
export async function runMediaPipeSelfie(model, bitmap, opts = {}) {
  const vision =
    await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
  if (!mpSegmenter) {
    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    );
    mpSegmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model.url, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    log('info', 'mediapipe selfie segmenter ready');
  }
  const res = mpSegmenter.segment(bitmap);
  const mask = res.confidenceMasks && res.confidenceMasks[0];
  if (!mask) throw new Error('MediaPipe returned no confidence mask');
  const f32 = mask.getAsFloat32Array();
  const alpha = maskToAlpha(f32, mask.width, mask.height, bitmap.width, bitmap.height, 'clip');
  const display = composite(bitmap, alpha, opts.bg || 'checker');
  mask.close?.();
  res.close?.();
  return { alpha, display, meta: { side: mask.width, provider: 'mediapipe' } };
}

export async function runSeg(model, bitmap, opts, onProgress) {
  if (model.kind === 'mediapipe') return runMediaPipeSelfie(model, bitmap, opts);
  return runOnnxSeg(model, bitmap, opts, onProgress);
}

export function alphaCanvasOf(w, h) {
  return canvasOf(w, h);
}
