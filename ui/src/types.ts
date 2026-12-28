export type JobId =
  | "bg_removal"
  | "matting"
  | "upscale"
  | "face_crop"
  | "color"
  | "cleanup"
  | "vectorize"
  | "ocr";

export interface FileSpec {
  name: string;
  url: string;
  size: number;
  sha256: string;
}

export interface ModelEntry {
  id: string;
  job: JobId;
  name: string;
  kind: string;
  licence: string;
  params: string;
  size_note: string;
  cpu_note: string;
  notes: string;
  needs: string;
  needs_note: string;
  price: string;
  permission: string;
  input_size: number | null;
  licence_url: string;
  licence_file: string;
  credit: string;
  best_for: string;
  best_reason: string;
  test_only: boolean;
  files: FileSpec[];
}

export interface Manifest {
  version: number;
  models: ModelEntry[];
}

export interface FileStatus {
  name: string;
  size: number;
  present: boolean;
  verified: boolean;
}

export interface ModelStatus {
  id: string;
  ready: boolean;
  files: FileStatus[];
}

export interface Outcome {
  model: string;
  name: string;
  ok: boolean;
  code: string;
  message: string;
  load_ms: number;
  run_ms: number;
  total_ms: number;
  peak_mb: number;
  cpu_ms: number;
  output: string | null;
  text: string | null;
  info: unknown;
}

export interface Progress {
  run: string;
  model: string;
  stage: string;
  done: number;
  total: number;
  note: string;
}

export interface LogLine {
  ts: string;
  lvl: string;
  evt: string;
  code: string;
  [k: string]: unknown;
}

export interface MaskRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const JOB_TITLES: Record<JobId, string> = {
  bg_removal: "Background removal",
  matting: "Matting",
  upscale: "Upscale",
  face_crop: "Face crop",
  color: "Colour",
  cleanup: "Cleanup",
  vectorize: "Vectorize",
  ocr: "OCR",
};

export const NEEDS_LABEL: Record<string, string> = {
  open: "open",
  non_commercial: "test only",
  gated: "needs permission",
  paid: "paid / cloud",
  too_heavy: "needs more RAM",
  runner_pending: "runner pending",
};

export const JOB_ORDER: JobId[] = [
  "bg_removal",
  "matting",
  "upscale",
  "face_crop",
  "color",
  "cleanup",
  "vectorize",
  "ocr",
];
