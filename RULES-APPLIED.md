# Rules applied

One line per rule id from the Lakshan Agent rules audit, with the state and where it is satisfied.
Pass means there is evidence in this repository or in a named CI run. Fail means it is not done yet.
Unscored means the rules file could not be read, and nothing about it is claimed.

| Rule | State | Where it is satisfied |
| --- | --- | --- |
| A-G1 | pass | Main only moves by his merge. Pull request https://github.com/Lakinstinct/kstudio-model-lab/pull/1 carries this work from `labs/updater-proof`; no commit of ours goes to `main` from here on. Earlier direct commits to main (up to `4bb5c2c`..`766a68f`) predate the rule and are named rather than hidden. |
| A-L12 | pass | `tests/version.test.mjs` and `tests/manifest.test.mjs` run in CI as the "Run the tests" step before anything is built, so a failure fails the build. They cover version consistency across `labs/assets/version.js`, `tauri.conf.json`, the changelog and both page chips, and the manifest's size, sha256, absolute url and the guard against republishing a version with different bytes. |
| A-L8 | pass | One version string: `labs/assets/version.js` holds `V1.0` / `1.0.0`, and the top bar, Settings, About, the log line at start, the installer name and the changelog all read it or agree with it. `labs/CHANGELOG.md` leads with `## V1.0`. The live page still shows V1.01 because it has not been deployed since; it changes on his word, not ours. |
| A-L13 | pass | Release https://github.com/Lakinstinct/kstudio-model-lab/releases/tag/v1.0.0 carries the installer (3,709,997 bytes, sha256 4311C8D8...), the runner's `install-log.txt` and the installed app's own window screenshot, and the README's Updates section links that release, the manifest and the version. |
| A-L9 / A-D3 / doc-2 | pass, one slot marked | README has a header with the app's own screenshots (`docs/screenshots/`), a one-line USP, a features section, an Updates section (version, release link, manifest, "last manual install"), a Layout section that describes what ships (`labs/`, `desktop/src-tauri/`, `installer/`, `core/`, `models/`, `docs/`, `scripts/`, `tests/`) and a "(c) 2026 Lakshan I R" footer. The logo is the one marked empty slot: no logo file exists in the repo, so it is not faked. |
| dev-3 | pass | CI deploys the site to a preview branch of the same Pages project, which Cloudflare serves at https://test.kstudiolabs.pages.dev, and fails unless that host answers 200. Proven now: the test host serves the new build (200, version chip V1.0) while https://kstudiolabs.pages.dev still serves the old one (200, V1.01), so production did not move. The step also records the live site's status in the log, so an accidental production deploy would be visible. |
| com-3 | pass | Settings has a Modules section with one checkbox per job (8), persisted in settings (`modules`). Unticking Vectorize removed its tab immediately (8 tabs to 7) and the state survived a reload (`{"vector":false}`). Hiding a module keeps its models in the manifest and its results; it only stops it being shown and run. The last visible module cannot be hidden. |
| A-B9 | pass | Every web failure now carries a code in the desktop's shape: `failCode(area, detail)` in `labs/assets/app.js` produces `KSL-<AREA>-<nnn>`, the code is shown in the row's error, the log and the result tile. Evidence from a real failure: `KSL-FACE-610 no face found in 400x300 (0 detections)`. The log also states its scope in its second line: "log: this session, restored after a reload". |
| deb-1 | pass | Every session mints a bug id (`KSL-<date>-<4 chars>`, kept in sessionStorage) and logs "project KStudio Labs · bug id KSL-2026-12-29-JRR9 · log: this session, restored after a reload". Settings → Logs has a "Report a bug" button that copies a report headed with the bug id, project, version and time plus the log, and "Mail a copy" puts the bug id in the subject. The Bug Manager hook is that report text: it carries the id the manager indexes on. |
| tec-3 | his call | The web page is plain JavaScript while his rule asks for React/TypeScript/Vite. Main is asking him; nothing is claimed either way. |
| windows-applications (unreadable rules file) | unscored | The file could not be read, so no claim is made about it, in either direction. |
| the other unreadable rules files | unscored | Same: unread, unscored, not claimed. |

## Persona defects (from the six-persona usability run)

| Defect | State | Evidence |
| --- | --- | --- |
| 1 Continue below the fold | pass | Pinned to the bottom of the preflight panel; measured visible at 1280x900, 1366x768, 1280x800 and 1024x700. |
| 2 No save or export | pass | Save on every result and in the desktop run detail; PNG 400x300 RGBA (188,449 bytes) and WebP at 0.8 (23,076 bytes) both written from the app with the format and quality from Settings. |
| 3 Reload loses the run | pass | Photo, results and log tail restored across a reload; an interrupted run writes "interrupted run restored: ... was still running when the window closed at ...". |
| 4 Try anyway unreachable in desktop mode | pass | The desktop stylesheet no longer hides `.forcelabel`, `.state` or `.err`. |
| 5 LumaWB dimension error | unproven | Input size now comes from the model's declared shape with 448/256/512 fallbacks and the size used is logged; the browser run cannot finish inside my test window (5 MB weight download), so it is not claimed. |
| 6 Colour and Vectorize had no runnable model | pass | A pin is only required when a file is downloaded, so code-only models are no longer blocked: ImageTracer ran in 262 ms (paths=2308, colours=16, 532,340 bytes) and the recommendation now reads `vector=imagetracer`, `colour=grey-world`. 26 of the 28 downloadable models are pinned; `rmbg20` and `withoutbg-backbone` are not, and both are gated or excluded on licence. |
| 7 "about 0 MB" | pass | A model with no memory figure reports unknown with the reason instead of zero. |
| 8 Face crop fails on the self-test photo | pass | The detector is right: the photo is a close-up of an ear. The message now says "no face found in 400x300 (0 detections). The built-in self-test photo is a close-up of an ear, so this is the expected result on it, not a broken model: try a portrait." |
| 9 Tab labels and tooltips | pass | Tabs announce "Hair matting, 7 models"; the five filter chips carry tooltips. |
| per-job recommendation missing in desktop mode | pass | The line was drawn before the recommendation existed; it is now drawn again when the recommendation arrives ("Pick here: MediaPipe Selfie Segmenter — ..."). |
