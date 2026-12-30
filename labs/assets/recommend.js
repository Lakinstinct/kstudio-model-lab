// Hardware-aware advice: what to use on THIS machine, per job, and why.
// Everything here comes from what the browser will actually tell us plus the measured numbers on the
// rows. Where the browser hides something (the CPU model), it says so instead of inventing one.
import { withMeta, JOBS, modelsFor } from './engines/models.js';
import { canRun } from './engines/preflight.js';

const JOB_LABEL = {
  bg: 'Background removal',
  matting: 'Hair matting',
  upscale: 'Upscale',
  face: 'Face crop',
  colour: 'Colour',
  cleanup: 'Cleanup',
  vector: 'Vectorize',
  ocr: 'OCR',
};

export async function readHardware() {
  const cores = navigator.hardwareConcurrency || 1;
  const memGB = navigator.deviceMemory || 0;
  let gpu = null;
  let gpuKind = 'not reported';
  try {
    if (navigator.gpu) {
      const a = await navigator.gpu.requestAdapter();
      const info = (a && a.info) || {};
      if (a) {
        gpu = [info.vendor, info.architecture, info.description].filter(Boolean).join(' ').trim() || 'adapter present';
        const soft = /swiftshader|llvmpipe|software/i.test(gpu);
        const intel = /intel|uhd|iris/i.test(gpu);
        gpuKind = soft ? 'software adapter, so wasm is used' : intel ? 'integrated' : 'discrete or unknown';
      }
    }
  } catch {
    /* no adapter is a fact, not an error */
  }
  const ua = navigator.userAgent;
  const os = /Windows NT 10/.test(ua)
    ? 'Windows 10 or 11'
    : /Mac OS X/.test(ua)
      ? 'macOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Linux/.test(ua)
          ? 'Linux'
          : 'unknown OS';
  return {
    cores,
    memGB,
    memMB: memGB * 1024,
    gpu,
    gpuKind,
    os,
    cpu: 'the browser does not expose the CPU model, only the core count',
  };
}

function needOf(m) {
  const measured = /measured peak (\d+) MB/.exec(m.mem || '');
  if (measured) return { mb: Number(measured[1]), measured: true };
  const disk = /disk ([\d.]+) (GB|MB)/.exec(m.mem || '');
  let diskMB = disk ? (disk[2] === 'GB' ? Number(disk[1]) * 1024 : Number(disk[1])) : 0;
  if (!diskMB) {
    // rows outside background removal carry only a size label, so read that instead of saying 0
    const label = /([\d.]+)\s*(GB|MB|KB)/.exec(m.sizeLabel || '');
    diskMB = label
      ? label[2] === 'GB'
        ? Number(label[1]) * 1024
        : label[2] === 'KB'
          ? Number(label[1]) / 1024
          : Number(label[1])
      : 0;
  }
  if (diskMB) return { mb: Math.round(diskMB * 2.5 + 350), measured: false };
  return { mb: 0, measured: false };
}

function timingOf(m) {
  const t = /(\d[\d.]*)\s*(ms|s)\b/.exec(m.note || '');
  if (!t) return null;
  const v = Number(t[1]);
  return t[2] === 's' ? Math.round(v * 1000) : Math.round(v);
}

export function recommendFor(job, hw, preflight, bench) {
  const rows = modelsFor(job).map(withMeta).filter((m) => canRun(m, preflight).ok);
  if (!rows.length)
    return {
      job,
      label: JOB_LABEL[job] || job,
      pick: null,
      why: `nothing on this build can run in ${JOB_LABEL[job] || job}: every row needs something this build cannot give it (a licence, an access grant, a key, or more memory than the machine has) — the rows below say which`,
      runnerUp: null,
      avoid: null,
    };
  const scored = rows.map((m) => {
    const n = needOf(m);
    const fits = !hw.memMB || n.mb <= hw.memMB * 0.75;
    const measuredHere = bench && bench[m.id] && bench[m.id].ok ? bench[m.id] : null;
    return { m, ...n, fits, timing: measuredHere ? measuredHere.ms : timingOf(m), measuredHere };
  });
  const fit = scored.filter((s) => s.fits).toSorted((a, b) => {
    if (Boolean(a.measuredHere) !== Boolean(b.measuredHere)) return a.measuredHere ? -1 : 1;
    if (a.measured !== b.measured) return a.measured ? -1 : 1;
    if (a.timing && b.timing && a.timing !== b.timing) return a.timing - b.timing;
    return a.mb - b.mb;
  });
  const avoid = scored
    .filter((s) => !s.fits)
    .toSorted((a, b) => b.mb - a.mb)[0];
  const pickRow = fit[0] || scored.toSorted((a, b) => a.mb - b.mb)[0];
  const runnerRow = fit[1] || null;
  const pickWhy = [];
  if (pickRow.measured) pickWhy.push(`measured at ${pickRow.mb} MB peak`);
  else pickWhy.push(`needs about ${pickRow.mb} MB, estimated from its weight size`);
  if (pickRow.measuredHere) pickWhy.push(`timed on this machine at ${pickRow.timing} ms (${pickRow.measuredHere.tier})`);
  else if (pickRow.timing) pickWhy.push(`ran in ${pickRow.timing} ms here`);
  if (hw.memMB) pickWhy.push(`this machine reports ${hw.memMB} MB`);
  const honest = !fit.length
    ? 'nothing measured fits this machine, so this is the smallest one; the good ones need more memory or a discrete GPU'
    : null;
  return {
    job,
    label: JOB_LABEL[job] || job,
    pick: pickRow.m,
    why: honest || pickWhy.join(', '),
    runnerUp: runnerRow ? { m: runnerRow.m, why: `next best that fits: about ${runnerRow.mb} MB` } : null,
    avoid: avoid
      ? { m: avoid.m, why: `needs about ${avoid.mb} MB, more than this machine reports` }
      : null,
    hw,
  };
}

export function recommendAll(hw, preflight, bench) {
  const out = {};
  for (const job of JOBS) out[job.id] = recommendFor(job.id, hw, preflight, bench);
  return out;
}
