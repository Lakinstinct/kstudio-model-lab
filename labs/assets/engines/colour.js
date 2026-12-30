// White balance and tone: three classical algorithms, one learned model.
import { getSession, canvasOf, log } from './core.js';

function getData(bitmap) {
  const c = canvasOf(bitmap.width, bitmap.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return { c, ctx, img: ctx.getImageData(0, 0, c.width, c.height) };
}

function applyGains(img, gains) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.max(0, Math.min(255, d[i] * gains[0]));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] * gains[1]));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] * gains[2]));
  }
}

function greyWorld(bitmap) {
  const { c, ctx, img } = getData(bitmap);
  const d = img.data;
  let r = 0,
    g = 0,
    b = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  r /= n;
  g /= n;
  b /= n;
  const avg = (r + g + b) / 3;
  applyGains(img, [avg / (r || 1), avg / (g || 1), avg / (b || 1)]);
  ctx.putImageData(img, 0, 0);
  return { display: c, meta: { gains: [r, g, b].map((v) => +(avg / (v || 1)).toFixed(3)) } };
}

function whitePatch(bitmap) {
  const { c, ctx, img } = getData(bitmap);
  const d = img.data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (let i = 0; i < d.length; i += 4) {
    hist[0][d[i]]++;
    hist[1][d[i + 1]]++;
    hist[2][d[i + 2]]++;
  }
  const pct = (h) => {
    const total = h.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += h[v];
      if (acc >= total * 0.01) return v || 1;
    }
    return 255;
  };
  const mr = pct(hist[0]),
    mg = pct(hist[1]),
    mb = pct(hist[2]);
  const target = Math.max(mr, mg, mb);
  applyGains(img, [target / mr, target / mg, target / mb]);
  ctx.putImageData(img, 0, 0);
  return { display: c, meta: { white: [mr, mg, mb] } };
}

function clahe(bitmap, tiles = 8, clip = 2.5) {
  const { c, ctx, img } = getData(bitmap);
  const d = img.data;
  const W = c.width,
    H = c.height;
  const lum = new Float32Array(W * H);
  for (let i = 0, p = 0; i < d.length; i += 4, p++)
    lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const maps = [];
  const tw = Math.ceil(W / tiles),
    th = Math.ceil(H / tiles);
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const hist = new Uint32Array(256);
      let count = 0;
      for (let y = ty * th; y < Math.min(H, (ty + 1) * th); y++) {
        for (let x = tx * tw; x < Math.min(W, (tx + 1) * tw); x++) {
          hist[Math.min(255, Math.max(0, lum[y * W + x] | 0))]++;
          count++;
        }
      }
      const limit = Math.max(1, Math.floor((clip * count) / 256));
      let excess = 0;
      for (let i = 0; i < 256; i++)
        if (hist[i] > limit) {
          excess += hist[i] - limit;
          hist[i] = limit;
        }
      const add = Math.floor(excess / 256);
      for (let i = 0; i < 256; i++) hist[i] += add;
      const map = new Uint8Array(256);
      let acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        map[i] = Math.min(255, Math.round((acc / count) * 255));
      }
      maps.push(map);
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const tx = Math.min(tiles - 1, Math.floor(x / tw)),
        ty = Math.min(tiles - 1, Math.floor(y / th));
      const v = lum[y * W + x] | 0;
      const nv = maps[ty * tiles + tx][Math.min(255, Math.max(0, v))];
      const p = (y * W + x) * 4;
      const scale = v > 0 ? nv / v : 1;
      d[p] = Math.min(255, d[p] * scale);
      d[p + 1] = Math.min(255, d[p + 1] * scale);
      d[p + 2] = Math.min(255, d[p + 2] * scale);
    }
  }
  ctx.putImageData(img, 0, 0);
  return { display: c, meta: { tiles, clip } };
}

function autoTone(bitmap) {
  const { c, ctx, img } = getData(bitmap);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4)
    hist[Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])]++;
  const total = d.length / 4;
  let lo = 0,
    hi = 255,
    acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc > total * 0.005) {
      lo = i;
      break;
    }
  }
  acc = 0;
  for (let i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc > total * 0.005) {
      hi = i;
      break;
    }
  }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.max(0, Math.min(255, ((d[i] - lo) / span) * 255));
    d[i + 1] = Math.max(0, Math.min(255, ((d[i + 1] - lo) / span) * 255));
    d[i + 2] = Math.max(0, Math.min(255, ((d[i + 2] - lo) / span) * 255));
  }
  ctx.putImageData(img, 0, 0);
  return { display: c, meta: { lo, hi } };
}

// The side the model actually declares, then the sizes we know this export family uses. The old
// fixed 256 failed on every run with "input 256, expected 448"; the declared shape wins, and a
// dimension error moves to the next candidate instead of failing the row.
function sideCandidates(session) {
  const out = [];
  try {
    const dims = session.inputMetadata && session.inputMetadata[0] && session.inputMetadata[0].dimensions;
    const h = Array.isArray(dims) ? dims[2] : null;
    if (typeof h === 'number' && h > 0) out.push(h);
  } catch {
    /* metadata is optional; the candidates below still cover it */
  }
  for (const s of [448, 256, 512]) if (!out.includes(s)) out.push(s);
  return out;
}

async function runLumaWBAt(session, ort, bitmap, side) {
  const small = canvasOf(side, side);
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(bitmap, 0, 0, side, side);
  const sd = sctx.getImageData(0, 0, side, side).data;
  const n = side * side;
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    t[i] = sd[i * 4] / 255;
    t[n + i] = sd[i * 4 + 1] / 255;
    t[2 * n + i] = sd[i * 4 + 2] / 255;
  }
  const res = await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, side, side]),
  });
  const o = res[session.outputNames[0]];
  // Two shapes are legitimate for this export family: an image [1,3,H,W] and the
  // 42 Camera Raw settings [1,42]. Anything else is a different model file.
  if (!(o.dims.length === 2 && o.dims[1] === 42) && (o.dims.length !== 4 || o.dims[1] !== 3))
    throw new Error(`unexpected LumaWB output shape ${o.dims.join('x')}`);
  return { o, t, n, side };
}

export async function runLumaWB(model, bitmap, onProgress) {
  const { session, ort } = await getSession(model, onProgress);
  const sides = sideCandidates(session);
  try {
    const md = session.inputMetadata && session.inputMetadata[0];
    log('info', `lumawb: declared input dims ${JSON.stringify(md && md.dimensions)} type ${md && md.type}; trying ${sides.join(', ')}`);
  } catch { /* metadata is optional */ }
  let res = null;
  let lastErr = null;
  for (const s of sides) {
    try {
      res = await runLumaWBAt(session, ort, bitmap, s);
      break;
    } catch (e) {
      lastErr = e;
      if (!/dimension|shape|expected/i.test(String(e && e.message))) throw e;
      log('warn', `lumawb: ${s} px refused — ${String(e && e.message).replace(/\s+/g, ' ').slice(0, 160)}`);
      console.log(`lumawb: ${s} px refused: ${String(e && e.message).slice(0, 200)}`);
    }
  }
  if (!res) throw lastErr || new Error('LumaWB could not run at any size');
  const o = res.o;
  const side = res.side;
  log('info', `lumawb ran at ${side}x${side}`);
  // The model card is explicit: input image [1,3,448,448] RGB in [0,1], output "acr" [1,42] —
  // 42 normalised Adobe Camera Raw slider values, not an image. Turning them into pixels needs a
  // Camera Raw renderer, which this lab does not have. So the result is the values themselves,
  // reported as they are, instead of a correction invented from the numbers.
  if (o.dims.length === 2 && o.dims[1] === 42) {
    const vals = Array.from(o.data, (v) => Number(v.toFixed(4)));
    const rows = [];
    for (let i = 0; i < vals.length; i += 6) rows.push(vals.slice(i, i + 6).join(', '));
    const text =
      '42 Camera Raw settings (normalised, in the order the model card lists them):\n' +
      rows.join('\n') +
      '\n\nApplying these needs a Camera Raw renderer. This lab does not render them, so there is no corrected image from this model.';
    log('info', `lumawb predicted ${vals.length} Camera Raw settings (no image output)`);
    return { text, meta: { acr: vals, out: '1x42' } };
  }
  throw new Error(
    `KSL-COLOUR-853 unexpected LumaWB output shape ${o.dims.join('x')}: this export should return 1x42 Camera Raw settings`,
  );
}

export async function runColour(model, bitmap, onProgress) {
  switch (model.id) {
    case 'grey-world':
      return greyWorld(bitmap);
    case 'white-patch':
      return whitePatch(bitmap);
    case 'clahe':
      return clahe(bitmap);
    case 'lumawb':
      return runLumaWB(model, bitmap, onProgress);
    default:
      return autoTone(bitmap);
  }
}
