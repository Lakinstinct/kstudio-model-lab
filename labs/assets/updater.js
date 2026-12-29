// The app's own updater, on Tauri's official plugin. It checks when the window opens, when the
// window regains focus, and every fifteen minutes as a safety net. A newer version offers Now or
// Later; Later is applied when the app is idle. Nothing is installed without the signature in the
// manifest matching the public key baked into the app.
import { VERSION } from './version.js';
import { settings } from './settings.js';
import { logSink } from './engines/core.js';

const log = (level, msg) => logSink.fn(level, msg);

const FIFTEEN_MIN = 15 * 60 * 1000;
let pending = null;
let busy = false;

// The window has no bundler, so the plugin's JS package is not loaded. Tauri's own IPC is the
// documented surface underneath it: check, then download_and_install by rid. That is what the
// package does, verbatim (plugin-updater dist-js: 'plugin:updater|check' and
// 'plugin:updater|download_and_install').
function core() {
  return globalThis.__TAURI__ && globalThis.__TAURI__.core;
}

function tauriUpdater() {
  return core();
}

async function remoteCheck() {
  const c = core();
  if (!c || typeof c.invoke !== 'function') return null;
  const md = await c.invoke('plugin:updater|check', {});
  return md ? { version: md.version, body: md.body, rid: md.rid } : null;
}

async function remoteInstall(update) {
  const c = core();
  const Channel = c.Channel;
  const onEvent = typeof Channel === 'function' ? new Channel() : undefined;
  if (onEvent) onEvent.onmessage = (e) => log('info', `update: ${e.event}${e.data && e.data.chunkLength ? ` ${e.data.chunkLength} bytes` : ''}`);
  await c.invoke('plugin:updater|download_and_install', { rid: update.rid, onEvent });
}

function bar() {
  let el = document.getElementById('updbar');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'updbar';
  el.className = 'updbar';
  el.hidden = true;
  document.body.appendChild(el);
  return el;
}

function show(text, actions) {
  const el = bar();
  el.textContent = '';
  const msg = document.createElement('span');
  msg.textContent = text;
  el.appendChild(msg);
  for (const [label, fn] of actions) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    el.appendChild(b);
  }
  el.hidden = false;
}

function hide() {
  const el = bar();
  if (el) el.hidden = true;
}

async function apply(update) {
  if (busy) return;
  busy = true;
  show(`installing ${update.version}…`, []);
  try {
    // The plugin downloads, verifies the signature against the baked-in public key, runs the
    // installer, and restarts the app. Saved work is untouched: nothing here writes user data.
    await remoteInstall(update);
  } catch (e) {
    busy = false;
    show(`update failed: ${String(e.message || e)}`, [['Dismiss', hide]]);
  }
}

async function check(why) {
  const api = tauriUpdater();
  if (!api) {
    // In a browser there is nothing to update; in the app this means the window was built
    // without the Tauri bridge, which is worth saying out loud rather than failing silently.
    if (why !== 'manual') log('warn', 'update check skipped: no Tauri updater in this window');
    return;
  }
  try {
    const update = await remoteCheck();
    log('info', update ? `update available: ${update.version}` : `update check: up to date (${VERSION})`);
    if (!update) {
      if (why === 'manual') show(`up to date (${VERSION})`, [['Dismiss', hide]]);
      return;
    }
    pending = update;
    // A test build can say autoupdate=1 so the proof exercises the whole path without a click.
    // Production never sets it: a person gets Now or Later.
    if (new URLSearchParams(location.search).has('autoupdate')) {
      log('warn', `auto-update: applying ${update.version} (test build)`);
      apply(update);
      return;
    }
    const notes = update.body ? ` — ${String(update.body).slice(0, 120)}` : '';
    show(`${VERSION} → ${update.version}${notes}`, [
      ['Now', () => apply(update)],
      [
        'Later',
        () => {
          settings.set({ updateLaterAt: new Date().toISOString() });
          hide();
        },
      ],
    ]);
  } catch (e) {
    log('warn', `update check failed: ${String(e.message || e)}`);
    if (why === 'manual') show(`could not check: ${String(e.message || e)}`, [['Dismiss', hide]]);
  }
}

function applyWhenIdle() {
  const later = settings.get().updateLaterAt;
  if (!later || !pending) return;
  // idle means: no model running and the window is not focused on work
  const running = document.querySelectorAll('#models button.run:disabled').length > 0;
  if (!running) apply(pending);
}

export function startUpdater() {
  if (!tauriUpdater()) return;
  check('open');
  globalThis.addEventListener('focus', () => check('focus'));
  setInterval(() => {
    check('timer');
    applyWhenIdle();
  }, FIFTEEN_MIN);
  setInterval(applyWhenIdle, 30 * 1000);
}

export { check as checkForUpdate };
// reachable from a test build's console and from the CI proof
globalThis.__kslUpdater = { check, get pending() { return pending; } };
