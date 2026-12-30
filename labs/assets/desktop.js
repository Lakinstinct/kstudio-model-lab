// Desktop mode only. The web page loads index.html and never this file.
// It shapes the existing app (assets/app.js) into the desktop layout: job counts on the
// left, one Run that acts on the row you picked, a filterable log on the right, and the
// real cache path in the title bar. It adds no behaviour of its own beyond that.

const $ = (s) => document.querySelector(s);

function isTauri() {
  return Boolean(globalThis.__TAURI_INTERNALS__ || globalThis.__TAURI__);
}

/* ---------- job counts ---------- */
// The tabs are built by app.js; read the manifest to count what each job holds.
async function paintJobCounts() {
  const { JOBS, modelsFor } = await import('./engines/models.js');
  const counts = new Map(JOBS.map((j) => [j.id, modelsFor(j.id).length]));
  // The tabs carry no job id, and app.js rebuilds them on every tab click, so the
  // count is painted by position in JOBS, on every rebuild.
  const paint = () => {
    const tabs = document.querySelectorAll('#tabs button');
    if (!tabs.length) return false;
    JOBS.forEach((job, i) => {
      const t = tabs[i];
      if (!t) return;
      let c = t.querySelector('.dtcount');
      if (!c) {
        c = document.createElement('span');
        c.className = 'dtcount';
        c.setAttribute('aria-hidden', 'true');
        t.appendChild(document.createTextNode(' '));
        t.appendChild(c);
      }
      const n = counts.get(job.id) ?? 0;
      c.textContent = String(n);
      // the label a screen reader reads stays the job name; the count is decoration
      t.setAttribute('aria-label', `${job.label}, ${n} models`);
    });
    return true;
  };
  paint();
  const nav = $('#tabs');
  new MutationObserver(paint).observe(nav, { childList: true });
}

/* ---------- filters as chips ---------- */
function wireChips() {
  const sel = $('#bestfilter');
  const why = {
    all: 'every model in this job',
    portrait: 'models that keep one person against a plain background',
    group: 'models that keep several people',
    'real scene': 'models that keep the subject when the background is busy',
    product: 'models that keep an object and its edges',
  };
  for (const chip of document.querySelectorAll('#dtfilters .chip')) {
    chip.title = `show only: ${why[chip.dataset.best] || chip.dataset.best}`;
  }
  for (const chip of document.querySelectorAll('#dtfilters .chip')) {
    chip.onclick = () => {
      for (const c of document.querySelectorAll('#dtfilters .chip')) c.classList.toggle('on', c === chip);
      sel.value = chip.dataset.best;
      sel.dispatchEvent(new Event('change'));
    };
  }
}

/* ---------- row selection and the one Run ---------- */
let picked = null;

// Run detail shows the facts for the row you picked: name, licence, size, format, what
// it is best for, and this machine's verdict. The row itself stays one line.
function paintFacts(row) {
  const host = $('#detail');
  if (!host) return;
  let box = host.querySelector('.dtfactbox');
  if (!box) {
    box = document.createElement('div');
    box.className = 'dtfactbox';
    host.prepend(box);
  }
  box.textContent = '';
  if (!row) return;
  const name = row.querySelector('.name');
  const facts = [...row.querySelectorAll('.facts .tag')].map((t) => t.textContent);
  const best = row.querySelector('.best');
  const fit = row.querySelector('.fit');
  const run = row.querySelector('button.run');
  const add = (cls, text) => {
    if (!text) return;
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    box.appendChild(s);
  };
  add('dtfactname', name ? name.textContent : '');
  facts.forEach((f) => add('dtfact', f));
  add('dtfactbest', best ? best.textContent : '');
  add('dtfactfit', fit ? fit.textContent : '');
  if (run) {
    const b = document.createElement('button');
    b.className = 'run dtbtn';
    b.textContent = 'Run';
    b.onclick = () => run.click();
    box.appendChild(b);
    const save = document.createElement('button');
    save.className = 'dtbtn';
    save.textContent = 'Save';
    save.title = 'Save this result with the format and quality from Settings';
    save.onclick = () => {
      const id = row.dataset.model;
      if (id && globalThis.__app && globalThis.__app.saveResult) globalThis.__app.saveResult(id);
    };
    box.appendChild(save);
  }
}

function wireRows() {
  const models = $('#models');
  models.addEventListener('click', (e) => {
    const row = e.target.closest('.model');
    if (!row || e.target.closest('button')) return;
    for (const r of models.querySelectorAll('.model')) r.classList.toggle('sel', r === row);
    picked = row;
    paintFacts(row);
    const run = $('#dtrun');
    run.disabled = !row.querySelector('button.run');
    run.textContent = 'Run';
  });
  // the list is rebuilt on every tab change and filter change
  new MutationObserver(() => {
    if (picked && !document.contains(picked)) {
      picked = null;
      paintFacts(null);
      $('#dtrun').disabled = true;
    }
  }).observe(models, { childList: true });
  $('#dtrun').onclick = () => {
    if (!picked) return;
    const b = picked.querySelector('button.run');
    if (b) b.click();
  };
}

/* ---------- log: filter, follow ---------- */
function wireLog() {
  const lines = $('#loglines');
  const filter = $('#dtlogfilter');
  const follow = $('#dtfollow');
  filter.oninput = () => {
    const q = filter.value.trim().toLowerCase();
    for (const li of lines.children) li.hidden = Boolean(q) && !li.textContent.toLowerCase().includes(q);
  };
  // app.js scrolls the list to the bottom on every line; undo that when follow is off.
  const keepStill = () => {
    if (!follow.checked) return;
    lines.scrollTop = lines.scrollHeight;
  };
  new MutationObserver(() => {
    if (!follow.checked) return;
    keepStill();
  }).observe(lines, { childList: true });
  lines.addEventListener('scroll', () => {
    if (lines.scrollTop + lines.clientHeight < lines.scrollHeight - 24) follow.checked = false;
  });
}

/* ---------- the path in the bar ---------- */
function wirePath() {
  const p = $('#dtpath');
  if (isTauri()) {
    p.textContent = 'models: %APPDATA%\\dev.kstudio.labs\\models';
    p.title = 'Model weights are cached here; the app runs offline once a model has downloaded.';
  } else {
    p.textContent = 'cache: browser';
    p.title = 'This build is running in a browser, so weights live in the browser cache.';
  }
}

/* ---------- start ---------- */
paintJobCounts();
wireChips();
wireRows();
wireLog();
wirePath();
$('#preflight').hidden = false;
