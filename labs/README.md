# KStudio Labs — local model lab

Every model runs in your browser on your own photo. Nothing is uploaded, and model files are
downloaded once and cached.

## What is here

| Path | What it does |
| --- | --- |
| `index.html` | The page: preflight screen, job tabs, results, log panel, settings dialog. |
| `assets/app.js` | Boot, preflight gate, tabs, run loop, viewer wiring, keyboard map, crash capture. |
| `assets/engines/models.js` | The manifest: 69 rows, each with licence, source, pins, best-for and real-scene state. |
| `assets/engines/preflight.js` | The five startup checks and the `canRun` guard every Run button goes through. |
| `assets/engines/core.js` | ONNX Runtime loading, provider choice, weight download and cache, logging. |
| `assets/viewer.js` | The hover loupe and the compare split view, ported from the KStudio One retouch editor. |
| `assets/settings.js` / `assets/ui-settings.js` | Persisted settings and the nine-section Settings dialog. |
| `scripts/check-licences.mjs` | Fails the build when a row has no licence, no link or no NOTICE line. |
| `scripts/build-notice.mjs` | Regenerates `NOTICE.md` from the manifest. |
| `functions/_middleware.js` | Returns 404 for `/mascot`; this host carries the labs only. |

## How to fix the usual errors

- **A model will not run.** Read the row: `needs` says why (open, non-commercial, gated, paid,
  too-heavy), and `canRun` refuses before any download. The preflight screen names the same reason.
- **Preflight fails on Manifest integrity.** A row lost its licence, its source URL or its pin.
  Run `node scripts/check-licences.mjs` to see which, then add the pin in `assets/engines/pins.js`.
- **A download fails.** The sources check shows which hosts answered; a cross-origin block is
  reported as "could not be checked", not as down.
- **The log panel is empty after a crash.** Crash records carry a `KSL-CRASH-####` code and are
  stored in `localStorage` under `ksl-crashes-v1`; Settings → Logs shows the newest.

## Build and ship

- Web: `npx wrangler@3 pages deploy . --project-name=kstudiolabs --branch=main`
- Windows: one Inno Setup installer, built by `.github/workflows/windows.yml` on `windows-latest`,
  installed silently, launched and screenshotted as part of the run. No portable variant exists.

Update detail lives in [CHANGELOG.md](CHANGELOG.md), not here.
