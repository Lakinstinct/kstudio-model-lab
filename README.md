<p align="center">
  <img src="docs/screenshots/desktop-mode-v1.0.png" alt="KStudio Labs desktop mode: jobs, original and result, and the model log" width="820">
</p>

# KStudio Labs

**Run 70 local models on your own photo, offline, and see the result beside the original at 100%.**
One tab per job: background removal, hair matting, upscale, face crop, colour, cleanup, vectorize, OCR.
Nothing is uploaded, there is no account, no telemetry, and no network call once a model's files are on disk.

| | |
| --- | --- |
| ![Preflight](docs/screenshots/preflight-v1.0.png) | **Preflight before anything runs.** Manifest integrity, licence gate, runtime, sources, files and cache are measured on every start, and the app says what failed instead of continuing silently. |
| **Pick for this machine.** Every job gets a pick with the reason, a runner-up and what to avoid, measured against the hardware in front of you. | **Real numbers, not a spec sheet.** A realistic run on a real photo records load time, run time, the working resolution the model actually used and peak memory, then names the tier that number earned. |

## What it is for

Choosing models is guesswork until you run them on your own photo. KStudio Labs is that bench: every
candidate from the research is in the manifest, each with its licence, its size, what it is best for and
why, and each runs locally so the comparison is honest.

- **70 models across 8 jobs**, none filtered out by size. A model that will not fit this machine refuses
  with the number it needs and the number this machine has, and offers *Try anyway*.
- **Licence-clean by construction.** Every row carries a licence name and a link; the licence texts ship
  in `labs/licences/`, one `NOTICE.md` covers them, and CI fails a row that has no licence or notice line.
- **Preflight gates the UI** on every start, and preflight recommends a model per job for this machine.
- **A benchmark that is a real run**: a 2000x2500 portrait and a 2000x1125 landscape, per-model load,
  run, peak memory and working resolution, kept per machine with a re-run per model.
- **Desktop mode** for the Windows app: jobs with counts, filter chips, model rows, original and result
  side by side, run detail with the model's facts, and a filterable log with a follow toggle.
- **An updater that verifies before it installs.** Tauri's own updater checks on open, on window focus
  and every fifteen minutes as a safety net; a newer version offers *Now* or *Later*, and *Later* applies
  when the app is idle. Every update is signature-checked against a keypair we generate; no paid
  certificate is involved.

## Updates

- Current version: **V1.0.1** (`1.0.1`), one source: `labs/assets/version.js`.
- Release page: https://github.com/Lakinstinct/kstudio-model-lab/releases/tag/v1.0.1 — installer, install
  log and the installed app's own window screenshot.
- Update manifest: https://kstudiolabs-updates.pages.dev/update.json — version, size, sha256 and signature.
  Releases live on their own host; the lab site is not part of the release path.
- **V1.0 is the last manual install.** The copy installed before it had no updater in it, and no build can
  add one to an app that is already on disk. From V1.0 onward the app updates itself.

## Layout

What ships, in the order you meet it:

```
labs/                 the lab itself: static HTML + vanilla ES modules, no bundler
  index.html          the web page, unchanged layout
  desktop.html        desktop mode, loaded only by the Tauri window
  assets/             engines (models.js manifest, per-job runners), preflight, recommend,
                      bench, session, updater, settings, viewer, styles
  licences/ NOTICE.md licence texts and the one notice that covers them
desktop/src-tauri/    the Windows app: Tauri 2 shell, window config, updater plugin
installer/            the retired Inno script, kept for history; NSIS is the deliverable
core/                 the native bench binary (Rust, ONNX Runtime, CPU) used to prove models
                      on a machine with no display, and its diag mode
models/               the native manifest used by that binary
docs/                 UPDATER.md, PREFLIGHT-COMPAT.md, NATIVE-INFERENCE.md, screenshots
scripts/              check-licences.mjs, update-manifest.mjs
tests/                version consistency and manifest tests, run by CI before any build
.github/workflows/    windows-build (NSIS + signed release), updater-proof (V1.0 to V1.0.1)
```

## Build

```powershell
cd desktop/src-tauri
npx "@tauri-apps/cli@2" build --bundles nsis
```

CI does the same on `windows-latest`, signs the bundle with the key in the vault, installs it, launches
it, runs a model and screenshots the window. The updater proof builds two versions and updates one with
the other.

## Tests

```bash
node tests/version.test.mjs
node tests/manifest.test.mjs
```

Both run in CI before anything is built, so a failure fails the build. They cover the version being one
string everywhere, and the manifest's size, hash, absolute url and the guard against republishing a
version with different bytes.

## Rules

`RULES-APPLIED.md` lists every rule id from the audit with pass, fail or unscored, and where each is
satisfied. Nothing unreadable is claimed as passing.

---

© 2026 Lakshan I R
