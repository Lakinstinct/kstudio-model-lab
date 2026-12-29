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
| dev-3 | fail | The site still deploys by hand. A CI deploy to a test URL only, never production, is the fix and is not written yet. |
| com-3 | fail | Settings has nine sections and no per-module show/hide. Not added yet. |
| A-B9 | pass | Every web failure now carries a code in the desktop's shape: `failCode(area, detail)` in `labs/assets/app.js` produces `KSL-<AREA>-<nnn>`, the code is shown in the row's error, the log and the result tile. Evidence from a real failure: `KSL-FACE-610 no face found in 400x300 (0 detections)`. The log also states its scope in its second line: "log: this session, restored after a reload". |
| deb-1 | pass | Every session mints a bug id (`KSL-<date>-<4 chars>`, kept in sessionStorage) and logs "project KStudio Labs · bug id KSL-2026-12-29-JRR9 · log: this session, restored after a reload". Settings → Logs has a "Report a bug" button that copies a report headed with the bug id, project, version and time plus the log, and "Mail a copy" puts the bug id in the subject. The Bug Manager hook is that report text: it carries the id the manager indexes on. |
| tec-3 | his call | The web page is plain JavaScript while his rule asks for React/TypeScript/Vite. Main is asking him; nothing is claimed either way. |
| windows-applications (unreadable rules file) | unscored | The file could not be read, so no claim is made about it, in either direction. |
| the other unreadable rules files | unscored | Same: unread, unscored, not claimed. |
