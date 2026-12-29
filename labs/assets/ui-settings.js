import { VERSION, SEMVER, UPDATE_MANIFEST } from './version.js';
// Settings panel and the three-state theme toggle. Lucide icon paths are inlined so the app
// works offline; Lucide is ISC licensed.
import { settings } from './settings.js';
import { log, pickProviders } from './engines/core.js';
import { MODELS, JOBS, withMeta } from './engines/models.js';
import { runPreflight } from './engines/preflight.js';

const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.7H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 12a9 9 0 0 1-15 6.7L3 16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 8h.01"/>',
  splitsquare:
    '<path d="M8 19H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3M16 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M12 4v16"/>',
};

export function icon(name, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

const ORDER = ['system', 'light', 'dark'];
const LABEL = { system: 'System', light: 'Light', dark: 'Dark' };

export function applyTheme() {
  const tb = document.getElementById('theme-toggle');
  if (tb) {
    tb.classList.add('spin');
    setTimeout(() => tb.classList.remove('spin'), 360);
  }
  const mode = settings.get().theme;
  const dark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.innerHTML = '';
    btn.appendChild(icon(mode === 'light' ? 'sun' : mode === 'dark' ? 'moon' : 'monitor', 18));
    btn.title = `Theme: ${LABEL[mode]} (click for ${LABEL[ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]]})`;
    btn.setAttribute('aria-label', `Theme ${LABEL[mode]}`);
  }
}

export function cycleTheme() {
  const mode = settings.get().theme;
  const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
  settings.set({ theme: next });
  applyTheme();
  log('info', `theme: ${LABEL[next]}`);
}

function pinInput() {
  const wrap = document.createElement('span');
  const inp = document.createElement('input');
  inp.type = 'password';
  inp.inputMode = 'numeric';
  inp.maxLength = 4;
  inp.placeholder = '----';
  inp.className = 'pininput';
  inp.value = settings.get().logPin || '';
  inp.onchange = () => {
    const v = String(inp.value || '').replace(/\D/g, '').slice(0, 4);
    inp.value = v;
    settings.set({ logPin: v });
  };
  wrap.appendChild(inp);
  return wrap;
}

function row(labelText, control, hint) {
  const wrap = document.createElement('div');
  wrap.className = 'setrow';
  const left = document.createElement('div');
  left.appendChild(
    Object.assign(document.createElement('div'), { className: 'setlabel', textContent: labelText }),
  );
  if (hint)
    left.appendChild(
      Object.assign(document.createElement('div'), { className: 'muted', textContent: hint }),
    );
  wrap.appendChild(left);
  const right = document.createElement('div');
  right.className = 'setctl';
  right.appendChild(control);
  wrap.appendChild(right);
  return wrap;
}

function section(title, iconName) {
  const s = document.createElement('section');
  s.className = 'setsection';
  const h = document.createElement('h3');
  h.appendChild(icon(iconName, 16));
  h.appendChild(document.createTextNode(title));
  s.appendChild(h);
  return s;
}

function select(options, value, onChange) {
  const sel = document.createElement('select');
  for (const [v, t] of options) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = t;
    if (v === value) o.selected = true;
    sel.appendChild(o);
  }
  sel.onchange = () => onChange(sel.value);
  return sel;
}

function button(text, onClick, iconName) {
  const b = document.createElement('button');
  b.className = 'small';
  if (iconName) b.appendChild(icon(iconName, 14));
  b.appendChild(document.createTextNode(text));
  b.onclick = onClick;
  return b;
}

export async function openSettings() {
  const host = document.getElementById('settings-panel');
  host.innerHTML = '';
  const s = settings.get();
  const close = document.createElement('button');
  close.className = 'small';
  close.textContent = 'Close';
  close.onclick = () => host.close();
  const head = document.createElement('div');
  head.className = 'sethead';
  const title = document.createElement('h2');
  title.appendChild(icon('settings', 18));
  title.appendChild(document.createTextNode('Settings'));
  head.appendChild(title);
  head.appendChild(close);
  host.appendChild(head);

  // 1. Appearance
  const appear = section('Appearance', 'sun');
  const themeBtn = document.createElement('button');
  themeBtn.className = 'small';
  themeBtn.appendChild(
    icon(s.theme === 'light' ? 'sun' : s.theme === 'dark' ? 'moon' : 'monitor', 16),
  );
  themeBtn.appendChild(document.createTextNode(LABEL[s.theme]));
  themeBtn.onclick = () => {
    cycleTheme();
    openSettings();
  };
  appear.appendChild(
    row('Theme', themeBtn, 'One toggle, three states: Light, Dark, System. System follows the OS.'),
  );
  host.appendChild(appear);

  // 2. Models
  const models = section('Models', 'check');
  models.appendChild(
    Object.assign(document.createElement('p'), {
      className: 'muted',
      textContent:
        'Non-commercial and gated rows start off. Switching one on states what its licence allows.',
    }),
  );
  const list = document.createElement('div');
  list.className = 'setmodels';
  for (const raw of MODELS) {
    const m = withMeta(raw);
    if (m.kind === 'paid') continue;
    const defaultOn = m.needs === 'open';
    const on = settings.modelEnabled(m.id, defaultOn);
    const line = document.createElement('label');
    line.className = 'setmodel';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = on;
    cb.disabled = m.needs === 'gated';
    cb.onchange = () => {
      settings.setModelEnabled(m.id, cb.checked);
      log('info', `model ${m.id}: ${cb.checked ? 'enabled' : 'disabled'} by settings`);
      openSettings();
    };
    line.appendChild(cb);
    line.appendChild(Object.assign(document.createElement('span'), { textContent: m.name }));
    line.appendChild(
      Object.assign(document.createElement('span'), { className: 'tag', textContent: m.needs }),
    );
    if (m.needs === 'nc')
      line.appendChild(
        Object.assign(document.createElement('span'), {
          className: 'err',
          textContent: `${m.licence}: test only, never in anything that ships`,
        }),
      );
    if (m.needs === 'gated')
      line.appendChild(
        Object.assign(document.createElement('span'), {
          className: 'err',
          textContent: 'gated: needs an access grant, so it cannot be switched on here',
        }),
      );
    list.appendChild(line);
  }
  models.appendChild(list);
  host.appendChild(models);

  // 3. Cache
  const cacheSec = section('Cache', 'trash');
  const cacheInfo = document.createElement('div');
  cacheInfo.className = 'muted';
  cacheInfo.textContent = 'reading cache…';
  cacheSec.appendChild(
    row(
      'Stored models',
      cacheInfo,
      'Model weights only. Photos and outputs are never stored in the model cache.',
    ),
  );
  const cacheBtns = document.createElement('div');
  cacheBtns.className = 'setctl';
  cacheBtns.appendChild(
    button(
      'Clear model cache',
      async () => {
        const n = await clearModelCache();
        cacheInfo.textContent = `cleared ${n} files. Photos and outputs untouched.`;
        log('warn', `cache cleared: ${n} model files removed`);
      },
      'trash',
    ),
  );
  cacheSec.appendChild(cacheBtns);
  host.appendChild(cacheSec);
  refreshCacheInfo(cacheInfo);

  // 4. Compute
  const compute = section('Compute', 'refresh');
  const detected = document.createElement('div');
  detected.className = 'muted';
  detected.textContent = 'detecting…';
  compute.appendChild(
    row('Detected', detected, 'What this machine actually reports, not what it supports.'),
  );
  compute.appendChild(
    row(
      'Use',
      select(
        [
          ['auto', 'Automatic'],
          ['gpu', 'Force GPU'],
          ['wasm', 'Force wasm (CPU)'],
        ],
        s.compute,
        (v) => {
          settings.set({ compute: v });
          log('info', `compute: ${v}`);
        },
      ),
      'Automatic picks GPU only when the adapter is real, never a software one.',
    ),
  );
  host.appendChild(compute);
  pickProviders().then((p) => {
    detected.textContent = `${p.backend} · ${navigator.hardwareConcurrency || '?'} cores · ${navigator.deviceMemory ? navigator.deviceMemory + ' GB reported' : 'memory not reported'}`;
  });

  // 5. Output
  const out = section('Output', 'download');
  out.appendChild(
    row(
      'Format',
      select(
        [
          ['png', 'PNG (lossless)'],
          ['jpeg', 'JPEG'],
          ['webp', 'WebP'],
        ],
        s.output.format,
        (v) => settings.set({ output: { ...settings.get().output, format: v } }),
      ),
      'Used when you press Save on a result.',
    ),
  );
  const q = document.createElement('input');
  q.type = 'range';
  q.min = '0.5';
  q.max = '1';
  q.step = '0.01';
  q.value = String(s.output.quality);
  q.oninput = () =>
    settings.set({ output: { ...settings.get().output, quality: Number(q.value) } });
  out.appendChild(row('Quality', q, 'JPEG and WebP only. PNG ignores it.'));
  out.appendChild(
    row(
      'Folder',
      Object.assign(document.createElement('span'), {
        className: 'muted',
        textContent: 'your Downloads folder',
      }),
      'Save puts the file in your Downloads folder. Neither a browser nor the app window can be given a path from here, so this is not a setting you can change.',
    ),
  );
  host.appendChild(out);

  // 6. Preflight
  const pf = section('Preflight', 'check');
  const pfToggle = document.createElement('input');
  pfToggle.type = 'checkbox';
  pfToggle.checked = s.preflightOnStart;
  pfToggle.onchange = () => {
    settings.set({ preflightOnStart: pfToggle.checked });
    log('warn', `preflight at startup: ${pfToggle.checked ? 'on' : 'off'}`);
  };
  pf.appendChild(
    row('Run at startup', pfToggle, 'Turning it off is recorded in the log every start.'),
  );
  const pfResult = document.createElement('div');
  pfResult.className = 'muted';
  pf.appendChild(
    button(
      'Run preflight now',
      async () => {
        pfResult.textContent = 'running…';
        const r = await runPreflight();
        pfResult.textContent = r.ok
          ? `pass · ${r.results.length} checks`
          : `fail · ${r.failed.map((f) => f.label).join(', ')}`;
      },
      'refresh',
    ),
  );
  pf.appendChild(pfResult);
  host.appendChild(pf);

  // 7. Logs
  const logs = section('Logs', 'file');
  logs.appendChild(
    row(
      'Level',
      select(
        [
          ['info', 'Info'],
          ['warn', 'Warnings'],
          ['error', 'Errors'],
        ],
        s.logLevel,
        (v) => settings.set({ logLevel: v }),
      ),
      'Filters what the log panel shows. Nothing is dropped from the exported file.',
    ),
  );
  logs.appendChild(
    row(
      'Clear PIN',
      pinInput(),
      'Clearing the log asks for this four-digit PIN. Without it the Clear button refuses.',
    ),
  );
  const bugId = () => {
    try {
      return sessionStorage.getItem('ksl-bug-id') || 'KSL-unknown';
    } catch {
      return 'KSL-unknown';
    }
  };
  logs.appendChild(
    button(
      'Report a bug',
      async () => {
        const id = bugId();
        const header = [
          `bug id: ${id}`,
          `project: KStudio Labs`,
          `version: ${VERSION} (${SEMVER})`,
          `when: ${new Date().toISOString()}`,
          'what happened: ',
          '',
          '--- log ---',
        ];
        const body = header.concat((globalThis.__logLines || []).map((l) => l.line)).join('\n');
        try {
          await navigator.clipboard.writeText(body);
          updOut.textContent = '';
          logs.querySelector('.bugstate')?.remove();
          const note = document.createElement('div');
          note.className = 'muted bugstate';
          note.textContent = `copied a bug report for ${id} — paste it into the report`;
          logs.appendChild(note);
        } catch {
          const note = document.createElement('div');
          note.className = 'muted bugstate';
          note.textContent = `clipboard blocked; the bug id is ${id}`;
          logs.appendChild(note);
        }
      },
      'bug',
    ),
  );
  logs.appendChild(
    button(
      'Mail a copy',
      () => {
        const lines = (globalThis.__logLines || []).map((l) => l.line).join('\n');
        const subject = encodeURIComponent(`KStudio Labs ${VERSION} log · ${bugId()}`);
        const body = encodeURIComponent(lines.slice(0, 1800));
        location.href = `mailto:?subject=${subject}&body=${body}`;
      },
      'file',
    ),
  );
  const crashes = JSON.parse(localStorage.getItem('ksl-crashes-v1') || '[]');
  logs.appendChild(
    row(
      'Crash records',
      Object.assign(document.createElement('span'), {
        className: 'muted',
        textContent: crashes.length ? `${crashes.length} stored, newest ${crashes[0].code}` : 'none',
      }),
      'Every uncaught error gets a KSL-CRASH code, a timestamp and a stored record.',
    ),
  );
  logs.appendChild(
    button(
      'Export log',
      () => {
        const lines = (globalThis.__logLines || []).map((l) => l.line).join('\n');
        const blob = new Blob([lines], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'kstudio-labs-log.txt';
        a.click();
      },
      'download',
    ),
  );
  host.appendChild(logs);

  // 8a. Developer, only after the eight-tap easter egg
  if (globalThis.__kslAdminPrompt) {
    const dev = section('Developer', 'check');
    dev.appendChild(
      row(
        'Admin mode',
        Object.assign(document.createElement('span'), { className: 'muted', textContent: 'unlocked by eight taps on the version' }),
        'Everyday settings stay visible; this section is the rest.',
      ),
    );
    dev.appendChild(
      button('Clear stored crash records', () => {
        localStorage.removeItem('ksl-crashes-v1');
        openSettings();
      }, 'trash'),
    );
    host.appendChild(dev);
  }

  // 8. Updates
  const upd = section('Updates', 'refresh');
  const ver = document.createElement('div');
  ver.className = 'muted';
  ver.textContent = `current: ${VERSION}`;
  upd.appendChild(row('Version', ver, 'The desktop build reports the installer version.'));
  const updOut = document.createElement('div');
  updOut.className = 'muted';
  upd.appendChild(
    button(
      'Check now',
      async () => {
        updOut.textContent = 'checking…';
        // The same source the app's own updater reads: the published manifest, compared with the
        // version this build reports, never a hard-coded number.
        try {
          const r = await fetch(UPDATE_MANIFEST, { cache: 'no-store' });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          const target = j && j.version ? String(j.version) : '';
          if (!target) throw new Error('manifest has no version');
          const newer = compareSemver(target, SEMVER) > 0;
          const plate = j.platforms && j.platforms['windows-x86_64'];
          updOut.textContent = newer
            ? `newer version published: ${target}${plate && plate.size ? ` · ${(plate.size / 1048576).toFixed(1)} MB` : ''}${plate && plate.sha256 ? ` · sha256 ${plate.sha256.slice(0, 16)}…` : ''}`
            : `up to date (${VERSION})`;
        } catch (e) {
          updOut.textContent = `could not read the update manifest (${String(e.message || e)})`;
        }
      },
      'refresh',
    ),
  );
  upd.appendChild(updOut);
  host.appendChild(upd);

  // 8b. Modules: every job can be hidden without touching the others. Nothing is uninstalled and
  // nothing is deleted; a hidden module simply stops appearing in the jobs list and in Run all.
  const mods = section('Modules', 'check');
  mods.appendChild(
    row(
      'Show these',
      Object.assign(document.createElement('span'), {
        className: 'muted',
        textContent: 'unticked modules are hidden from the jobs list',
      }),
      'Hiding a module keeps its models in the manifest and keeps its results; it only stops it being shown and run.',
    ),
  );
  const modState = () => settings.get().modules || {};
  for (const job of JOBS) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = modState()[job.id] !== false;
    cb.onchange = () => {
      const next = { ...modState(), [job.id]: cb.checked };
      const shown = JOBS.filter((j) => next[j.id] !== false);
      if (!shown.length) {
        cb.checked = true;
        return;
      }
      settings.set({ modules: next });
      log('info', `${job.label}: ${cb.checked ? 'shown' : 'hidden'}`);
      globalThis.__app?.refreshJobs?.();
    };
    mods.appendChild(row(job.label, cb, job.note));
  }
  host.appendChild(mods);

  // 9. About
  const about = section('About', 'info');
  about.appendChild(
    row('Version', Object.assign(document.createElement('span'), { textContent: VERSION })),
  );
  about.appendChild(
    row('Build', Object.assign(document.createElement('span'), { textContent: SEMVER })),
  );
  const licLink = document.createElement('a');
  licLink.href = './NOTICE.md';
  licLink.target = '_blank';
  licLink.rel = 'noopener noreferrer';
  licLink.textContent = 'NOTICE.md';
  const licSet = document.createElement('a');
  licSet.href = './licences/';
  licSet.textContent = 'licences/';
  const links = document.createElement('div');
  links.appendChild(licLink);
  links.appendChild(document.createTextNode(' · '));
  links.appendChild(licSet);
  about.appendChild(row('Licence set', links, 'Every model with its author, source and terms.'));
  host.appendChild(about);

  if (!host.open) host.showModal();
}

async function clearModelCache() {
  try {
    const cache = await caches.open('ksl-models-v1');
    const keys = await cache.keys();
    for (const k of keys) await cache.delete(k);
    return keys.length;
  } catch {
    return 0;
  }
}

async function refreshCacheInfo(node) {
  try {
    const cache = await caches.open('ksl-models-v1');
    const keys = await cache.keys();
    let bytes = 0;
    for (const k of keys) {
      const res = await cache.match(k);
      if (res) bytes += (await res.arrayBuffer()).byteLength;
    }
    node.textContent = `${keys.length} model files, ${(bytes / 1048576).toFixed(1)} MB`;
  } catch {
    node.textContent = 'cache not available in this browser';
  }
}

// 1.0.1 > 1.0.0, compared part by part so a manifest can never be read as newer by string order.
function compareSemver(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}
