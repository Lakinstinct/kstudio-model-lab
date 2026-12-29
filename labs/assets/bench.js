// Measured per-model timing on this machine, persisted per hardware fingerprint.
// Mechanism borrowed from ai-file-sorter's suitability benchmark (hyperfield/ai-file-sorter):
// one timed run per model, a result per (model, backend), merged not appended, a failed pair can be
// retried on its own, and a completed run stops the prompt. The code here is ours.
const KEY = 'ksl-bench-v1';

// Tiers are stated with the number that put the model in them, so the advice can be argued with.
// A realistic run: a 2000x2500 portrait and a 2000x1125 landscape, not a test card.
export const TIERS = [
  { id: 'optimal', upTo: 4000, label: 'optimal', because: 'under 4 s at 2000x2500' },
  { id: 'acceptable', upTo: 12000, label: 'acceptable', because: 'under 12 s at 2000x2500' },
  { id: 'slow', upTo: Infinity, label: 'slow', because: 'over 12 s at 2000x2500' },
];

export const BENCH_PHOTOS = {
  portrait: { path: './assets/bench-portrait.jpg', size: '2000x2500' },
  landscape: { path: './assets/bench-landscape.jpg', size: '2000x1125' },
};

export function tierOf(ms) {
  const t = TIERS.find((x) => ms <= x.upTo) || TIERS[TIERS.length - 1];
  return { label: t.label, because: `${ms} ms is ${t.because}` };
}

export function fingerprint(hw) {
  if (!hw) return 'unknown';
  return `${hw.cores}c-${hw.memGB}gb-${(hw.gpu || 'nogpu').replace(/\s+/g, '_').slice(0, 40)}`;
}

export function loadAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function loadFor(hw) {
  return loadAll()[fingerprint(hw)] || {};
}

function saveFor(hw, results) {
  const all = loadAll();
  all[fingerprint(hw)] = results;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage full: the in-memory result still shows for this session */
  }
}

// One pair = model + backend. A new measurement replaces that pair and leaves the others alone.
export function mergeResult(hw, result) {
  const results = loadFor(hw);
  results[result.id] = result;
  saveFor(hw, results);
  return results;
}

export function failedIds(results) {
  return Object.values(results)
    .filter((r) => !r.ok)
    .map((r) => r.id);
}

// A backend probe that names its reason instead of guessing, the way their GpuLowMemoryFallbackToCpu
// does. Browsers do not expose VRAM, so the limit we can actually read is WebGPU's maxBufferSize.
export async function probeBackends(neededBytes = 512 * 1024 * 1024) {
  if (!navigator.gpu)
    return { backend: 'wasm', code: 'GpuAbsentFallbackToCpu', detail: 'no WebGPU in this browser' };
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { backend: 'wasm', code: 'GpuNoAdapterFallbackToCpu', detail: 'no adapter' };
    const info = adapter.info || {};
    const name = [info.vendor, info.architecture].filter(Boolean).join(' ') || 'adapter';
    const maxBuffer = adapter.limits ? adapter.limits.maxBufferSize : 0;
    const software = /swiftshader|llvmpipe|software/i.test(name);
    if (software)
      return { backend: 'wasm', code: 'GpuSoftwareAdapterFallbackToCpu', detail: `${name} is a software adapter` };
    if (maxBuffer && maxBuffer < neededBytes)
      return {
        backend: 'wasm',
        code: 'GpuLowMemoryFallbackToCpu',
        detail: `${name} reports a ${Math.round(maxBuffer / 1048576)} MB buffer limit, under the ${Math.round(neededBytes / 1048576)} MB a 1024 model wants`,
      };
    return { backend: 'webgpu', code: 'GpuOk', detail: `${name}, buffer limit ${Math.round(maxBuffer / 1048576)} MB` };
  } catch (e) {
    return { backend: 'wasm', code: 'GpuProbeFailedFallbackToCpu', detail: String(e.message || e) };
  }
}
