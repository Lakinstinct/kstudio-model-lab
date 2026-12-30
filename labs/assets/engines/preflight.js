// Preflight: runs before anything else, on every startup, and gates the UI.
import { MODELS, withMeta } from './models.js';
import { RAPIDOCR_URLS, TESSERACT_URLS, pinFor } from './pins.js';
import { pickProviders, openCache, log } from './core.js';

const SOURCE_HOSTS = {
  'huggingface.co': 'Hugging Face',
  'storage.googleapis.com': 'Google storage',
  'cdn.jsdelivr.net': 'jsDelivr',
  'raw.githubusercontent.com': 'GitHub raw',
};

export function canRun(model, preflight) {
  const m = withMeta(model);
  if (m.runnable === false) return { ok: false, why: `not runnable here: ${m.why}` };
  if (m.needs === 'nc')
    return {
      ok: false,
      why: `blocked by licence: ${m.licence} is non-commercial, so it can be inspected but not run in a shipping build`,
    };
  if (m.needs === 'gated')
    return { ok: false, why: 'blocked: gated weights need an access grant first' };
  if (m.needs === 'paid')
    return { ok: false, why: 'blocked: paid or API-keyed, needs his key and his word' };
  if (m.needs === 'too-heavy')
    return { ok: false, why: `blocked: ${m.sizeLabel} needs more memory than this machine has` };
  // A pin only means something when a file is downloaded. A model that runs from code already in
  // the build (ImageTracer, the white-balance algorithms) has no weight file to check, and asking
  // it for a hash blocked the whole Vectorize and Colour job for no reason.
  const downloads = Boolean(m.url || (m.files && m.files.length));
  if (downloads && !pinFor(m))
    return {
      ok: false,
      why: 'blocked: no pinned sha256 for this weight file, so its integrity cannot be checked',
    };
  if (preflight && preflight.blocked && preflight.blocked.has(m.id))
    return { ok: false, why: preflight.blocked.get(m.id) };
  return { ok: true };
}

export function sourceUrls(m) {
  if (m.kind === 'tesseract') return [TESSERACT_URLS[m.traineddata || 'fast']];
  if (m.kind === 'rapidocr') return Object.values(RAPIDOCR_URLS);
  return m.url ? [m.url] : [];
}

function hostsOf(rows) {
  const hosts = new Map();
  for (const m of rows) {
    const urls = sourceUrls(m);
    for (const u of urls) {
      try {
        const h = new URL(u).hostname;
        if (SOURCE_HOSTS[h]) hosts.set(h, (hosts.get(h) || 0) + 1);
      } catch {
        /* a malformed url is caught by the manifest check, not here */
      }
    }
  }
  return hosts;
}

export async function runPreflight() {
  const rows = MODELS.map(withMeta);
  const results = [];
  const blocked = new Map();

  // 1. Manifest integrity: source, licence, notice and a pinned hash for every row.
  const noLicence = rows.filter((m) => !m.licence || !m.licenceUrl);
  const noSource = rows.filter(
    (m) => m.runnable !== false && m.kind !== 'js' && m.kind !== 'paid' && !sourceUrls(m).length,
  );
  const unpinned = rows.filter(
    (m) =>
      m.runnable !== false &&
      m.kind !== 'js' &&
      m.kind !== 'paid' &&
      (m.needs === 'open' || !m.needs) &&
      !pinFor(m),
  );
  for (const m of unpinned) blocked.set(m.id, 'blocked: no pinned sha256 for this weight file');
  results.push({
    id: 'manifest',
    label: 'Manifest integrity',
    status: noLicence.length || noSource.length ? 'fail' : unpinned.length ? 'warn' : 'pass',
    detail: `${rows.length} rows · ${rows.length - noLicence.length} with a licence record · ${rows.length - unpinned.length - rows.filter((m) => m.kind === 'js' || m.kind === 'paid').length} with a pinned sha256`,
    problems: [
      ...noLicence.map((m) => `${m.id}: no licence record`),
      ...noSource.map((m) => `${m.id}: no source url`),
      ...unpinned.map((m) => `${m.id}: no pinned sha256, so it is blocked from running`),
    ],
  });

  // 2. Licence gate: prove the block rather than assume it.
  const nc = rows.filter((m) => m.needs === 'nc');
  const gated = rows.filter((m) => m.needs === 'gated');
  const paid = rows.filter((m) => m.needs === 'paid');
  const probe = [...nc.slice(0, 1), ...gated.slice(0, 1), ...paid.slice(0, 1)];
  const gateFailures = probe.filter((m) => canRun(m).ok);
  results.push({
    id: 'licence-gate',
    label: 'Licence gate',
    status: gateFailures.length ? 'fail' : 'pass',
    detail: `${nc.length} non-commercial, ${gated.length} gated, ${paid.length} paid rows blocked. Tried to run ${probe.length} of them through the same guard the buttons use; all ${probe.length - gateFailures.length} refused.`,
    problems: gateFailures.map((m) => `${m.id} was not blocked`),
  });

  // 3. Runtime: what this machine actually has.
  let runtimeDetail = 'wasm unavailable';
  let runtimeStatus = 'fail';
  try {
    const { backend } = await pickProviders();
    const gpu = navigator.gpu ? await navigator.gpu.requestAdapter() : null;
    const info = (gpu && gpu.info) || {};
    const gpuName = gpu
      ? `${info.vendor || 'unknown vendor'} ${info.architecture || ''}`.trim()
      : 'none';
    const mem = navigator.deviceMemory
      ? `${navigator.deviceMemory} GB reported`
      : 'memory not reported by this browser';
    const cores = navigator.hardwareConcurrency || 0;
    const wasm = typeof WebAssembly === 'object';
    runtimeStatus = wasm ? 'pass' : 'fail';
    runtimeDetail = `path: ${backend} · gpu adapter: ${gpuName} · ${cores} cores · ${mem} · wasm: ${wasm ? 'yes' : 'no'}`;
    if (gpu && /swiftshader|llvmpipe/i.test(JSON.stringify(info)))
      runtimeDetail += ' · software adapter, so wasm is used';
  } catch (e) {
    runtimeStatus = 'warn';
    runtimeDetail = `could not read the runtime: ${String(e.message || e)}`;
  }
  results.push({
    id: 'runtime',
    label: 'Runtime',
    status: runtimeStatus,
    detail: runtimeDetail,
    problems: [],
  });

  // 4. Sources: reachable and the host the manifest names. Down is a warning.
  const hosts = hostsOf(rows);
  const sampleOf = new Map();
  for (const m of rows)
    for (const u of sourceUrls(m)) {
      try {
        const h = new URL(u).hostname;
        if (hosts.has(h) && !sampleOf.has(h)) sampleOf.set(h, u);
      } catch {
        /* malformed urls are the manifest check's job */
      }
    }
  const sourceProblems = [];
  let reachable = 0;
  for (const [host, count] of hosts) {
    const url = sampleOf.get(host);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      // A real weight URL, first byte only: the host roots do not send CORS headers.
      const r = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        mode: 'cors',
        credentials: 'omit',
        signal: ctl.signal,
      });
      if (r.ok || r.status === 206 || r.status === 416) reachable++;
      else sourceProblems.push(`${host} answered HTTP ${r.status} for ${count} rows`);
      if (r.body) await r.body.cancel();
    } catch (e) {
      const msg = String((e && e.message) || e);
      const corsBlocked = /cors|failed to fetch|load failed/i.test(msg);
      sourceProblems.push(
        corsBlocked
          ? `${host}: this browser blocks a cross-origin probe, so reachability could not be checked here (not counted as down) for ${count} rows`
          : `${host} did not answer for ${count} rows (${msg})`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
  results.push({
    id: 'sources',
    label: 'Sources',
    status: sourceProblems.length ? 'warn' : 'pass',
    detail: `${reachable} of ${hosts.size} declared hosts answered a range request: ${[...hosts.keys()].join(', ')}`,
    problems: sourceProblems,
  });

  // 5. Files on disk: licence texts, NOTICE, and the cache state.
  const fileProblems = [];
  let noticeOk = false;
  try {
    const r = await fetch('./NOTICE.md');
    noticeOk = r.ok;
    if (!r.ok) fileProblems.push(`NOTICE.md answered HTTP ${r.status}`);
  } catch {
    fileProblems.push('NOTICE.md not readable');
  }
  for (const f of ['licences/MIT.txt', 'licences/Apache-2.0.txt']) {
    try {
      const r = await fetch('./' + f);
      if (!r.ok) fileProblems.push(`${f} answered HTTP ${r.status}`);
    } catch {
      fileProblems.push(`${f} not readable`);
    }
  }
  let cached = 0;
  let cachedBytes = 0;
  try {
    const cache = await openCache();
    if (cache) {
      const keys = await cache.keys();
      for (const k of keys) {
        const res = await cache.match(k);
        const buf = res ? await res.arrayBuffer() : null;
        if (buf) {
          cached++;
          cachedBytes += buf.byteLength;
        }
      }
    }
  } catch {
    /* an unreadable cache is reported through the count staying at zero */
  }
  results.push({
    id: 'files',
    label: 'Files and cache',
    status: fileProblems.length ? 'fail' : 'pass',
    detail: `NOTICE.md ${noticeOk ? 'readable' : 'missing'} · licence texts checked · ${cached} weight files cached, ${(cachedBytes / 1048576).toFixed(1)} MB on disk`,
    problems: fileProblems,
  });

  const failed = results.filter((r) => r.status === 'fail');
  const warned = results.filter((r) => r.status === 'warn');
  for (const r of results)
    log(
      r.status === 'pass' ? 'ok' : r.status === 'warn' ? 'warn' : 'err',
      `preflight ${r.label}: ${r.status} — ${r.detail}`,
    );
  return { results, failed, warned, blocked, ok: failed.length === 0 };
}
