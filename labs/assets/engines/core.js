// Shared runtime: ONNX Runtime loading, model download + cache, image plumbing, logging.
export const ORT_VERSION = '1.31.1';
const CDN = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const CACHE = 'ksl-models-v1';

let ortPromise = null;
export let backend = 'unknown';
export const logSink = { fn: () => {} };

export function log(level, msg) {
  logSink.fn(level, msg);
}

export function loadORT() {
  if (ortPromise) return ortPromise;
  ortPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = CDN + 'ort.webgpu.min.js';
    s.async = true;
    s.onload = () => {
      const ort = globalThis.ort;
      if (!ort) {
        reject(new Error('ORT script loaded but window.ort is missing'));
        return;
      }
      ort.env.wasm.wasmPaths = CDN;
      // Inference runs in a worker, so a model cannot freeze the window while it works. Threads
      // stay at one because multi-threaded wasm needs SharedArrayBuffer, which needs cross-origin
      // isolation the app does not have.
      ort.env.wasm.proxy = true;
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      resolve(ort);
    };
    s.onerror = () => reject(new Error('could not load onnxruntime-web from cdn.jsdelivr.net'));
    document.head.appendChild(s);
  });
  return ortPromise;
}

export async function pickProviders() {
  const forced = globalThis.__kslCompute || 'auto';
  if (forced === 'wasm') return { providers: ['wasm'], backend: 'wasm (forced in settings)' };
  try {
    if (!navigator.gpu) return { providers: ['wasm'], backend: 'wasm (no WebGPU in this browser)' };
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { providers: ['wasm'], backend: 'wasm (no WebGPU adapter)' };
    const info = adapter.info || {} || {};
    const label =
      `${info.vendor || ''} ${info.architecture || ''} ${info.description || ''}`.toLowerCase();
    if (label.includes('swiftshader') || label.includes('llvmpipe')) {
      return { providers: ['wasm'], backend: 'wasm (software WebGPU adapter, so wasm is faster)' };
    }
    if (forced === 'gpu') return { providers: ['webgpu'], backend: 'webgpu (forced in settings)' };
    return { providers: ['webgpu', 'wasm'], backend: 'webgpu' };
  } catch {
    return { providers: ['wasm'], backend: 'wasm' };
  }
}

export async function openCache() {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

export async function fetchModelBytes(url, onProgress) {
  const cache = await openCache();
  if (cache) {
    const hit = await cache.match(url);
    if (hit) {
      const buf = await hit.arrayBuffer();
      onProgress?.({ phase: 'cached', loaded: buf.byteLength, total: buf.byteLength });
      return buf;
    }
  }
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = Number(res.headers.get('content-length') || 0);
  if (!res.body) {
    const buf = await res.arrayBuffer();
    onProgress?.({ phase: 'download', loaded: buf.byteLength, total: buf.byteLength });
    if (cache) await cache.put(url, new Response(buf.slice(0))).catch(() => {});
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.({ phase: 'download', loaded, total });
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  if (cache)
    await cache
      .put(
        url,
        new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } }),
      )
      .catch(() => {});
  return buf.buffer;
}

const sessions = new Map();

export async function getSession(model, onProgress) {
  if (sessions.has(model.id)) return sessions.get(model.id);
  const ort = await loadORT();
  const bytes = await fetchModelBytes(model.url, (p) => {
    onProgress?.({ phase: p.phase, loaded: p.loaded, total: p.total });
  });
  const { providers } = await pickProviders();
  let session;
  let used = 'wasm';
  if (providers[0] === 'webgpu') {
    try {
      session = await ort.InferenceSession.create(bytes, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all',
      });
      used = 'webgpu';
    } catch (err) {
      log(
        'warn',
        `${model.id}: webgpu session failed (${String(err.message || err).slice(0, 160)}), running on wasm`,
      );
    }
  }
  if (!session) {
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    used = 'wasm';
  }
  backend = used;
  const entry = { session, ort, bytes: bytes.byteLength, backend: used };
  sessions.set(model.id, entry);
  return entry;
}

export function dropSession(id) {
  const s = sessions.get(id);
  if (s) {
    try {
      s.session.release?.();
    } catch {}
    sessions.delete(id);
  }
}

export async function imageFromFile(file) {
  const bmp = await createImageBitmap(file);
  return bmp;
}

export function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function fitCanvas(src, side) {
  const c = canvasOf(side, side);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const scale = Math.max(side / src.width, side / src.height);
  const w = src.width * scale,
    h = src.height * scale;
  ctx.drawImage(src, (side - w) / 2, (side - h) / 2, w, h);
  return c;
}

export function toNCHW(canvas, norm) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const out = new Float32Array(3 * w * h);
  const n = w * h;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255,
      g = data[i * 4 + 1] / 255,
      b = data[i * 4 + 2] / 255;
    out[i] = norm === 'imagenet' ? (r - 0.485) / 0.229 : (r - 0.5) / 0.5;
    out[n + i] = norm === 'imagenet' ? (g - 0.456) / 0.224 : (g - 0.5) / 0.5;
    out[2 * n + i] = norm === 'imagenet' ? (b - 0.406) / 0.225 : (b - 0.5) / 0.5;
  }
  return out;
}

export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

// Turn a raw mask (any range) into 0..255 alpha, resized to width x height.
export function maskToAlpha(data, mw, mh, width, height, mode) {
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const span = max - min || 1;
  const small = canvasOf(mw, mh);
  const sctx = small.getContext('2d', { willReadFrequently: true });
  const img = sctx.createImageData(mw, mh);
  for (let i = 0; i < data.length; i++) {
    let v;
    if (mode === 'minmax') v = (data[i] - min) / span;
    else if (mode === 'sigmoid') v = sigmoid(data[i]);
    else if (mode === 'sigmoid-minmax') {
      v = (sigmoid(data[i]) - sigmoid(min)) / (sigmoid(max) - sigmoid(min) || 1);
    } else v = data[i] < 0 || data[i] > 1 ? (data[i] - min) / span : data[i];
    v = Math.max(0, Math.min(1, v));
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = 255;
    img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = Math.round(v * 255);
  }
  sctx.putImageData(img, 0, 0);
  const big = canvasOf(width, height);
  const bctx = big.getContext('2d', { willReadFrequently: true });
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(small, 0, 0, width, height);
  return big;
}

export function composite(src, alphaCanvas, bg) {
  const w = alphaCanvas.width,
    h = alphaCanvas.height;
  const out = canvasOf(w, h);
  const ctx = out.getContext('2d');
  if (bg && bg !== 'checker') {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
  }
  const layer = canvasOf(w, h);
  const lctx = layer.getContext('2d');
  lctx.drawImage(src, 0, 0, w, h);
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(alphaCanvas, 0, 0, w, h);
  ctx.drawImage(layer, 0, 0);
  return out;
}

export function nowMs() {
  return performance.now();
}
export function fmtBytes(n) {
  if (!n) return '0 MB';
  if (n > 1024 * 1024 * 1024) return (n / 1073741824).toFixed(2) + ' GB';
  return (n / 1048576).toFixed(1) + ' MB';
}
