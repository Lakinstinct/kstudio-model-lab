// Keeps a run across a reload. A reload used to throw away the photo, every result and the log,
// with no record that anything had been running. This stores the photo, the results and the log
// tail, and if a run was in flight when the window went away it says so when the window comes back.
import { logSink } from './engines/core.js';

const KEY = 'ksl-session-v1';
const MAX_PHOTO_CHARS = 3.2e6; // about 2.4 MB of image; bigger photos are kept as a note only
const MAX_RESULT_CHARS = 1.2e6;
const MAX_LOG_LINES = 200;

let app = null;
let writing = false;

function store(state, extra = {}) {
  const out = {
    at: new Date().toISOString(),
    job: state.job,
    fileName: state.fileName || null,
    photo: null,
    results: [],
    log: [],
    running: [...state.running],
    ...extra,
  };
  if (state.photoData && state.photoData.length < MAX_PHOTO_CHARS) out.photo = state.photoData;
  for (const [id, r] of state.results) {
    const entry = { id, ms: r.ms, error: r.error || null, name: r.model && r.model.name };
    if (r.display && r.display.toDataURL) {
      const png = r.display.toDataURL('image/png');
      if (png.length < MAX_RESULT_CHARS) entry.png = png;
    }
    out.results.push(entry);
  }
  const lines = globalThis.__logLines || [];
  out.log = lines.slice(-MAX_LOG_LINES).map((l) => l.line);
  try {
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch {
    // quota: drop the pictures, keep the facts, and say so once
    out.photo = null;
    for (const r of out.results) delete r.png;
    try {
      localStorage.setItem(KEY, JSON.stringify(out));
    } catch {
      /* give up quietly; the log already has the run */
    }
  }
}

function loadRaw() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

function imgFrom(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

// Put the saved run back into the app before anything is rendered.
export async function restoreSession(state, log, findModel) {
  const s = loadRaw();
  if (!s) return null;
  const back = { photo: false, results: 0, log: 0, interrupted: false };
  if (s.job) state.job = s.job;
  if (s.fileName) state.fileName = s.fileName;
  if (s.photo) {
    const img = await imgFrom(s.photo);
    if (img) {
      const bmp = await createImageBitmap(img);
      state.bitmap = bmp;
      back.photo = true;
      const info = document.querySelector('#fileinfo');
      if (info) info.textContent = `${s.fileName || 'photo'} · ${bmp.width}x${bmp.height} · restored`;
      log('info', `restored the photo from the last session: ${s.fileName || 'unnamed'}`);
    }
  }
  for (const r of s.results || []) {
    const model = findModel ? findModel(r.id) : null;
    if (!model) continue;
    const entry = { model, ms: r.ms || 0, error: r.error || null };
    if (r.png) {
      const img = await imgFrom(r.png);
      if (img) {
        const cv = document.createElement('canvas');
        cv.width = img.width;
        cv.height = img.height;
        cv.getContext('2d').drawImage(img, 0, 0);
        entry.display = cv;
      }
    }
    state.results.set(r.id, entry);
    back.results++;
  }
  if ((s.log || []).length) {
    log('info', `log continues from the previous session (${s.log.length} lines, saved ${s.at})`);
  }
  for (const line of s.log || []) {
    const m = /^\d\d:\d\d:\d\d\s+(\w+)\s+(.*)$/.exec(line);
    if (m) logSink.fn(m[1].toLowerCase(), m[2]);
    back.log++;
  }
  if ((s.running || []).length) {
    back.interrupted = true;
    log(
      'warn',
      `interrupted run restored: ${s.running.join(', ')} was still running when the window closed at ${s.at}. Nothing was saved from it; run it again.`,
    );
  }
  if (back.results) log('info', `restored ${back.results} result(s) from the last session`);
  return back;
}

export function startSession(application) {
  app = application;
  const state = app.state;
  // the photo, as soon as one is loaded, so a reload can bring it back
  const wrapLoad = app.loadFile;
  if (wrapLoad) {
    app.loadFile = async (file) => {
      const r = await wrapLoad(file);
      try {
        const bmp = state.bitmap;
        if (bmp) {
          const cv = document.createElement('canvas');
          const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
          cv.width = Math.round(bmp.width * k);
          cv.height = Math.round(bmp.height * k);
          cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
          state.photoData = cv.toDataURL('image/jpeg', 0.85);
        }
      } catch {
        state.photoData = null;
      }
      store(state);
      return r;
    };
  }
  const save = () => {
    if (writing) return;
    writing = true;
    try {
      store(state);
    } finally {
      writing = false;
    }
  };
  // results change through the render loop; a light poll keeps this out of app.js
  setInterval(save, 2000);
  globalThis.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
  // a run in flight is recorded the moment it starts and cleared when it ends
  const wrapRun = app.runModel;
  if (wrapRun) {
    app.runModel = async (model, opts) => {
      state.running.add(model.id);
      save();
      try {
        return await wrapRun(model, opts);
      } finally {
        state.running.delete(model.id);
        save();
      }
    };
  }
}

export function clearSession() {
  localStorage.removeItem(KEY);
}
