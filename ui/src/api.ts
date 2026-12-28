import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { LogLine, Manifest, MaskRect, ModelStatus, Outcome, Progress } from "./types";

export interface Settings {
  models_dir: string;
  out_dir: string;
  log_path: string;
  threads: number;
  cores: number;
}

export const api = {
  manifest: () => invoke<Manifest>("manifest"),
  settings: () => invoke<Settings>("settings"),
  status: () => invoke<ModelStatus[]>("status"),
  logTail: (lines: number) => invoke<LogLine[]>("log_tail", { lines }),
  pickPhoto: () => invoke<string | null>("pick_photo"),
  readImage: (path: string) => invoke<string>("read_image", { path }),
  reveal: (path: string) => invoke<void>("reveal", { path }),
  ensureModels: (ids: string[]) => invoke<void>("ensure_models", { ids }),
  run: (models: string[], photo: string, mask: MaskRect | null) =>
    invoke<Outcome[]>("run_models", { models, photo, mask }),
  startup: () =>
    invoke<{ photo: string | null; model: string | null; autorun: boolean }>("startup"),
  onProgress: (cb: (p: Progress) => void) =>
    listen<Progress>("run://progress", (e) => cb(e.payload)),
  onDownload: (cb: (p: { file: string; done: number; total: number }) => void) =>
    listen<{ file: string; done: number; total: number }>("download://progress", (e) =>
      cb(e.payload),
    ),
  onLog: (cb: (l: LogLine) => void) => listen<LogLine>("log://line", (e) => cb(e.payload)),
};
