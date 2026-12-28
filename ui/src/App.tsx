import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Settings } from "./api";
import Canvas from "./components/Canvas";
import LogPanel from "./components/LogPanel";
import {
  JOB_ORDER,
  JOB_TITLES,
  NEEDS_LABEL,
  type JobId,
  type LogLine,
  type Manifest,
  type MaskRect,
  type ModelStatus,
  type Outcome,
  type Progress,
} from "./types";

interface Result {
  outcome: Outcome;
  url: string | null;
}

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ModelStatus>>({});
  const [job, setJob] = useState<JobId>("bg_removal");
  const [selected, setSelected] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [zoom, setZoom] = useState<"fit" | "100">("fit");
  const [mask, setMask] = useState<MaskRect | null>(null);
  const [busy, setBusy] = useState(false);
  const [bestFilter, setBestFilter] = useState<string>("all");
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    const list = await api.status();
    const map: Record<string, ModelStatus> = {};
    for (const s of list) map[s.id] = s;
    setStatuses(map);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [m, s, tail] = await Promise.all([api.manifest(), api.settings(), api.logTail(200)]);
        setManifest(m);
        setSettings(s);
        setLogs(tail);
        setSelected(m.models[0]?.id ?? null);
        await refreshStatus();
        // Launched with a photo (a test run), so load it and optionally run at once.
        const boot = await api.startup();
        if (boot.photo) {
          setPhoto(boot.photo);
          setPhotoUrl(await api.readImage(boot.photo));
          const first = boot.model ?? m.models[0]?.id ?? null;
          if (first) setSelected(first);
          if (boot.autorun && first) {
            setBusy(true);
            try {
              await api.ensureModels([first]);
              const [outcome] = await api.run([first], boot.photo, null);
              setResults({ [outcome.model]: { outcome, url: await resultUrl(outcome) } });
            } catch (e) {
              setError(String(e));
            } finally {
              setBusy(false);
            }
          }
        }
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [refreshStatus]);

  useEffect(() => {
    const subs = [
      api.onProgress((p) => {
        setProgress((prev) => ({ ...prev, [p.model]: p }));
      }),
      api.onDownload(() => {}),
      api.onLog((l) => setLogs((prev) => [...prev.slice(-999), l])),
    ];
    return () => {
      subs.forEach((p) => p.then((un) => un()).catch(() => {}));
    };
  }, []);

  const models = useMemo(() => {
    if (!manifest) return [];
    const inJob = manifest.models.filter((m) => m.job === job);
    const filtered =
      bestFilter === "all" ? inJob : inJob.filter((m) => (m.best_for || "").includes(bestFilter));
    return [...filtered].sort(
      (a, b) => (a.best_for || "").localeCompare(b.best_for || "") || a.name.localeCompare(b.name),
    );
  }, [manifest, job, bestFilter]);

  useEffect(() => {
    if (models.length && !models.some((m) => m.id === selected)) setSelected(models[0].id);
  }, [models, selected]);

  async function openPhoto() {
    const p = await api.pickPhoto();
    if (!p) return;
    setPhoto(p);
    setResults({});
    setMask(null);
    setPhotoUrl(await api.readImage(p));
  }

  async function runModels(ids: string[]) {
    if (!photo || ids.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const id of ids) {
        setRunning(id);
        await api.ensureModels([id]);
        const [outcome] = await api.run([id], photo, job === "cleanup" ? mask : null);
        const url = await resultUrl(outcome);
        setResults((prev) => ({ ...prev, [outcome.model]: { outcome, url } }));
        await refreshStatus();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(null);
      setBusy(false);
    }
  }

  const current = selected ? results[selected] : undefined;
  const currentModel = manifest?.models.find((m) => m.id === selected) ?? null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-paper px-4 py-2">
        <span className="text-sm font-semibold tracking-tight">
          K Studio <b className="font-bold">LAB</b>
        </span>
        <span className="text-[11px] text-muted">
          native · offline · {manifest?.models.length ?? 0} models
        </span>
        <div className="mx-2 h-5 w-px bg-line" />
        <button
          onClick={openPhoto}
          className="rounded border border-line bg-white px-3 py-1 text-xs font-medium hover:border-accent hover:text-accent"
        >
          Open photo
        </button>
        <span
          className="max-w-[28ch] truncate font-mono text-[11px] text-muted"
          title={photo ?? ""}
        >
          {photo ?? "no photo selected"}
        </span>
        <div className="flex-1" />
        <div className="flex overflow-hidden rounded border border-line text-[11px]">
          {(["fit", "100"] as const).map((z) => (
            <button
              key={z}
              onClick={() => setZoom(z)}
              className={`px-2 py-1 ${zoom === z ? "bg-ink text-paper" : "bg-white text-ink-soft"}`}
            >
              {z === "fit" ? "Fit" : "100%"}
            </button>
          ))}
        </div>
        <button
          disabled={!photo || busy || !selected}
          onClick={() => selected && runModels([selected])}
          className="rounded bg-accent px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
        >
          Run
        </button>
        <button
          disabled={!photo || busy || models.length === 0}
          onClick={() => runModels(models.map((m) => m.id))}
          className="rounded border border-line bg-white px-3 py-1 text-xs font-medium hover:border-accent hover:text-accent disabled:opacity-40"
        >
          Run all in tab
        </button>
      </header>

      {error && (
        <div className="border-b border-danger/30 bg-danger/10 px-4 py-1 text-[11px] text-danger">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 min-w-0 flex-col border-r border-line bg-paper">
          <div className="border-b border-line px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Jobs
          </div>
          <div className="border-b border-line-soft py-1">
            {JOB_ORDER.map((j) => (
              <button
                key={j}
                onClick={() => setJob(j)}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                  job === j ? "bg-white font-semibold text-ink" : "text-ink-soft hover:bg-white/60"
                }`}
              >
                <span>{JOB_TITLES[j]}</span>
                <span className="font-mono text-[10px] text-muted">
                  {manifest ? manifest.models.filter((m) => m.job === j).length : 0}
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1 border-b border-line-soft px-2 py-1.5">
            {["all", "portrait", "group", "real scene", "product"].map((b) => (
              <button
                key={b}
                onClick={() => setBestFilter(b)}
                className={`rounded border px-1.5 py-0.5 text-[10px] ${
                  bestFilter === b
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-line text-muted"
                }`}
              >
                {b}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {models.map((m) => {
              const st = statuses[m.id];
              const res = results[m.id];
              const pr = progress[m.id];
              const active = running === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => setSelected(m.id)}
                  className={`w-full border-b border-line-soft px-3 py-2 text-left ${
                    selected === m.id ? "bg-white" : "hover:bg-white/60"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`h-1.5 w-1.5 rounded-full ${dot(st, res, active)}`} />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">{m.name}</span>
                    <span className="font-mono text-[10px] text-muted">
                      {res ? `${res.outcome.total_ms}ms` : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 pl-3.5 text-[10px] text-muted">
                    <span className="truncate">{m.licence}</span>
                    <span>·</span>
                    <span className="truncate">{m.size_note}</span>
                    {m.best_for && (
                      <span className="ml-auto shrink-0 text-accent">{m.best_for}</span>
                    )}
                  </div>
                  {active && pr && (
                    <div className="mt-1 pl-3.5">
                      <div className="h-1 w-full overflow-hidden rounded bg-line">
                        <div
                          className="h-full bg-accent transition-[width] duration-150"
                          style={{ width: `${pr.total ? (100 * pr.done) / pr.total : 0}%` }}
                        />
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-accent">
                        {pr.stage} {pr.total ? `${pr.done}/${pr.total}` : ""} {pr.note}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <Canvas
              title="Original"
              url={photoUrl}
              zoom={zoom}
              allowMask={job === "cleanup"}
              mask={job === "cleanup" ? mask : null}
              onMask={setMask}
            />
            <Canvas
              title="Result"
              url={current?.url ?? null}
              note={
                current ? `${current.outcome.name} · ${current.outcome.total_ms} ms` : undefined
              }
              zoom={zoom}
              transparent
              mask={null}
            />
          </div>
          <div className="h-44 shrink-0 overflow-auto border-t border-line bg-paper">
            <div className="flex items-center justify-between px-3 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Run detail
              </span>
              {job === "cleanup" && (
                <div className="flex items-center gap-2 text-[11px] text-muted">
                  <span>drag a box on the original to set the mask</span>
                  <button
                    onClick={() => setMask(null)}
                    className="rounded border border-line px-2 py-0.5"
                  >
                    clear mask
                  </button>
                </div>
              )}
            </div>
            {currentModel && (
              <ModelDetail
                model={currentModel}
                result={current}
                progress={progress[currentModel.id]}
              />
            )}
            {!currentModel && <div className="px-3 py-2 text-xs text-muted">pick a model</div>}
          </div>
        </main>

        <aside className="flex w-[26rem] min-w-0 flex-col border-l border-line bg-white/60">
          <LogPanel lines={logs} />
        </aside>
      </div>

      <footer className="flex items-center gap-3 border-t border-line px-4 py-1 font-mono text-[10px] text-muted">
        <span>models {settings?.models_dir ?? "…"}</span>
        <span>out {settings?.out_dir ?? "…"}</span>
        <span>log {settings?.log_path ?? "…"}</span>
        <div className="flex-1" />
        <span>threads {settings?.threads ?? "?"}</span>
      </footer>
    </div>
  );
}

function dot(st: ModelStatus | undefined, res: Result | undefined, active: boolean): string {
  if (active) return "bg-accent animate-pulse";
  if (res && !res.outcome.ok) return "bg-danger";
  if (res) return "bg-ok";
  if (st?.ready) return "bg-ink/40";
  return "bg-line";
}

function ModelDetail({
  model,
  result,
  progress,
}: {
  model: Manifest["models"][number];
  result: Result | undefined;
  progress: Progress | undefined;
}) {
  return (
    <div className="px-3 py-1 text-[11px] leading-relaxed">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-semibold text-ink">{model.name}</span>
        <span className="font-mono text-muted">{model.id}</span>
        <span className="text-muted">licence {model.licence}</span>
        <span className="text-muted">{model.size_note}</span>
        <span className="text-muted">{model.cpu_note}</span>
        {model.needs && model.needs !== "open" && (
          <span
            className={`rounded border px-1.5 py-0.5 text-[10px] ${
              model.needs === "non_commercial"
                ? "border-[#8a5a12]/40 bg-[#8a5a12]/10 text-[#8a5a12]"
                : model.needs === "too_heavy" || model.needs === "runner_pending"
                  ? "border-line bg-paper-2 text-muted"
                  : "border-danger/40 bg-danger/10 text-danger"
            }`}
            title={model.needs_note}
          >
            {NEEDS_LABEL[model.needs] ?? model.needs}
          </span>
        )}
      </div>
      <div className="mt-0.5 text-ink-soft">{model.notes}</div>
      <div className="mt-0.5 text-[10px] text-ink-soft">
        best for {model.best_for}: {model.best_reason}
      </div>
      <div className="mt-0.5 text-[10px] text-muted">
        {model.credit}
        {" · "}
        {model.licence}
        {model.licence_url ? ` · ${model.licence_url}` : ""}
        {model.needs_note ? ` · ${model.needs_note}` : ""}
      </div>
      {result ? (
        <div className="mt-1 font-mono">
          <span className={result.outcome.ok ? "text-ok" : "text-danger"}>
            {result.outcome.ok ? "OK" : result.outcome.code}
          </span>{" "}
          <span className="text-ink-soft">{result.outcome.message}</span>
          <span className="text-muted">
            {" "}
            load {result.outcome.load_ms}ms · run {result.outcome.run_ms}ms · total{" "}
            {result.outcome.total_ms}ms · peak {result.outcome.peak_mb}MB · cpu{" "}
            {result.outcome.cpu_ms}ms
          </span>
          {result.outcome.output && (
            <button
              onClick={() => api.reveal(result.outcome.output as string)}
              className="ml-2 rounded border border-line px-1.5 py-0.5 text-[10px] hover:border-accent hover:text-accent"
            >
              open output
            </button>
          )}
        </div>
      ) : (
        <div className="mt-1 font-mono text-muted">
          {progress
            ? `${progress.stage} ${progress.done}/${progress.total} ${progress.note}`
            : "not run on this photo yet"}
        </div>
      )}
      {result?.outcome.text && !result.url && (
        <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-paper-2 p-2 font-mono text-[10px] text-ink-soft">
          {result.outcome.text.slice(0, 4000)}
        </pre>
      )}
    </div>
  );
}

async function resultUrl(o: Outcome): Promise<string | null> {
  if (!o.output) return null;
  if (o.output.endsWith(".svg") && o.text) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(o.text)}`;
  }
  if (o.output.endsWith(".png") || o.output.endsWith(".jpg")) {
    return api.readImage(o.output);
  }
  return null;
}
