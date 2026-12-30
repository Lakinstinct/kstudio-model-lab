# Handover

Written 2026-12-30 by the agent that built the lab. Everything below is checked
against the live source on that date. If something disagrees with a later run,
the later run wins.

## 1. State

- Branch: `labs/updater-proof`. Last code change: `091a5a6`. This file was edited once more after it,
  in a documentation-only commit, so check `git log -1` for the exact head; the code is identical to
  `091a5a6` and the head's own runs are green as well.
- Pull request: **PR 1**, https://github.com/Lakinstinct/kstudio-model-lab/pull/1 — open, not merged.
  `main` has not moved since the work started; nothing has been pushed to `main`.
- Green on `091a5a6`, the commit these numbers belong to:
  - `updater-proof` 52616641870 — throwaway keypair, V1.0 installed then updated itself to V1.0.1:
    `installed version before update: 1.0.0` / `after: 1.0.1`, and the server log shows the app fetching
    `update.json` and then `KStudio-Labs-1.0.1-setup.exe`.
  - `windows-build` 52616641638 — builds, signs, installs, launches, screenshots, tests, deploys the test URL.
- Green on the commits before it (still valid evidence for what they cover):
  - `lumawb-proof` 52590431204 on `407d626` — banner `SELFTEST OK · LumaWB · 21014 ms · 400x300`.
  - `installer-wizard-shots` 52581604543 on `33c92ee` — four wizard pages + installed-window shot.
- Two failures on the way here, both in the test harness rather than the app, both fixed on the branch:
  - `updater-proof` 52613578771 on `e4cf10f`: the manifest server was started in one step and the app ran in
    the next, and the runner kills a background process when its step ends. The app logged
    `update check failed: error sending request for url (http://127.0.0.1:8123/update.json)` and the version
    stayed 1.0.0. Fixed in `091a5a6`: the server starts inside the step that installs and runs the app, waits
    for a real answer, and the manifest itself is checked statically in its own step.
  - The same run's predecessor `3bb35dc` failed earlier at the same place for the same reason, which is why
    the readiness loop alone was not the fix.
- Not merged, not deployed to production, nothing in his installer replaced.
- Deployed where:
  - Test: https://test.kstudiolabs.pages.dev — serves this branch's build (200, version chip `V1.0`), `/mascot` is 404.
  - Production: https://kstudiolabs.pages.dev — untouched, still the old site (200, chip `V1.01`).
  - Update host: https://kstudiolabs-updates.pages.dev — `update.json` (version 1.0.0) and the installer it names
    (`KStudio-Labs-1.0.0-setup.exe`, 3,709,997 bytes, sha256 `4311C8D8…`), download answers 200.
- Installer artifact: workflow artifact **`kstudio-labs-windows-inno`** from the `windows-build` run
  (`KStudio-Labs-1.0.0-setup.exe` + `.sig`; the `407d626` build is 3,717,572 bytes). It is not published to the
  release: `scripts/update-manifest.mjs` refuses to republish version 1.0.0 with different bytes, by design.
- Updater signing: private key in the vault item "KStudio Labs updater signing key", public key committed at
  `docs/updater-public-key.pub`, repo secrets `TAURI_SIGNING_PRIVATE_KEY`, `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`.

## 2. The page side

Eight tabs: Background removal, Hair matting, Upscale, Face crop, Colour, Cleanup, Vectorize, OCR.
Counts are rows in the manifest, not models that run.

**Proven running a real model** (evidence named):

| row | tab | evidence |
| --- | --- | --- |
| `mediapipe-selfie` | Background removal | installed app on the Windows runner, `SELFTEST OK · MediaPipe Selfie Segmenter · 702 / 747 / 917 ms · 400x300` |
| `u2net` (human) | Background removal | native CPU bench on the runner, `native-cpu.log` in release v1.0.0 |
| `isnet` | Background removal | native bench + diag on the runner; mean alpha 11.9 → 51.8 after the half-offset fix |
| `lumawb` | Colour | `lumawb-proof` 52590431204, banner above |
| `imagetracer` | Vectorize | local run: `done in 262 ms — paths=2308 colours=16 bytes=532340` |
| `yunet` | Face crop | ran locally and correctly reported `KSL-FACE-610 no face found in 400x300 (0 detections)` — the built-in photo is an ear |

**Algorithms, not models** (they run, they are just not neural): `grey-world`, `white-patch`, `clahe` (Colour) and
`lanczos` (Upscale, it is the resampler).

**Implemented but not proven in a run here** — treat as unproven until someone runs them:
Background removal: `modnet-q8`, `modnet-fp32`, `u2net-full`, `silueta`, `birefnet-lite`, `birefnet-portrait`,
`birefnet-general`, `rmbg14`, `rmbg30`, `ben2`, `toonout`, `feyno-bg`.
Hair matting: all seven (`birefnet-matting` needs ~2,700 MB, `modnet-fp32-m` is the one this machine recommends,
`pas-modnet`, `vitmatte`, `matanyou2`, `rvm`, `matanyou-perm`).
Upscale: `realesrgan-x4plus`, `realesrgan-anime6b`, `ultrasharp`, `realesr-general`.
Face crop: `yunet-int8`, `mp-face`.
Cleanup: all three (`migan` is the recommendation; `lama` ~870 MB; `mat-inpaint`).
Vectorize: `vtracer`, `unlimited-svg`, `omnisvg`.
OCR: all eight (`tesseract-fast` is the recommendation).

**Blocked, with the reason shown in the row** — not failures: API-only rows (`removebg`, `photoroom`, `clipdrop`,
`canva-bg`, `adobe-bg`, `pixelcut`, `bria-api`, `fotor`, `gustkit`, `acciopix`, `topaz`, `textract`, `mindee`),
licence-gated rows (`rmbg20`, `rmbg20-gated`, `withoutbg-open`, `withoutbg-backbone`, `withoutbg-stroke`,
`withoutbg-birefnet`, `withoutbg-pro`, `insightface`, `insightface-perm`), and `deepwb` which is a research row with
no model file. 26 of the 28 downloadable models are pinned by sha256; `rmbg20` and `withoutbg-backbone` are not and
are gated.

## 3. The two traps

1. **The self-test used to fall back to the background model.** `?selftest=1&model=<id>` looked the model up only in
   the current job, so a colour or OCR id silently ran MediaPipe and reported `SELFTEST OK`. Fixed in `6854277`: it
   switches to the job that owns the model. Any per-model proof made before that commit proves nothing.
2. **Proof shots used to install the release asset, not the commit under test.** The wizard job downloaded the
   published `v1.0.0` installer, so screenshots showed older code while looking like proof of the branch. Fixed in
   `33c92ee`: the job waits for a successful `windows-build` of `$GITHUB_SHA` (up to 22 minutes) and installs that.
   Always check the "using build from run …" line against the commit before trusting a shot.

## 4. Reproducing the proofs

Workflow files live in `.github/workflows/`:
`windows.yml` (build + install + native bench + test-URL deploy), `updater-proof.yml` (update flip),
`installer-wizard.yml` (wizard + window shots), `lumawb-proof.yml` (LumaWB on the runner).

A workflow that exists only on a non-default branch **cannot be dispatched through the API** — GitHub only registers
it from `main`. Until PR 1 merges, trigger them by pushing a change to the workflow file itself (each has a `push`
path filter for exactly that file); after the merge, `gh workflow run installer-wizard-shots --ref main` works.

- **Wizard shots**: push a change to `.github/workflows/installer-wizard.yml` on the branch. It waits for the
  `windows-build` of the same commit, downloads artifact `kstudio-labs-windows-inno`, installs it without `/S`,
  captures each page named from the wizard's own text (four pages: welcome, install location, installation complete,
  completing), then `06-installed-window.png` cropped to the app window. Artifact: `installer-wizard-shots`.
- **LumaWB**: push a change to `.github/workflows/lumawb-proof.yml`, `labs/assets/**` or `tools/ci/lumawb.mjs`. It
  serves `labs/` on 127.0.0.1:8123, starts headless Edge with `--remote-debugging-port=9222`, and runs
  `node tools/ci/lumawb.mjs`, which navigates to `desktop.html?selftest=1&model=lumawb` over CDP and polls the
  banner until it reads `SELFTEST OK` or `SELFTEST FAILED` (300 s cap), printing the page log on failure.
  Artifact: `lumawb-proof`.
- **Locally**: `python3 -m http.server 8123 --directory labs`, then open
  `http://127.0.0.1:8123/desktop.html?selftest=1&model=<id>`. Model files are fetched from their declared hosts, so
  the first run of a model needs network.

## 5. First moves

**If he says merge:** merge PR 1, then on `main` run `windows-build` and `installer-wizard-shots` from the merge
commit and confirm both green; then bump the version (1.0.1) before publishing, because the manifest script refuses
to republish 1.0.0 with different bytes; then give him the installer's final size and sha256 and the release URL.
Do not touch `kstudiolabs.pages.dev` unless he says so in those words.

**If he sends a portrait:** put it at `labs/assets/selftest-photo.jpg` (same filename, so nothing else changes), run
`windows-build`, and read `window-selftest.png`: the Face crop row should stop reporting `KSL-FACE-610`. Then update
the persona 8 row in `RULES-APPLIED.md` with that run id. If the photo has a face but the crop still fails, that is
a real defect in the crop path, not the photo.
