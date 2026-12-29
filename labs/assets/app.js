import { JOBS, MODELS, modelsFor, NEEDS_LABEL, modelById } from './engines/models.js';
import { runPreflight, canRun as checkCanRun } from './engines/preflight.js';
import { readHardware, recommendAll } from './recommend.js';
import { probeBackends, loadFor, mergeResult, tierOf, failedIds, BENCH_PHOTOS } from './bench.js';
import { settings } from './settings.js';
import { applyTheme, cycleTheme, openSettings, icon } from './ui-settings.js';
import { viewer, attachLoupe, renderSplit, setBefore } from './viewer.js';
import { logSink, log, fmtBytes } from './engines/core.js';

import { VERSION, SEMVER } from './version.js';
import { startUpdater } from './updater.js';
import { restoreSession, startSession } from './session.js';
export { VERSION };
import { runSeg } from './engines/seg.js';
import { runUpscale } from './engines/upscale.js';
import { runYunet, runMediaPipeFace, passportCrop } from './engines/face.js';
import { runColour } from './engines/colour.js';
import { runInpaint } from './engines/inpaint.js';
import { runVector } from './engines/vector.js';
import { runOcr } from './engines/ocr.js';

const state = {
  bitmap: null,
  job: 'bg',
  results: new Map(),
  running: new Set(),
  crop: { x: 0.5, y: 0.35, size: 220 },
  mask: null,
  maskMode: false,
  preset: 'in',
  bestFilter: 'all',
  bestSort: false,
  preflight: null,
  forceFit: new Set(),
  hw: null,
  recs: null,
  backend: null,
  bench: {},
};

// Failure codes on the web side, in the same shape the desktop build uses (KSL-CRASH-####,
// E-MDL-###). One code per failure class so a report can name it instead of quoting a paragraph.
export function failCode(area, detail) {
  const s = `${area}:${detail}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000;
  return `KSL-${area.toUpperCase()}-${String(h).padStart(3, '0')}`;
}

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

/* ---------- log ---------- */
// deb-1: every session carries a bug id and the project name, so a log pasted into a report can be
// matched to a build and a run without asking which one it was.
const BUG_ID = (() => {
  const key = 'ksl-bug-id';
  const have = sessionStorage.getItem(key);
  if (have) return have;
  const d = new Date().toISOString().slice(0, 10);
  const r = Math.random().toString(36).slice(2, 6).toUpperCase();
  const id = `KSL-${d}-${r}`;
  sessionStorage.setItem(key, id);
  return id;
})();
export const PROJECT = 'KStudio Labs';
const logLines = [];
logSink.fn = (level, msg) => {
  const t = new Date().toLocaleTimeString('en-GB', { hour12: false });
  const line = `${t} ${level.toUpperCase().padEnd(5)} ${msg}`;
  logLines.push({ level, line });
  globalThis.__logLines = logLines;
  const ol = $('#loglines');
  const li = el('li', level, line);
  ol.appendChild(li);
  ol.scrollTop = ol.scrollHeight;
  const st = $('#logstate');
  if (st) st.textContent = msg.length > 70 ? msg.slice(0, 70) + '…' : msg;
};
function setMascot(stateName) {
  const m = $('#mascot');
  if (m && m.setAttribute) m.setAttribute('data-state', stateName);
}
function refreshMascot() {
  if (state.running.size > 0) {
    setMascot('working');
    return;
  }
  const anyErr = [...state.results.values()].some((r) => r.error);
  const anyOk = [...state.results.values()].some((r) => !r.error);
  setMascot(anyErr && !anyOk ? 'error' : anyOk ? 'done' : 'idle');
}

/* ---------- tabs ---------- */
// A hidden module is not drawn and not run. Nothing is removed from the manifest.
function shownJobs() {
  const mods = settings.get().modules || {};
  const list = JOBS.filter((j) => mods[j.id] !== false);
  return list.length ? list : JOBS;
}

function buildTabs() {
  const nav = $('#tabs');
  nav.innerHTML = '';
  for (const job of shownJobs()) {
    const b = el('button', null, job.label);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(job.id === state.job));
    b.onclick = () => {
      state.job = job.id;
      state.results.clear();
      state.running.clear();
      buildTabs();
      renderPanel();
    };
    nav.appendChild(b);
  }
}

/* ---------- panel ---------- */
function renderPanel() {
  renderJobRec();
  const job = JOBS.find((j) => j.id === state.job);
  $('#jobtitle').textContent = job.label;
  $('#jobnote').textContent = job.note;
  renderModels();
  renderResults();
  renderDetail();
  renderOriginalPane();
  renderSplitView();
  renderNotes();
  const canRun = Boolean(state.bitmap);
  $('#runall').disabled = !canRun;
  $('#clear').disabled = state.results.size === 0;
}

function renderModels() {
  const host = $('#models');
  host.innerHTML = '';
  let models = modelsFor(state.job);
  if (state.bestFilter !== 'all')
    models = models.filter((m) => m.bestFor.includes(state.bestFilter));
  if (state.bestSort) models = models.toSorted((a, b) => a.bestFor[0].localeCompare(b.bestFor[0]));
  for (const m of models) {
    const card = el('div', 'model');
    const row = el('div', 'row');
    row.appendChild(el('span', 'name', m.name));
    const tags = el('span', 'facts');
    tags.appendChild(el('span', 'tag' + (m.licenceTag === 'nc' ? ' nc' : ''), m.licence));
    tags.appendChild(el('span', 'tag', m.sizeLabel));
    tags.appendChild(el('span', 'tag', m.runtime));
    row.appendChild(tags);
    card.appendChild(row);
    const need = el('div', 'need ' + m.needs, NEEDS_LABEL[m.needs] || m.needs);
    card.appendChild(need);
    const best = el('div', 'best', `best for: ${m.bestFor.join(', ')} — ${m.bestReason}`);
    card.appendChild(best);
    if (m.scene) card.appendChild(el('div', 'scene', m.scene));
    if (m.mem) card.appendChild(el('div', 'scene memline', m.mem));
    const fit = fitFor(m);
    const notLocal =
      m.needs === 'paid'
        ? ['unknown', 'this machine: nothing to load, it runs in the cloud with your key']
        : m.needs === 'gated'
          ? ['unknown', 'this machine: nothing to load, the weights need an access grant first']
          : m.runnable === false
            ? ['unknown', `this machine: not runnable in this build (${m.why || 'see the licence line'})`]
            : null;
    const fitLine = el(
      'div',
      'fit ' + (notLocal ? notLocal[0] : fit.verdict),
      notLocal
        ? notLocal[1]
        : fit.verdict === 'ok'
          ? `this machine: usable, ${fit.why}`
          : fit.verdict === 'tight'
            ? `this machine: tight, ${fit.why}`
            : fit.verdict === 'no'
              ? `this machine: not enough memory, ${fit.why}`
              : `this machine: unknown, ${fit.why}`,
    );
    card.appendChild(fitLine);
    if (!notLocal && (fit.verdict === 'no' || fit.verdict === 'tight')) {
      const force = el('label', 'forcelabel', '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.forceFit.has(m.id);
      cb.onchange = () => {
        if (cb.checked) state.forceFit.add(m.id);
        else state.forceFit.delete(m.id);
        log('warn', `${m.name}: try anyway ${cb.checked ? 'on' : 'off'}`);
        renderResults();
      };
      force.appendChild(cb);
      force.appendChild(document.createTextNode(' Try anyway on this machine'));
      card.appendChild(force);
    }
    if (m.licenceUrl) {
      const lic = el('a', 'liclink', 'licence text');
      lic.href = m.licenceUrl;
      lic.target = '_blank';
      lic.rel = 'noopener noreferrer';
      card.appendChild(lic);
    }
    if (m.price) card.appendChild(el('div', 'muted', `price: ${m.price}`));
    if (m.permission) {
      const box = el('div', 'perm');
      box.appendChild(
        el('div', 'muted', `permission request, ready to send to ${m.permission.to}:`),
      );
      box.appendChild(el('div', 'permtext', m.permission.text));
      card.appendChild(box);
    }
    if (m.note) card.appendChild(el('div', 'muted', m.note));
    const st = el('div', 'state', m.runnable === false ? 'not runnable here' : 'idle');
    if (m.runnable === false) st.style.color = 'var(--warn)';
    card.appendChild(st);
    if (m.runnable === false && m.why) card.appendChild(el('div', 'err', m.why));
    const bar = el('div', 'bar');
    const fill = el('i');
    bar.appendChild(fill);
    card.appendChild(bar);
    const btn = el('button', 'run', 'Run');
    btn.disabled = m.runnable === false || !state.bitmap || state.running.has(m.id);
    btn.onclick = () => runModel(m);
    card.appendChild(btn);
    card.dataset.model = m.id;
    host.appendChild(card);
    const existing = state.results.get(m.id);
    if (existing) {
      st.textContent = existing.error ? 'failed' : `done in ${existing.ms} ms`;
      st.style.color = existing.error ? 'var(--bad)' : 'var(--ok)';
      if (existing.error) {
        const e = el('div', 'err', existing.error);
        card.appendChild(e);
      }
      fill.style.width = '100%';
    }
  }
}

function modelCard(id) {
  return document.querySelector(`.model[data-model="${id}"]`);
}

function setModelState(m, text, colour) {
  const card = modelCard(m.id);
  if (!card) return;
  const st = card.querySelector('.state');
  if (st) {
    st.textContent = text;
    st.style.color = colour || '';
  }
}

function setProgress(m, frac) {
  const card = modelCard(m.id);
  if (!card) return;
  const fill = card.querySelector('.bar i');
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, frac * 100)).toFixed(0)}%`;
}

/* ---------- runners ---------- */
// Every model ships. Nothing is filtered out by size, and the app decides at run time what this
// machine can take. The verdict names both numbers: what the model needs and what is here.
export function fitFor(model) {
  const m = model;
  const measured = /measured peak (\d+) MB/.exec(m.mem || '');
  const disk = /disk ([\d.]+) (GB|MB)/.exec(m.mem || '');
  const diskMB = disk ? (disk[2] === 'GB' ? Number(disk[1]) * 1024 : Number(disk[1])) : 0;
  // Peak RAM: measured where measured; otherwise the weight file plus a working set, marked as an estimate.
  const needMB = measured ? Number(measured[1]) : diskMB ? Math.round(diskMB * 2.5 + 350) : null;
  const estimated = !measured;
  // No figure is not the same as no memory: say unknown rather than "about 0 MB".
  if (needMB == null)
    return {
      verdict: 'unknown',
      needMB: null,
      haveMB: (navigator.deviceMemory || 0) * 1024,
      estimated: false,
      why: 'no memory figure recorded for this model',
    };
  const haveMB = (navigator.deviceMemory || 0) * 1024;
  const cores = navigator.hardwareConcurrency || 1;
  if (!haveMB)
    return { verdict: 'unknown', needMB, haveMB, estimated, why: 'this browser does not report memory' };
  if (needMB > haveMB * 0.75)
    return {
      verdict: 'no',
      needMB,
      haveMB,
      estimated,
      why: `needs about ${needMB} MB, this machine reports ${haveMB} MB`,
    };
  if (needMB > haveMB * 0.45)
    return {
      verdict: 'tight',
      needMB,
      haveMB,
      estimated,
      why: `about ${needMB} MB of ${haveMB} MB, and ${cores} cores`,
    };
  return { verdict: 'ok', needMB, haveMB, estimated, why: `about ${needMB} MB of ${haveMB} MB` };
}

async function runModel(model, _opts = {}) {
  if (!state.bitmap) {
    log('warn', 'choose a photo first');
    return;
  }
  if (state.running.has(model.id)) return;
  const gate = checkCanRun(model, state.preflight);
  if (!gate.ok) {
    state.results.set(model.id, { error: gate.why, ms: 0, model, blocked: true });
    setModelState(model, 'blocked', 'var(--warn)');
    log('warn', `${model.name}: ${gate.why}`);
    renderResults();
    return;
  }
  const fit = fitFor(model);
  if (fit.verdict === 'no' && !state.forceFit.has(model.id)) {
    const why = `not started: this model ${fit.why}${fit.estimated ? ' (estimated from its weight size)' : ' (measured)'}. Try anyway is on the row if you want to risk it.`;
    state.results.set(model.id, { error: why, ms: 0, model, blocked: true });
    setModelState(model, 'blocked', 'var(--warn)');
    log('warn', `${model.name}: ${why}`);
    renderResults();
    return;
  }
  state.running.add(model.id);
  refreshMascot();
  const card = modelCard(model.id);
  const btn = card && card.querySelector('button.run');
  if (btn) btn.disabled = true;
  setModelState(model, 'starting', 'var(--accent)');
  log('info', `${model.name}: start (${model.sizeLabel}, ${model.runtime})`);
  const t0 = performance.now();
  const onProgress = (p) => {
    if (p.phase === 'download') {
      const frac = p.total ? p.loaded / p.total : 0;
      setProgress(model, frac);
      setModelState(
        model,
        `downloading ${fmtBytes(p.loaded)}${p.total ? ' / ' + fmtBytes(p.total) : ''}`,
        'var(--accent)',
      );
    } else if (p.phase === 'cached') {
      setProgress(model, 0.3);
      setModelState(model, `cached ${fmtBytes(p.loaded)}, loading`, 'var(--accent)');
    } else if (p.phase === 'load') {
      setProgress(model, 0.5);
      setModelState(model, 'loading model file', 'var(--accent)');
    }
  };
  try {
    let res;
    if (model.job === 'bg' || model.job === 'matting') {
      res = await runSeg(model, state.bitmap, { bg: 'checker' }, onProgress);
    } else if (model.job === 'upscale') {
      res = await runUpscale(model, state.bitmap, onProgress);
    } else if (model.job === 'face') {
      const det =
        model.kind === 'mediapipe-face'
          ? await runMediaPipeFace(model, state.bitmap)
          : await runYunet(model, state.bitmap, onProgress);
      if (!det.dets.length) {
        // Say what the detector saw and why this photo cannot pass, instead of a bare "no face found".
        const bmp = state.bitmap;
        const where = /selftest/i.test(String(state.fileName || ''))
          ? ' The built-in self-test photo is a close-up of an ear, so this is the expected result on it, not a broken model: try a portrait.'
          : '';
        throw new Error(
          `no face found in ${bmp ? `${bmp.width}x${bmp.height}` : 'this photo'} (${det.dets.length} detections).${where}`,
        );
      }
      const crop = passportCrop(state.bitmap, det.dets[0], state.preset);
      res = { display: crop.canvas, meta: { ...crop.meta, found: det.dets.length, ...det.meta } };
    } else if (model.job === 'colour') {
      res = await runColour(model, state.bitmap, onProgress);
    } else if (model.job === 'cleanup') {
      if (!state.mask) throw new Error('paint a mask on the photo first');
      res = await runInpaint(model, state.bitmap, state.mask, onProgress);
    } else if (model.job === 'vector') {
      res = await runVector(model, state.bitmap);
    } else if (model.job === 'ocr') {
      res = await runOcr(model, state.bitmap, onProgress);
    } else {
      throw new Error(`no runner for job ${model.job}`);
    }
    const ms = Math.round(performance.now() - t0);
    state.results.set(model.id, { ...res, ms, model });
    setProgress(model, 1);
    setModelState(model, `done in ${ms} ms`, 'var(--ok)');
    log(
      'ok',
      `${model.name}: done in ${ms} ms${
        res.meta
          ? ' — ' +
            Object.entries(res.meta)
              .map(([k, v]) => `${k}=${v}`)
              .join(' ')
          : ''
      }`,
    );
  } catch (err) {
    const raw = String(err && err.message ? err.message : err);
    const code = failCode(model.job, raw);
    const msg = `${code} ${raw}`;
    const ms = Math.round(performance.now() - t0);
    state.results.set(model.id, { error: msg, ms, model });
    setModelState(model, 'failed', 'var(--bad)');
    const card2 = modelCard(model.id);
    if (card2 && !card2.querySelector('.err')) card2.appendChild(el('div', 'err', msg));
    log('err', `${model.name}: failed after ${ms} ms — ${msg}`);
  } finally {
    state.running.delete(model.id);
    const c = modelCard(model.id);
    const b = c && c.querySelector('button.run');
    if (b) b.disabled = false;
    renderResults();
    renderDetail();
    refreshMascot();
    $('#clear').disabled = state.results.size === 0;
  }
}

function refreshJobs() {
  const jobs = shownJobs();
  if (!jobs.some((j) => j.id === state.job)) state.job = jobs[0].id;
  buildTabs();
  renderPanel();
}

async function runAll() {
  const models = modelsFor(state.job).filter((m) => m.runnable !== false);
  log('info', `run all: ${models.length} runnable models in ${state.job}`);
  for (const m of models) {
    if (!state.bitmap) break;
    await runModel(m);
    await new Promise((r) => setTimeout(r, 30));
  }
  log('info', 'run all finished');
}

/* ---------- results ---------- */
// Save the result with the format and quality from Settings. The name carries the photo and the
// model, so two runs of different models on the same photo never overwrite each other.
export function saveResult(id) {
  const r = state.results.get(id);
  if (!r || !r.display) {
    log('warn', 'nothing to save: run this model first');
    return false;
  }
  const { format = 'png', quality = 0.92 } = settings.get().output || {};
  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const ext = format === 'jpeg' ? 'jpg' : format;
  const base = String(state.fileName || 'photo').replace(/\.[^.]+$/, '');
  const name = `${base}-${r.model.id}.${ext}`;
  r.display.toBlob(
    (blob) => {
      if (!blob) {
        log('warn', `could not encode ${name}`);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      log('ok', `saved ${name} (${format}, ${fmtBytes(blob.size)})`);
    },
    mime,
    format === 'png' ? undefined : Number(quality),
  );
  return true;
}

function renderResults() {
  const host = $('#results');
  host.innerHTML = '';
  const entries = [...state.results.entries()];
  if (!entries.length) {
    host.appendChild(el('p', 'muted', 'No results yet for this tab.'));
    return;
  }
  for (const [, r] of entries) {
    const tile = el('div', 'tile');
    const head = el('div', 'thead');
    head.appendChild(el('span', null, r.model.name));
    head.appendChild(el('span', 'ms', r.error ? 'failed' : `${r.ms} ms`));
    if (!r.error && r.display) {
      const save = el('button', 'save', 'Save');
      save.title = 'Save this result with the format and quality from Settings';
      save.onclick = (ev) => {
        ev.stopPropagation();
        saveResult(r.model.id);
      };
      head.appendChild(save);
    }
    tile.appendChild(head);
    const body = el('div', 'body checker');
    if (r.error) {
      body.appendChild(el('div', 'err', r.error));
    } else if (r.display) {
      const cv = r.display;
      const shown = document.createElement('canvas');
      const maxW = 560;
      const k = Math.min(1, maxW / cv.width);
      shown.width = Math.round(cv.width * k);
      shown.height = Math.round(cv.height * k);
      const sctx = shown.getContext('2d');
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(cv, 0, 0, shown.width, shown.height);
      body.appendChild(shown);
      attachLoupe(shown, () => cv);
      tile.onclick = (ev) => {
        const rect = shown.getBoundingClientRect();
        const fx = (ev.clientX - rect.left) / rect.width;
        const fy = (ev.clientY - rect.top) / rect.height;
        state.crop.x = Math.max(0, Math.min(1, fx));
        state.crop.y = Math.max(0, Math.min(1, fy));
        state.crop.touched = true;
        renderDetail();
      };
    }
    if (r.text) {
      const t = el('div', 'muted');
      t.style.font = '11px ui-monospace, monospace';
      t.style.padding = '.3rem .5rem';
      t.style.maxHeight = '84px';
      t.style.overflow = 'hidden';
      t.textContent = r.text.slice(0, 240);
      body.appendChild(t);
    }
    tile.appendChild(body);
    host.appendChild(tile);
  }
}

/* ---------- 100% detail strip ---------- */
function sourceFor(r) {
  return r.display;
}

function drawCrop(canvas, src, cx, cy, size) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#0a0c10';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const half = size / 2;
  const sx = Math.max(0, Math.min(src.width - size, cx - half));
  const sy = Math.max(0, Math.min(src.height - size, cy - half));
  ctx.drawImage(src, sx, sy, size, size, 0, 0, canvas.width, canvas.height);
}

function renderOriginalPane() {
  const host = $('#original');
  if (!host) return;
  host.innerHTML = '';
  if (!state.bitmap) {
    host.appendChild(el('p', 'muted', 'Choose a photo to inspect it at 1:1.'));
    return;
  }
  const maxW = 560;
  const k = Math.min(1, maxW / state.bitmap.width);
  const cv = document.createElement('canvas');
  cv.width = Math.round(state.bitmap.width * k);
  cv.height = Math.round(state.bitmap.height * k);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(state.bitmap, 0, 0, cv.width, cv.height);
  cv.className = 'origcanvas';
  host.appendChild(cv);
  attachLoupe(cv, () => state.bitmap);
}

function hint(text, ms = 2000) {
  let box = $('#hint');
  if (!box) {
    box = el('div', null, '');
    box.id = 'hint';
    document.body.appendChild(box);
  }
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(hint._t);
  hint._t = setTimeout(() => box.classList.remove('on'), ms);
}

// setSplit matches retouch's setSplit: opening resets the divider to the middle, closes
// before-mode, and says how to use it.
function setSplit(on) {
  setBefore(false);
  if (on) {
    viewer.splitX = 0.5;
    hint('Drag the divider to compare', 2000);
  }
  viewer.split = on;
  const btn = $('#compare-toggle');
  if (btn) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  renderSplitView();
}

function renderJobRec() {
  const box = $('#jobrec');
  if (!box) return;
  const r = state.recs && state.recs[state.job];
  box.innerHTML = '';
  if (!r || !r.pick) return;
  const line = el('div', 'recline', '');
  line.appendChild(el('b', null, 'Pick here: '));
  line.appendChild(el('span', 'pick', r.pick.name));
  line.appendChild(el('span', 'muted', ` — ${r.why}`));
  box.appendChild(line);
  if (r.runnerUp) box.appendChild(el('div', 'muted', `runner-up: ${r.runnerUp.m.name} — ${r.runnerUp.why}`));
  if (r.avoid) box.appendChild(el('div', 'muted', `avoid on this machine: ${r.avoid.m.name} — ${r.avoid.why}`));
}

function renderSplitView() {
  const host = $('#split');
  if (!host) return;
  if (!viewer.split) {
    host.innerHTML = '<p class="muted">Press Y for the split view.</p>';
    return;
  }
  const first = [...state.results.values()].find((r) => r.display);
  renderSplit(host, state.bitmap, first ? first.display : null);
}

function renderDetail() {
  const strip = $('#strip');
  strip.innerHTML = '';
  const entries = [...state.results.values()].filter((r) => r.display);
  if (!entries.length) {
    strip.appendChild(el('p', 'muted', 'Run a model to compare detail at 100%.'));
    return;
  }
  if (!state.crop.touched) {
    const face = [...state.results.values()].find((r) => r.model.job === 'face');
    if (face) {
      state.crop.x = 0.5;
      state.crop.y = 0.3;
    }
  }
  for (const r of entries) {
    const src = sourceFor(r);
    const fig = el('figure', 'crop');
    fig.style.margin = '0';
    fig.appendChild(el('figcaption', null, `${r.model.name} · ${r.ms} ms`));
    const size = Math.min(state.crop.size, Math.min(src.width, src.height));
    const cv = document.createElement('canvas');
    cv.width = Math.min(240, size);
    cv.height = Math.min(240, size);
    drawCrop(cv, src, state.crop.x * src.width, state.crop.y * src.height, size);
    fig.appendChild(cv);
    strip.appendChild(fig);
  }
}

function setCropPreset(name) {
  const faceResult = [...state.results.values()].find((r) => r.model.job === 'face');
  if (name === 'face') {
    state.crop.y = 0.35;
    state.crop.x = 0.5;
  }
  if (name === 'hair') {
    state.crop.y = 0.18;
    state.crop.x = 0.5;
  }
  if (name === 'text') {
    state.crop.y = 0.82;
    state.crop.x = 0.5;
  }
  if (name === 'centre') {
    state.crop.y = 0.5;
    state.crop.x = 0.5;
  }
  if (name === 'face' && faceResult) {
    state.crop.y = 0.3;
  }
  renderDetail();
}

/* ---------- notes ---------- */
function renderNotes() {
  const host = $('#notes');
  host.innerHTML = '';
  const models = modelsFor(state.job);
  host.appendChild(
    el(
      'h2',
      null,
      `${JOBS.find((j) => j.id === state.job).label}: every model in the research, and what each one needs`,
    ),
  );
  const table = el('table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of ['Model', 'Author', 'Licence', 'Size', 'Runtime', 'Needs', 'State here'])
    hr.appendChild(el('th', null, h));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tb = el('tbody');
  for (const m of models) {
    const tr = el('tr');
    tr.appendChild(el('td', null, m.name));
    tr.appendChild(el('td', null, m.author));
    const ltd = el('td');
    if (m.licenceUrl) {
      const a = el('a', null, m.licence);
      a.href = m.licenceUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      ltd.appendChild(a);
    } else ltd.textContent = m.licence;
    tr.appendChild(ltd);
    tr.appendChild(el('td', null, m.sizeLabel));
    tr.appendChild(el('td', null, m.runtime));
    tr.appendChild(el('td', null, NEEDS_LABEL[m.needs] || m.needs));
    const st = m.runnable === false ? `not runnable: ${m.why}` : 'runnable here';
    const td = el('td', null, st);
    if (m.runnable === false) td.style.color = 'var(--warn)';
    tr.appendChild(td);
    tb.appendChild(tr);
  }
  table.appendChild(tb);
  host.appendChild(table);
  const credit = el('p', 'muted');
  credit.style.marginTop = '.6rem';
  credit.textContent =
    'Attribution: ' +
    models
      .filter((m) => /Apache-2.0|CC BY/.test(m.licence))
      .map((m) => `${m.name} (${m.author}, ${m.licence})`)
      .join('; ') +
    '. Full list in NOTICE.md.';
  host.appendChild(credit);
}

/* ---------- cleanup mask ---------- */
function ensureMask() {
  if (!state.mask && state.bitmap) {
    const c = document.createElement('canvas');
    c.width = state.bitmap.width;
    c.height = state.bitmap.height;
    state.mask = c;
  }
  return state.mask;
}

function paintAt(clientX, clientY, canvasEl) {
  const mask = ensureMask();
  const rect = canvasEl.getBoundingClientRect();
  const x = ((clientX - rect.left) / rect.width) * mask.width;
  const y = ((clientY - rect.top) / rect.height) * mask.height;
  const ctx = mask.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, y, Math.max(12, mask.width * 0.02), 0, Math.PI * 2);
  ctx.fill();
  renderMaskPreview();
}

function renderMaskPreview() {
  const host = $('#maskeditor');
  if (!host || !state.mask) return;
  const cv = host.querySelector('canvas');
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(state.bitmap, 0, 0, cv.width, cv.height);
  ctx.globalAlpha = 0.55;
  ctx.drawImage(state.mask, 0, 0, cv.width, cv.height);
  ctx.globalAlpha = 1;
}

function buildMaskEditor() {
  const existing = $('#maskeditor');
  if (existing) existing.remove();
  if (state.job !== 'cleanup') return;
  const host = el('div', 'model');
  host.id = 'maskeditor';
  host.appendChild(el('div', 'name', 'Mask: paint over what should go'));
  const cv = document.createElement('canvas');
  const maxW = 520;
  cv.width = Math.min(maxW, state.bitmap ? state.bitmap.width : maxW);
  cv.height = state.bitmap
    ? Math.round((cv.width / state.bitmap.width) * state.bitmap.height)
    : 320;
  cv.style.cursor = 'crosshair';
  cv.style.maxWidth = '100%';
  let painting = false;
  cv.addEventListener('pointerdown', (e) => {
    painting = true;
    ensureMask();
    paintAt(e.clientX, e.clientY, cv);
  });
  cv.addEventListener('pointermove', (e) => {
    if (painting) paintAt(e.clientX, e.clientY, cv);
  });
  window.addEventListener('pointerup', () => {
    painting = false;
  });
  host.appendChild(cv);
  const reset = el('button', 'small', 'Clear mask');
  reset.onclick = () => {
    state.mask = null;
    ensureMask();
    renderMaskPreview();
  };
  host.appendChild(reset);
  const anchor = $('#models');
  anchor.parentNode.insertBefore(host, anchor);
  if (state.bitmap) renderMaskPreview();
}

/* ---------- file ---------- */
async function loadFile(file) {
  const bmp = await createImageBitmap(file);
  state.bitmap = bmp;
  state.fileName = file.name;
  state.results.clear();
  state.mask = null;
  $('#fileinfo').textContent = `${file.name} · ${bmp.width}x${bmp.height} · ${fmtBytes(file.size)}`;
  log('info', `photo loaded: ${file.name} ${bmp.width}x${bmp.height}`);
  // a downscaled copy, so a reload can bring the photo back without storing megabytes
  try {
    const cv = document.createElement('canvas');
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    cv.width = Math.round(bmp.width * k);
    cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    state.photoData = cv.toDataURL('image/jpeg', 0.85);
  } catch {
    state.photoData = null;
  }
  renderPanel();
  buildMaskEditor();
}

/* ---------- boot ---------- */
async function boot() {
  // bring back the last run before anything is drawn, so a reload does not look like a fresh start
  await restoreSession(state, log, modelById);
  buildTabs();
  renderPanel();
  $('#file').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) loadFile(f);
  });
  $('#bestfilter').addEventListener('change', (e) => {
    state.bestFilter = e.target.value;
    renderModels();
  });
  $('#bestsort').onclick = () => {
    state.bestSort = !state.bestSort;
    renderModels();
  };
  $('#runall').onclick = () => runAll();
  $('#clear').onclick = () => {
    state.results.clear();
    renderResults();
    renderDetail();
    renderNotes();
    refreshMascot();
  };
  $('#cropbtns').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-crop]');
    if (!b) return;
    [...$('#cropbtns').children].forEach((x) => x.classList.toggle('active', x === b));
    setCropPreset(b.dataset.crop);
  });
  // Key map ported from KStudio One retouch (editor.js line 4902): Y toggles the split,
  // Space taps before/after or holds to peek, \ peeks, Escape closes the split.
  let spaceAt = 0;
  let spacePrev = false;
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (typing || mod || e.altKey) return;
    if (k === ' ') {
      e.preventDefault();
      if (!e.repeat && !spaceAt) {
        spaceAt = performance.now();
        spacePrev = viewer.before;
        setBefore(!viewer.before);
      }
      return;
    }
    if (k === '\\') {
      e.preventDefault();
      setBefore(true);
      return;
    }
    if (e.repeat) return;
    if (k === 'y') {
      setSplit(!viewer.split);
      return;
    }
    if (k === 'Escape' && viewer.split) setSplit(false);
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === ' ' && spaceAt) {
      const held = performance.now() - spaceAt;
      spaceAt = 0;
      if (held >= 300) setBefore(spacePrev);
    }
    if (e.key === '\\') setBefore(false);
  });
  const zoomSel = $('#loupezoom');
  if (zoomSel)
    zoomSel.onchange = () => {
      viewer.zoom = Number(zoomSel.value);
      log('info', `loupe zoom: ${viewer.zoom}x`);
    };
  $('#logclear').onclick = () => {
    const pin = settings.get().logPin;
    const asked = globalThis.prompt ? globalThis.prompt('Four-digit PIN to clear the log') : '';
    if (!pin || String(asked || '').replace(/\D/g, '') !== String(pin)) {
      log('warn', 'clear refused: the four-digit PIN did not match');
      return;
    }
    logLines.length = 0;
    $('#loglines').innerHTML = '';
  };
  $('#logcopy').onclick = async () => {
    const text = logLines.map((l) => l.line).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      log('ok', 'log copied');
    } catch {
      log('warn', 'clipboard blocked by the browser');
    }
  };
  const { pickProviders } = await import('./engines/core.js');
  const p = await pickProviders();
  $('#backend').textContent =
    p.backend === 'webgpu'
      ? 'webgpu adapter found; wasm is the fallback'
      : 'wasm only in this browser';
  $('#backend').title = 'Each result reports the backend it actually ran on.';
  log(
    'info',
    `runtime ready: ${p.backend}; onnxruntime-web ${(await import('./engines/core.js')).ORT_VERSION}`,
  );
  log('info', `running ${VERSION} (${SEMVER})`);
  log('info', `project ${PROJECT} · bug id ${BUG_ID} · log: this session, restored after a reload`);
  setMascot('idle');
  window.__app = {
    state,
    runModel,
    saveResult,
    refreshJobs,
    runAll,
    loadFile,
    setJob: (id) => {
      state.job = id;
      state.results.clear();
      buildTabs();
      renderPanel();
      buildMaskEditor();
    },
    runId: (id) => {
      const m = modelsFor(state.job).find((x) => x.id === id);
      return runModel(m);
    },
    ids: () => modelsFor(state.job).map((m) => m.id),
    testMask: (fx = 0.5, fy = 0.55, r = 0.06) => {
      const c = ensureMask();
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(c.width * fx, c.height * fy, c.width * r, 0, Math.PI * 2);
      ctx.fill();
      return true;
    },
  };
  window.__appReady = true;
}

// Measure: a realistic run per model on a real photo, stored per machine. Load time, run time, the
// working resolution the model actually used, and a JS heap peak (the browser cannot read RSS), then
// a tier that names the number that earned it. One model can be re-run on its own.
async function loadBenchPhoto(which = 'portrait') {
  const photo = BENCH_PHOTOS[which] || BENCH_PHOTOS.portrait;
  const r = await fetch(photo.path);
  const blob = await r.blob();
  await loadFile(new File([blob], `bench-${which}.jpg`, { type: 'image/jpeg' }));
  return photo;
}

export async function measureModel(id, which = 'portrait') {
  const m = modelsFor(state.job).concat(MODELS).find((x) => x.id === id);
  if (!m) return { id, ok: false, error: 'not in the manifest' };
  const gate = checkCanRun(m, state.preflight);
  if (!gate.ok) return { id, ok: false, error: gate.why, tier: 'cannot run' };
  const photo = await loadBenchPhoto(which);
  const t0 = performance.now();
  try {
    await runModel(m, { bench: true });
    const ms = Math.round(performance.now() - t0);
    const res = state.results.get(m.id) || {};
    const meta = res.meta || {};
    const working = meta.side || (meta.working_size && meta.working_size.join('x')) || 'unknown';
    const heap = performance.memory
      ? Math.round(performance.memory.usedJSHeapSize / 1048576)
      : null;
    const tier = tierOf(ms);
    const rec = {
      id,
      ms,
      tier: tier.label,
      because: tier.because,
      working,
      photo: photo.size,
      backend: meta.backend || meta.provider || 'unknown',
      heapMB: heap,
      at: new Date().toISOString(),
      ok: true,
    };
    state.bench = mergeResult(state.hw, rec);
    log(
      'ok',
      `measured ${m.name} on ${photo.size}: ${ms} ms, working size ${working}, ${tier.label} (${tier.because})`,
    );
    return rec;
  } catch (e) {
    const rec = {
      id,
      ms: 0,
      tier: 'cannot run',
      because: String(e.message || e),
      at: new Date().toISOString(),
      ok: false,
      error: String(e.message || e),
    };
    state.bench = mergeResult(state.hw, rec);
    log('err', `measure failed for ${m.name}: ${rec.error}`);
    return rec;
  }
}

async function measureAll(only) {
  const ids = only || modelsFor(state.job).map((m) => m.id);
  for (const id of ids) await measureModel(id);
  preflightGate();
}

// Self-test hook for the desktop build: ?selftest=1&model=modnet-q8 runs one model on a bundled
// photo and puts the result on screen, so a screenshot of the window is the proof.
async function selftest() {
  const params = new URLSearchParams(location.search);
  const modelId = params.get('model') || 'mediapipe-selfie';
  const banner = document.createElement('div');
  banner.id = 'selftest';
  // The desktop layout is fixed-position (bar at top 0, grid under it), so a fixed banner
  // would sit on top of the toolbar. Publish the banner height as a CSS variable and let the
  // bar and the grid start below it: the bar keeps its own row and nothing is clipped under it.
  banner.style.cssText =
    'position:fixed;left:0;right:0;top:0;z-index:99;background:#1d3a55;color:#e8eaed;padding:8px 12px;font:13px ui-monospace,monospace';
  banner.textContent = `selftest: loading ${modelId}`;
  document.body.appendChild(banner);
  const publishBannerHeight = () => {
    document.body.style.setProperty('--selftest-h', `${banner.offsetHeight}px`);
  };
  publishBannerHeight();
  if (typeof ResizeObserver === 'function') new ResizeObserver(publishBannerHeight).observe(banner);
  window.addEventListener('resize', publishBannerHeight);
  try {
    const res = await fetch('./assets/selftest-photo.jpg');
    const blob = await res.blob();
    await loadFile(new File([blob], 'selftest-photo.jpg', { type: 'image/jpeg' }));
    // The model can live in another job: find the job that has it and switch to it,
    // otherwise a colour model would silently fall back to the background one.
    let m = modelsFor(state.job).find((x) => x.id === modelId);
    if (!m) {
      for (const j of JOBS) {
        const hit = modelsFor(j.id).find((x) => x.id === modelId);
        if (hit) {
          window.__app.setJob(j.id);
          m = hit;
          break;
        }
      }
    }
    if (!m) m = modelsFor('bg')[0];
    await runModel(m);
    const r = state.results.get(m.id);
    banner.textContent =
      r && !r.error
        ? `SELFTEST OK · ${m.name} · ${r.ms} ms · ${state.bitmap.width}x${state.bitmap.height}`
        : `SELFTEST FAILED · ${m.name} · ${r ? r.error : 'no result'}`;
    banner.style.background = r && !r.error ? '#245c40' : '#7a2b2b';
    document.title = r && !r.error ? 'SELFTEST OK' : 'SELFTEST FAILED';
  } catch (e) {
    banner.textContent = 'SELFTEST FAILED · ' + String(e.message || e);
    banner.style.background = '#7a2b2b';
    document.title = 'SELFTEST FAILED';
  }
}

async function preflightGate() {
  const pfList = $('#pf-list');
  pfList.innerHTML = '';
  const summary = $('#pf-summary');
  const cont = $('#pf-continue');
  const note = $('#pf-note');
  const params = new URLSearchParams(location.search);
  let report;
  try {
    report = await runPreflight();
  } catch (e) {
    summary.textContent = 'preflight crashed';
    summary.style.color = 'var(--bad)';
    note.textContent = String(e.message || e);
    cont.textContent = 'Continue with the failure named above';
    cont.disabled = false;
    cont.onclick = () => showLab();
    return;
  }
  state.preflight = report;
  for (const r of report.results) {
    const li = el('li', 'pf-' + r.status);
    const head = el('div', 'pfhead');
    head.appendChild(el('b', null, r.label));
    head.appendChild(el('span', 'tag', r.status));
    li.appendChild(head);
    li.appendChild(el('div', 'muted', r.detail));
    for (const p of r.problems || []) li.appendChild(el('div', 'err', p));
    pfList.appendChild(li);
  }
  // Hardware-aware advice, not just pass or warn.
  try {
    state.hw = await readHardware();
    state.backend = await probeBackends();
    state.bench = loadFor(state.hw);
    log(
      state.backend.backend === 'webgpu' ? 'ok' : 'warn',
      `backend probe: ${state.backend.backend} (${state.backend.code}) ${state.backend.detail}`,
    );
    state.recs = recommendAll(state.hw, report, state.bench);
    // the per-job line under the job list is drawn before the recommendation exists, so draw it
    // again the moment it does
    renderJobRec();
    const box = $('#pf-recs');
    if (box) {
      box.innerHTML = '';
      box.appendChild(el('h3', null, 'Recommended on this machine'));
      box.appendChild(
        el(
          'p',
          'muted',
          `${state.hw.cores} cores · ${state.hw.memMB ? state.hw.memMB + ' MB reported' : 'memory not reported'} · gpu: ${state.hw.gpu || 'none'} (${state.hw.gpuKind}) · ${state.hw.os} · ${state.hw.cpu}`,
        ),
      );
      const list = el('ul', 'reclist', '');
      for (const job of Object.keys(state.recs)) {
        const r = state.recs[job];
        if (!r.pick) {
          const li = el('li', null, '');
          li.appendChild(el('b', null, `${r.label}: `));
          li.appendChild(el('span', 'muted', r.why));
          list.appendChild(li);
          continue;
        }
        const li = el('li', null, '');
        li.appendChild(el('b', null, `${r.label}: `));
        li.appendChild(el('span', 'pick', r.pick.name));
        li.appendChild(el('span', 'muted', ` — ${r.why}`));
        if (r.runnerUp) li.appendChild(el('div', 'muted', `runner-up: ${r.runnerUp.m.name}, ${r.runnerUp.why}`));
        if (r.avoid) li.appendChild(el('div', 'muted', `avoid here: ${r.avoid.m.name}, ${r.avoid.why}`));
        list.appendChild(li);
      }
      box.appendChild(list);
      const meas = el('div', 'measbox', '');
      meas.appendChild(el('h3', null, 'Measured on this machine'));
      meas.appendChild(
        el(
          'p',
          'muted',
          state.backend
            ? `backend: ${state.backend.backend} · ${state.backend.code} · ${state.backend.detail}`
            : 'backend: not probed',
        ),
      );
      const results = Object.values(state.bench || {});
      if (!results.length) {
        meas.appendChild(
          el('p', 'muted', 'No model timed yet. Measure runs one small real pass per model and keeps the number for this machine.'),
        );
      } else {
        const ul = el('ul', 'reclist', '');
        for (const r of results) {
          const li = el('li', null, '');
          li.appendChild(el('b', null, `${r.id}: `));
          li.appendChild(
            el(
              'span',
              r.ok ? 'pick' : 'err',
              r.ok
                ? `${r.ms} ms · ${r.tier} · worked at ${r.working} · ${r.backend}${r.heapMB ? ` · heap ${r.heapMB} MB` : ''}`
                : `cannot run: ${r.error || 'unknown'}`,
            ),
          );
          const again = el('button', 'small rerun', 're-run');
          again.onclick = () => measureModel(r.id).then(() => preflightGate());
          li.appendChild(again);
          ul.appendChild(li);
        }
        meas.appendChild(ul);
      }
      const bar = el('div', 'measbar', '');
      const runBtn = el('button', 'small', 'Measure every runnable model');
      runBtn.onclick = () => measureAll();
      bar.appendChild(runBtn);
      const failed = failedIds(state.bench || {});
      if (failed.length) {
        const retry = el('button', 'small', `Retry the ${failed.length} that failed`);
        retry.onclick = () => measureAll(failed);
        bar.appendChild(retry);
      }
      meas.appendChild(bar);
      box.appendChild(meas);
    }
    const line = Object.values(state.recs)
      .filter((r) => r.pick)
      .map((r) => `${r.job}=${r.pick.id}`)
      .join(' ');
    log('info', `recommendation for this machine (${state.hw.cores} cores, ${state.hw.memMB} MB, gpu ${state.hw.gpu || 'none'}): ${line}`);
  } catch (e) {
    log('warn', `recommendation skipped: ${String(e.message || e)}`);
  }

  const pass = report.ok;
  summary.textContent = pass
    ? `pass · ${report.results.length} checks`
    : `fail · ${report.failed.length} of ${report.results.length} checks`;
  summary.style.color = pass ? 'var(--ok)' : 'var(--bad)';
  cont.disabled = false;
  cont.textContent = pass
    ? 'Continue to the lab'
    : `Continue anyway with ${report.failed.map((f) => f.label).join(', ')} failed`;
  note.textContent = pass
    ? `${report.warned.length} warning(s). No silent continue: this button is the choice.`
    : 'A failed check is named above. Continuing is your explicit choice, and the affected models stay blocked.';
  cont.onclick = () => showLab();
  if (params.has('preflight')) document.title = pass ? 'PREFLIGHT PASS' : 'PREFLIGHT FAIL';
}

globalThis.__preflightGate = () => preflightGate();
globalThis.__showLab = () => showLab();

function showLab() {
  $('#preflight').hidden = true;
  $('#tabs').hidden = false;
  $('#main').hidden = false;
  renderPanel();
}

boot().then(() => {
  globalThis.__kslCompute = settings.get().compute;
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  const themeBtn = $('#theme-toggle');
  themeBtn.appendChild(icon('monitor', 18));
  themeBtn.onclick = () => cycleTheme();
  applyTheme();
  const cmpBtn = $('#compare-toggle');
  cmpBtn.appendChild(icon('splitsquare', 18));
  cmpBtn.setAttribute('aria-pressed', 'false');
  cmpBtn.onclick = () => setSplit(!viewer.split);
  const setBtn = $('#open-settings');
  setBtn.appendChild(icon('settings', 18));
  setBtn.onclick = () => openSettings();
  const params = new URLSearchParams(location.search);
  if (settings.get().preflightOnStart || params.has('preflight')) {
    preflightGate();
  } else {
    log('warn', 'preflight at startup is switched off in settings; the lab opened without it');
    $('#preflight').hidden = true;
    showLab();
  }
  if (params.has('selftest')) selftest();
  globalThis.__kslMeasure = measureModel;
  startSession(window.__app);
  startUpdater();
  installCrashCapture();
  installVersionTaps();
});

// Crash capture: every uncaught error and rejection gets a code, a timestamp and a persisted
// record, so a crash can be read back after a restart instead of vanishing with the session.
function crashCode(seed) {
  let h = 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
  return 'KSL-CRASH-' + String(h).padStart(4, '0');
}

function recordCrash(where, message, stack) {
  const rec = {
    code: crashCode(where + message),
    at: new Date().toISOString(),
    where,
    message: String(message || 'unknown'),
    stack: String(stack || '').slice(0, 800),
    version: VERSION,
  };
  log('err', `${rec.code} ${rec.where}: ${rec.message}`);
  try {
    const all = JSON.parse(localStorage.getItem('ksl-crashes-v1') || '[]');
    all.unshift(rec);
    localStorage.setItem('ksl-crashes-v1', JSON.stringify(all.slice(0, 20)));
  } catch {
    /* storage full or blocked: the log line above still carries the code */
  }
}

function installCrashCapture() {
  window.addEventListener('error', (e) =>
    recordCrash('window.error', (e.message || 'error') + ' @ ' + (e.filename || '?') + ':' + (e.lineno || 0), e.error && e.error.stack),
  );
  window.addEventListener('unhandledrejection', (e) =>
    recordCrash('unhandledrejection', (e.reason && e.reason.message) || e.reason, e.reason && e.reason.stack),
  );
}

// Admin mode is an easter egg, as his rules ask: eight taps on the version asks for the four-digit
// PIN, and only a correct PIN opens the Developer section. Only the everyday settings stay visible
// otherwise. With no PIN stored yet, the first unlock sets one, so the section is never open by default.
function askAdminPin() {
  const stored = String(settings.get().logPin || '').replace(/\D/g, '');
  const ask = globalThis.prompt;
  if (!ask) {
    log('warn', 'admin mode refused: this window cannot ask for the PIN');
    return false;
  }
  if (!stored) {
    const made = String(ask('Set a four-digit PIN for admin mode') || '').replace(/\D/g, '');
    if (made.length !== 4) {
      log('warn', 'admin mode refused: a four-digit PIN was not set');
      hint('Admin mode needs a four-digit PIN. Nothing was opened.', 2600);
      return false;
    }
    settings.set({ logPin: made });
    log('ok', 'admin PIN set; it also guards Clear on the log');
    return true;
  }
  const asked = String(ask('Four-digit PIN for admin mode') || '').replace(/\D/g, '');
  if (asked !== stored) {
    log('warn', 'admin mode refused: the four-digit PIN did not match');
    hint('Admin mode refused: wrong PIN.', 2200);
    return false;
  }
  return true;
}

function installVersionTaps() {
  const btn = $('#version');
  if (!btn) return;
  let taps = 0;
  let last = 0;
  btn.onclick = () => {
    const now = Date.now();
    taps = now - last < 1200 ? taps + 1 : 1;
    last = now;
    if (taps >= 8) {
      taps = 0;
      if (!askAdminPin()) return;
      globalThis.__kslAdminPrompt = true;
      log('warn', 'admin mode requested: eight taps on the version');
      hint('Admin mode: open Settings, a Developer section is waiting', 2600);
      openSettings();
    }
  };
}
