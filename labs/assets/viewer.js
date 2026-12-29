// Loupe magnification and the Y split view. Both draw from real pixels, never a CSS upscale.
import { canvasOf } from './engines/core.js';

export const viewer = {
  zoom: 2,
  split: false,
  splitX: 0.5,
};

let loupeEl = null;
let loupeCtx = null;

function ensureLoupe() {
  if (loupeEl) return;
  loupeEl = document.createElement('div');
  loupeEl.id = 'loupe';
  loupeEl.hidden = true;
  const canvas = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  const size = 176;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  canvas.style.width = size + 'px';
  canvas.style.height = size + 'px';
  loupeEl.appendChild(canvas);
  const tag = document.createElement('span');
  tag.className = 'loupetag';
  loupeEl.appendChild(tag);
  document.body.appendChild(loupeEl);
  loupeCtx = canvas.getContext('2d');
  loupeEl._canvas = canvas;
  loupeEl._tag = tag;
}

export function showLoupe(src, ev) {
  ensureLoupe();
  const dpr = window.devicePixelRatio || 1;
  const rect = ev.currentTarget.getBoundingClientRect();
  const fx = (ev.clientX - rect.left) / rect.width;
  const fy = (ev.clientY - rect.top) / rect.height;
  const cx = fx * src.width;
  const cy = fy * src.height;
  const cssSize = 176;
  const span = cssSize / (viewer.zoom * dpr);
  loupeCtx.imageSmoothingEnabled = false;
  loupeCtx.clearRect(0, 0, loupeEl._canvas.width, loupeEl._canvas.height);
  loupeCtx.drawImage(
    src,
    cx - span / 2,
    cy - span / 2,
    span,
    span,
    0,
    0,
    loupeEl._canvas.width,
    loupeEl._canvas.height,
  );
  loupeEl._tag.textContent = `${viewer.zoom}× · ${Math.round(cx)},${Math.round(cy)}`;
  loupeEl.hidden = false;
  const pad = 18;
  const x = Math.min(window.innerWidth - cssSize - pad, ev.clientX + pad);
  const y = Math.min(window.innerHeight - cssSize - 30, ev.clientY + pad);
  loupeEl.style.transform = `translate(${Math.max(pad, x)}px, ${Math.max(pad, y)}px)`;
}

export function hideLoupe() {
  if (loupeEl) loupeEl.hidden = true;
}

export function attachLoupe(canvasEl, getSource) {
  canvasEl.addEventListener('pointerenter', (ev) => showLoupe(getSource(), ev));
  canvasEl.addEventListener('pointermove', (ev) => showLoupe(getSource(), ev));
  canvasEl.addEventListener('pointerleave', hideLoupe);
}

// Split view: original on the left of the divider, result on the right.
export function renderSplit(host, bitmap, result) {
  host.innerHTML = '';
  if (!bitmap || !result) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Run a model to use the split view (press Y).';
    host.appendChild(p);
    return;
  }
  const w = result.width;
  const h = result.height;
  const frame = document.createElement('div');
  frame.className = 'splitframe';
  frame.style.aspectRatio = `${w} / ${h}`;
  const before = canvasOf(w, h);
  before.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  before.className = 'splitlayer';
  const after = canvasOf(w, h);
  after.getContext('2d').drawImage(result, 0, 0, w, h);
  after.className = 'splitlayer checker';
  after.style.clipPath = `inset(0 0 0 ${viewer.splitX * 100}%)`;
  const divider = document.createElement('div');
  divider.className = 'splitdivider';
  divider.style.left = `${viewer.splitX * 100}%`;
  frame.appendChild(before);
  frame.appendChild(after);
  frame.appendChild(divider);
  const labelL = document.createElement('span');
  labelL.className = 'splitlabel left';
  labelL.textContent = 'original';
  const labelR = document.createElement('span');
  labelR.className = 'splitlabel right';
  labelR.textContent = 'result';
  frame.appendChild(labelL);
  frame.appendChild(labelR);

  let dragging = false;
  const move = (clientX) => {
    const r = frame.getBoundingClientRect();
    viewer.splitX = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    after.style.clipPath = `inset(0 0 0 ${viewer.splitX * 100}%)`;
    divider.style.left = `${viewer.splitX * 100}%`;
  };
  divider.addEventListener('pointerdown', (e) => {
    dragging = true;
    divider.setPointerCapture(e.pointerId);
  });
  frame.addEventListener('pointermove', (e) => {
    if (dragging) move(e.clientX);
  });
  frame.addEventListener('pointerup', () => {
    dragging = false;
  });
  host.appendChild(frame);
  attachLoupe(before, () => before);
  attachLoupe(after, () => after);
}
