// Settings: persisted in localStorage, one store for the whole app.
const KEY = 'ksl-settings-v1';

const DEFAULTS = {
  theme: 'system',
  models: {},
  compute: 'auto',
  output: { format: 'png', quality: 0.92, folder: 'downloads' },
  preflightOnStart: true,
  logLevel: 'info',
  logPin: '',
  modules: {},
};

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULTS),
      ...parsed,
      output: { ...DEFAULTS.output, ...parsed.output },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

let current = read();

export const settings = {
  get() {
    return current;
  },
  set(patch) {
    current = { ...current, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      /* private mode: settings stay for this session only */
    }
    return current;
  },
  modelEnabled(id, fallback) {
    const v = current.models[id];
    return typeof v === 'boolean' ? v : fallback;
  },
  setModelEnabled(id, on) {
    current.models = { ...current.models, [id]: on };
    this.set({ models: current.models });
  },
  reset() {
    current = structuredClone(DEFAULTS);
    this.set({});
  },
};
