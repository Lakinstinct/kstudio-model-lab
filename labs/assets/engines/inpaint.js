// Inpainting: paint a mask, the model fills it.
import { getSession, canvasOf, log } from './core.js';

export async function runInpaint(model, bitmap, maskCanvas, onProgress) {
  const { session, ort } = await getSession(model, onProgress);
  const side = model.side || 512;
  const img = canvasOf(side, side);
  const ictx = img.getContext('2d', { willReadFrequently: true });
  ictx.drawImage(bitmap, 0, 0, side, side);
  const d = ictx.getImageData(0, 0, side, side).data;
  const n = side * side;
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    t[i] = d[i * 4] / 255;
    t[n + i] = d[i * 4 + 1] / 255;
    t[2 * n + i] = d[i * 4 + 2] / 255;
  }
  const m = canvasOf(side, side);
  const mctx = m.getContext('2d', { willReadFrequently: true });
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, side, side);
  mctx.drawImage(maskCanvas, 0, 0, side, side);
  const md = mctx.getImageData(0, 0, side, side).data;
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = md[i * 4 + 3] > 40 ? 1 : 0;
  const uint8 = model.dtype === 'uint8';
  let res;
  try {
    const feeds = {};
    if (uint8) {
      const t8 = new Uint8Array(3 * n);
      for (let i = 0; i < n; i++) {
        t8[i] = d[i * 4];
        t8[n + i] = d[i * 4 + 1];
        t8[2 * n + i] = d[i * 4 + 2];
      }
      const m8 = new Uint8Array(n);
      for (let i = 0; i < n; i++) m8[i] = mask[i] ? 255 : 0;
      feeds[session.inputNames[0]] = new ort.Tensor('uint8', t8, [1, 3, side, side]);
      const second = session.inputNames[1];
      if (second) feeds[second] = new ort.Tensor('uint8', m8, [1, 1, side, side]);
    } else {
      feeds[session.inputNames[0]] = new ort.Tensor('float32', t, [1, 3, side, side]);
      const second = session.inputNames[1];
      if (second) feeds[second] = new ort.Tensor('float32', mask, [1, 1, side, side]);
    }
    res = await session.run(feeds);
  } catch (e) {
    if (!uint8 && /uint8/.test(String(e.message || e))) {
      const t8 = new Uint8Array(3 * n);
      for (let i = 0; i < n; i++) {
        t8[i] = d[i * 4];
        t8[n + i] = d[i * 4 + 1];
        t8[2 * n + i] = d[i * 4 + 2];
      }
      const m8 = new Uint8Array(n);
      for (let i = 0; i < n; i++) m8[i] = mask[i] ? 255 : 0;
      const feeds = { [session.inputNames[0]]: new ort.Tensor('uint8', t8, [1, 3, side, side]) };
      const second = session.inputNames[1];
      if (second) feeds[second] = new ort.Tensor('uint8', m8, [1, 1, side, side]);
      res = await session.run(feeds);
    } else throw e;
  }
  const o = res[session.outputNames[0]];
  const oh = o.dims[2],
    ow = o.dims[3];
  const ch = ow * oh;
  let max = 0;
  for (let i = 0; i < o.data.length; i++) if (o.data[i] > max) max = o.data[i];
  const div = max > 1.5 ? 255 : 1;
  const out = canvasOf(ow, oh);
  const octx = out.getContext('2d');
  const od = octx.createImageData(ow, oh);
  for (let i = 0; i < ch; i++) {
    od.data[i * 4] = Math.max(0, Math.min(255, o.data[i] / div));
    od.data[i * 4 + 1] = Math.max(0, Math.min(255, o.data[ch + i] / div));
    od.data[i * 4 + 2] = Math.max(0, Math.min(255, o.data[2 * ch + i] / div));
    od.data[i * 4 + 3] = 255;
  }
  octx.putImageData(od, 0, 0);
  // paste the filled area back over the original at full resolution
  const full = canvasOf(bitmap.width, bitmap.height);
  const fctx = full.getContext('2d');
  fctx.drawImage(bitmap, 0, 0);
  const layer = canvasOf(bitmap.width, bitmap.height);
  const lctx = layer.getContext('2d');
  lctx.drawImage(out, 0, 0, bitmap.width, bitmap.height);
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(maskCanvas, 0, 0, bitmap.width, bitmap.height);
  fctx.drawImage(layer, 0, 0);
  log(
    'info',
    `${model.id}: filled ${Math.round((mask.reduce((a, b) => a + b, 0) / n) * 100)}% of the frame at ${ow}x${oh}`,
  );
  return {
    display: full,
    meta: { side, out: `${ow}x${oh}`, inputs: session.inputNames.join('+') },
  };
}
