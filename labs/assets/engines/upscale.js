// 4x super-resolution with tiling, plus a classical baseline.
import { getSession, canvasOf, log } from './core.js';

function tileTensor(ort, bitmap, sx, sy, size) {
  const c = canvasOf(size, size);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, size, size);
  const d = ctx.getImageData(0, 0, size, size).data;
  const out = new Float32Array(3 * size * size);
  const n = size * size;
  for (let i = 0; i < n; i++) {
    out[i] = d[i * 4] / 255;
    out[n + i] = d[i * 4 + 1] / 255;
    out[2 * n + i] = d[i * 4 + 2] / 255;
  }
  return new ort.Tensor('float32', out, [1, 3, size, size]);
}

export async function runUpscale(model, bitmap, onProgress) {
  if (model.kind === 'js') return lanczos(bitmap);
  const { session, ort } = await getSession(model, onProgress);
  const scale = model.scale || 4;
  const maxIn = model.maxInput || 1024;
  let src = bitmap;
  if (Math.max(bitmap.width, bitmap.height) > maxIn) {
    const r = maxIn / Math.max(bitmap.width, bitmap.height);
    const c = canvasOf(Math.round(bitmap.width * r), Math.round(bitmap.height * r));
    c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
    src = c;
    log('info', `input capped to ${c.width}x${c.height} before upscale`);
  }
  const W = src.width,
    H = src.height;
  const out = canvasOf(W * scale, H * scale);
  const octx = out.getContext('2d');
  const candidates = [model.tile || 128, 256, 128, 64];
  let tile = candidates[0];
  let lastErr = null;
  for (const t of candidates) {
    try {
      // dry run on the first tile to learn the accepted input size
      const probe = tileTensor(ort, src, 0, 0, t);
      const r = await session.run({ [session.inputNames[0]]: probe });
      const o = r[session.outputNames[0]];
      const oh = o.dims[2],
        ow = o.dims[3];
      const tmp = canvasOf(ow, oh);
      const tctx = tmp.getContext('2d');
      const img = tctx.createImageData(ow, oh);
      const ch = ow * oh;
      for (let i = 0; i < ch; i++) {
        img.data[i * 4] = Math.max(0, Math.min(255, o.data[i] * 255));
        img.data[i * 4 + 1] = Math.max(0, Math.min(255, o.data[ch + i] * 255));
        img.data[i * 4 + 2] = Math.max(0, Math.min(255, o.data[2 * ch + i] * 255));
        img.data[i * 4 + 3] = 255;
      }
      tctx.putImageData(img, 0, 0);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(tmp, 0, 0, Math.min(ow, W * scale), Math.min(oh, H * scale));
      tile = t;
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (tile !== candidates[0] && lastErr && tile === candidates[0]) throw lastErr;
  const overlap = Math.min(8, Math.floor(tile / 8));
  const step = tile - overlap * 2;
  let tiles = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (x === 0 && y === 0) continue; // already drawn by the probe
      const sx = Math.min(x, Math.max(0, W - tile));
      const sy = Math.min(y, Math.max(0, H - tile));
      const t = tileTensor(ort, src, sx, sy, tile);
      const r = await session.run({ [session.inputNames[0]]: t });
      const o = r[session.outputNames[0]];
      const oh = o.dims[2],
        ow = o.dims[3];
      const tmp = canvasOf(ow, oh);
      const tctx = tmp.getContext('2d');
      const img = tctx.createImageData(ow, oh);
      const ch = ow * oh;
      for (let i = 0; i < ch; i++) {
        img.data[i * 4] = Math.max(0, Math.min(255, o.data[i] * 255));
        img.data[i * 4 + 1] = Math.max(0, Math.min(255, o.data[ch + i] * 255));
        img.data[i * 4 + 2] = Math.max(0, Math.min(255, o.data[2 * ch + i] * 255));
        img.data[i * 4 + 3] = 255;
      }
      tctx.putImageData(img, 0, 0);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(tmp, sx * scale, sy * scale);
      tiles++;
      if (tiles % 8 === 0) await new Promise((r2) => setTimeout(r2, 0));
    }
  }
  return { display: out, meta: { scale, tile, tiles: tiles + 1, input: `${W}x${H}` } };
}

export function lanczos(bitmap) {
  const scale = 4;
  const out = canvasOf(bitmap.width * scale, bitmap.height * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, out.width, out.height);
  return { display: out, meta: { scale, method: 'canvas high-quality resample' } };
}
