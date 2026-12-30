# Changes

Newest first. The default README is the showcase; this file carries the update detail.

## V1.0.1 — 2026-12-30

The version bump for the first build of this branch. `scripts/update-manifest.mjs` refuses to republish
1.0.0 with different bytes, so this build carries its own version. Nothing is renamed, removed or
replanned: same tabs, same model rows, same updater.

- Self-test routing: `?selftest=1&model=<id>` switches to the job that owns the model, so a colour or OCR
  id can no longer silently run the background model and report OK.
- LumaWB reads the 1x42 Camera Raw output as a valid shape, reports the settings it predicts, and prints
  the declared input dimensions with each refusal reason instead of inventing a correction.
- Desktop self-test bar gets its own row, and the result image stays inside its card.
- CI: the updater proof keeps the manifest server inside the step that runs the app, so the app cannot
  look for a server that its own step has already killed; the wizard shots install the installer this
  commit built rather than the older release asset.

## V1.0 — 2026-12-29

Version numbering restarts here as he asked today: V1.0 now, V1.01, V1.02 next, a major only for a
big change. An older rule of his wrote versions in the V1.01 shape; if he wants that shape back it
is one string in labs/assets/version.js and nothing else.

- Preflight runs before any model on every start: manifest integrity, licence gate, runtime,
  sources, files and cache. It gates the UI, and the Continue button names what failed.
- Sources check now sends a one-byte range request to a real weight URL instead of probing a host
  root, because host roots send no CORS headers and made every start warn.
- Tesseract and PP-OCR rows read their file URLs from the URL maps they actually use, so the
  manifest check stopped reporting them as missing a source.
- Six more weight files pinned by sha256: withoutBG BiRefNet general, BiRefNet toonout fp16,
  BiRefNet matting, LaMa fp32 and both Tesseract traineddata files.
- Light palette added. Dark mode used to flip an attribute nothing read; now it re-themes.
  One toggle cycles Light, Dark, System, with System as the default and the icon turning as it goes.
- Settings: nine sections (Appearance, Models, Cache, Compute, Output, Preflight, Logs, Updates,
  About), a four-digit PIN before the log can be cleared, crash records with KSL-CRASH codes, and
  a Developer section that only appears after eight taps on the version.
- Loupe: hover the original or the result for real pixels at 1x, 2x, 4x or 8x.
- Compare split view ported from the KStudio One retouch editor: Y toggles it, the divider resets to
  the middle, a drag only starts within 21 px of the line (30 px on touch), Space taps before and
  after or holds to peek, backslash peeks, Escape closes. The result pane sits on the checkerboard
  so a removed background reads as removed.
- Background rows carry the measured real-scene result: the three portrait models that can run here
  keep 0.0 to 6.9 percent of a real-scene frame; the general models are marked untested, with the
  size and the 105 s cap that stopped them.
- Windows: one Inno Setup installer, built on windows-latest, installed silently, launched, and
  screenshotted with the self-test running. No portable variant anywhere.
