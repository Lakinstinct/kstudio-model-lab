# KStudio Model Lab

A native Windows test harness for the local models KStudio is considering. It runs
every candidate on your own photo, offline, on CPU, and shows the result next to the
original at 100 percent. It is not a product: it is the bench where you decide which
model earns a place in KStudio.

- Tauri 2 shell, React + TypeScript + Vite (rolldown, oxc transform) + Tailwind frontend.
- Rust core with ONNX Runtime (`ort`), CPU execution provider only.
- Every model is loaded per run and dropped after it, so one model cannot leak memory
  into the next.
- Nothing is uploaded, there is no telemetry, no account and no network call once the
  model files are on disk.

## Jobs and models

| Job | Models in the manifest | Licence |
| --- | --- | --- |
| Background removal | U2Net-p, U2Net human, ISNet general, Silueta, MODNet, BiRefNet lite | Apache-2.0, MIT |
| Matting | MODNet alpha, BiRefNet lite alpha | Apache-2.0, MIT |
| Upscale | Real-ESRGAN x4plus (tiled) | BSD-3-Clause |
| Face crop | YuNet + passport auto-crop | MIT |
| Colour | Grey-world white balance + percentile stretch (no model) | n/a |
| Cleanup | LaMa, MI-GAN (mask from a box you drag on the photo) | Apache-2.0, MIT |
| Vectorize | VTracer (compiled in, nothing to download) | MIT |
| OCR | PP-OCRv4 detection + recognition | Apache-2.0 |

Nothing paid and nothing cloud-only is in the manifest. RMBG-1.4 and RMBG-2.0 are
excluded on their licences, and 4x-UltraSharp is not in the manifest because its
CC BY-NC-SA licence forbids commercial use; if it is added later it stays test-only
and must never ship inside a build.

Models are **not** bundled. On first use each file is downloaded from the URL in
`models/manifest.json`, hashed while it streams, and only moved into place when the
SHA-256 matches. A failed download leaves no partial file and each file can be retried
on its own.

## Licences

Every manifest row carries its licence name, a link to the licence text, a credit line and a
`needs` field: `open`, `non_commercial`, `gated`, `paid`, `too_heavy` or `runner_pending`.
The full texts ship in `licences/`, `NOTICE` lists every model with its author, source and
terms in one place, and `tools/check_licences.py` fails CI when a row has no licence, no link,
no credit or no NOTICE line. The model detail panel renders the credit and licence, so an
attribution-required model shows it where the result is seen. Permission drafts for BEN2 and
Surya are in `licences/PERMISSIONS-PENDING.md`.

## Logs

Monarch-style: one JSON object per line, timestamped, always with an error code, written
to `model-lab.log` in the app data folder and streamed to the log panel as it happens, so
the panel and the file always agree.

```
{"ts":"2026-12-29T03:46:40.120+05:30","lvl":"info","evt":"model.run","code":"OK-000",
 "run":"...","model":"u2netp","job":"bg_removal","load_ms":42,"run_ms":288,
 "total_ms":819,"peak_mb":342,"cpu_ms":1040,"outcome":"ok"}
```

Codes are stable and searchable: `DWN-3xx` download, `MDL-1xx` model load and preflight,
`RUN-2xx` inference, `POST-2xx` postprocess, `IO-4xx` file work. A model that cannot run
on this machine reports the measured reason (for example `E-MDL-120` with the free memory
it found) instead of being greyed out or taking the app down.

## Build

CI builds it on a Windows runner: `.github/workflows/windows.yml` runs oxlint, oxfmt, the
frontend build, the core tests and `tauri build`, then attaches the NSIS installer to a
release when the branch starts with `v`. The installer is unsigned: Windows will warn.

Locally, for the core only:

```
cd core && cargo test --release
cargo run --release --bin kslab-bench -- --models ./models --out ./out --photo ./photo.jpg --job bg_removal
```

`kslab-bench` runs exactly the same runners as the window, which is how the numbers in the
report were produced on a machine with no display.

## Measured here (2 vCPU, no GPU, 2 GB RAM)

| Model | load | run | peak |
| --- | --- | --- | --- |
| U2Net-p | 42 ms | 288 ms | 342 MB |
| U2Net | 387 ms | 686 ms | 780 MB |
| Silueta | 61 ms | 811 ms | 780 MB |
| MODNet | 36 ms | 248 ms | 780 MB |
| YuNet + crop | 8 ms | 105 ms | 88 MB |
| Colour | - | 194 ms | 780 MB |

BiRefNet lite refuses at 1024 on this box: `E-MDL-120`, 1683 MB free against 1800 MB
needed. On a 16 GB machine it should load; the number is the model's, not the app's.

## Layout

```
core/        Rust inference core: manifest, downloads, ONNX sessions, runners, log, bench
src-tauri/   Tauri 2 shell: commands, events, paths, log sink
ui/          React frontend: job tabs, model list, canvases, log panel
models/      manifest.json (URLs, sizes, SHA-256, licences)
```
