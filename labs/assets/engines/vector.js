// Bitmap to SVG. ImageTracer runs in plain JS; VTracer needs a bundling step, so it is listed but not wired.
let tracerPromise = null;
function loadTracer() {
  if (tracerPromise) return tracerPromise;
  tracerPromise = new Promise((resolve, reject) => {
    if (globalThis.ImageTracer) {
      resolve(globalThis.ImageTracer);
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/imagetracerjs@1.2.6/imagetracer_v1.2.6.js';
    s.onload = () =>
      globalThis.ImageTracer
        ? resolve(globalThis.ImageTracer)
        : reject(new Error('ImageTracer did not attach to window'));
    s.onerror = () => reject(new Error('could not load imagetracerjs from cdn.jsdelivr.net'));
    document.head.appendChild(s);
  });
  return tracerPromise;
}

export async function runVector(model, bitmap) {
  const ImageTracer = await loadTracer();
  const c = document.createElement('canvas');
  const maxSide = 900;
  const r = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  c.width = Math.round(bitmap.width * r);
  c.height = Math.round(bitmap.height * r);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const svg = ImageTracer.imagedataToSVG(img, {
    ltres: 1,
    qtres: 1,
    pathomit: 8,
    rightangleenhance: true,
    colorsampling: 2,
    numberofcolors: 16,
    mincolorratio: 0,
    colorquantcycles: 3,
    strokewidth: 0,
    linefilter: false,
    scale: 1,
    roundcoords: 1,
    viewbox: true,
    desc: false,
  });
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const im = new Image();
  await new Promise((res, rej) => {
    im.onload = res;
    im.onerror = () => rej(new Error('SVG did not render'));
    im.src = url;
  });
  const out = document.createElement('canvas');
  out.width = c.width;
  out.height = c.height;
  out.getContext('2d').drawImage(im, 0, 0);
  return {
    display: out,
    svg,
    meta: { paths: (svg.match(/<path/g) || []).length, colours: 16, bytes: svg.length },
  };
}
