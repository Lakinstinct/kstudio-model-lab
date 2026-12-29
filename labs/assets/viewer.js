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

// Split view: ported from KStudio One's retouch editor, not reinvented.
// Source: https://kstudio1.pages.dev/retouch/editor.js
//   setSplit / setBefore      lines 4860-4875 (reset to 0.5, close before-mode, hint)
//   divider drawing           lines 4829-4837 (3 px rgba(0,0,0,.5) shadow, 1 px #fff line,
//                             13 px white knob with two #111 chevrons at the middle)
//   Before / After chips      lines 2057-2061 (hud, 70 px / 60 px fade from the edges)
//   divider drag hit test     line 4720 (21 px, 30 px on a coarse pointer) and clamp at 4763
//   key map                   line 4902 (y toggles, space taps or holds, \ peeks, Escape closes)
const coarsePointer = () => window.matchMedia('(pointer: coarse)').matches;

export function setBefore(on) {
  if (viewer.before === on) return;
  viewer.before = on;
  const after = document.querySelector('.splitlayer.result');
  if (after) after.style.visibility = on ? 'hidden' : '';
}

export function drawDivider(frame, line) {
  const dpr = window.devicePixelRatio || 1;
  const w = frame.clientWidth;
  const h = frame.clientHeight;
  if (!w || !h) return;
  line.width = Math.round(w * dpr);
  line.height = Math.round(h * dpr);
  line.style.width = w + 'px';
  line.style.height = h + 'px';
  const x = line.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, w, h);
  const sx = Math.round(w * viewer.splitX) + 0.5;
  x.strokeStyle = 'rgba(0,0,0,.5)';
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(sx, 0);
  x.lineTo(sx, h);
  x.stroke();
  x.strokeStyle = '#fff';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(sx, 0);
  x.lineTo(sx, h);
  x.stroke();
  const cy = h / 2;
  x.fillStyle = '#fff';
  x.beginPath();
  x.arc(sx, cy, 13, 0, 7);
  x.fill();
  x.strokeStyle = '#111';
  x.lineWidth = 1.5;
  x.beginPath();
  x.moveTo(sx - 3, cy - 4);
  x.lineTo(sx - 7, cy);
  x.lineTo(sx - 3, cy + 4);
  x.moveTo(sx + 3, cy - 4);
  x.lineTo(sx + 7, cy);
  x.lineTo(sx + 3, cy + 4);
  x.stroke();
  x.lineWidth = 1;
}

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
  after.className = 'splitlayer result checker';
  after.style.clipPath = `inset(0 0 0 ${viewer.splitX * 100}%)`;
  const line = document.createElement('canvas');
  line.className = 'splitline';
  frame.appendChild(before);
  frame.appendChild(after);
  frame.appendChild(line);
  const chipBefore = document.createElement('div');
  chipBefore.className = 'hud';
  chipBefore.textContent = 'Before';
  const chipAfter = document.createElement('div');
  chipAfter.className = 'hud';
  chipAfter.textContent = 'After';
  frame.appendChild(chipBefore);
  frame.appendChild(chipAfter);

  const paint = () => {
    const width = frame.clientWidth;
    after.style.clipPath = `inset(0 0 0 ${viewer.splitX * 100}%)`;
    drawDivider(frame, line);
    const sx = width * viewer.splitX;
    chipBefore.style.opacity = sx < 70 ? '0' : '1';
    chipAfter.style.opacity = width - sx < 60 ? '0' : '1';
  };

  let dragging = false;
  frame.addEventListener('pointerdown', (e) => {
    const r = frame.getBoundingClientRect();
    const sx = r.left + r.width * viewer.splitX;
    if (Math.abs(e.clientX - sx) >= (coarsePointer() ? 30 : 21)) return;
    dragging = true;
    frame.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  frame.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = frame.getBoundingClientRect();
    viewer.splitX = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    paint();
  });
  const stop = () => {
    dragging = false;
  };
  frame.addEventListener('pointerup', stop);
  frame.addEventListener('pointercancel', stop);
  host.appendChild(frame);
  attachLoupe(before, () => before);
  attachLoupe(after, () => after);
  requestAnimationFrame(paint);
  if (viewer.before) after.style.visibility = 'hidden';
}
