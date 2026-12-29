# Rules applied

One line per rule id from the Lakshan Agent rules audit, with the state and where it is satisfied.
Pass means there is evidence in this repository or in a named CI run. Fail means it is not done yet.
Unscored means the rules file could not be read, and nothing about it is claimed.

| Rule | State | Where it is satisfied |
| --- | --- | --- |
| A-G1 | pass | Main only moves by his merge. Pull request https://github.com/Lakinstinct/kstudio-model-lab/pull/1 carries this work from `labs/updater-proof`; no commit of ours goes to `main` from here on. Earlier direct commits to main (up to `4bb5c2c`..`766a68f`) predate the rule and are named rather than hidden. |
| A-L12 | pass | `tests/version.test.mjs` and `tests/manifest.test.mjs` run in CI as the "Run the tests" step before anything is built, so a failure fails the build. They cover version consistency across `labs/assets/version.js`, `tauri.conf.json`, the changelog and both page chips, and the manifest's size, sha256, absolute url and the guard against republishing a version with different bytes. |
| A-L8 | pass | One version string: `labs/assets/version.js` holds `V1.0` / `1.0.0`, and the top bar, Settings, About, the log line at start, the installer name and the changelog all read it or agree with it. `labs/CHANGELOG.md` leads with `## V1.0`. The live page still shows V1.01 because it has not been deployed since; it changes on his word, not ours. |
| A-L13 | partial | The updater proof attaches the installed-app window screenshot and `install-log.txt` to the workflow artifact, and the release workflow publishes the installer and its `.sig`. Not yet attached to a GitHub release, and not yet linked from the README: that is next. |
| A-L9 / A-D3 / doc-2 | fail | README still lacks the Updates section, the "(c) 2026 Lakshan I R" footer, a real header with the logo, screenshots or marked empty slots, features and USP, and its Layout section still describes the old `core/ src-tauri/ ui/` shape instead of what ships (`labs/`, `desktop/`, `installer/`, `models/`). Named as open. |
| dev-3 | fail | The site still deploys by hand. A CI deploy to a test URL only, never production, is the fix and is not written yet. |
| com-3 | fail | Settings has nine sections and no per-module show/hide. Not added yet. |
| A-B9 | fail | Web failures still show raw text with no code; the desktop side has KSL-CRASH codes and the web side does not. Not fixed yet. |
| deb-1 | fail | Logs carry no bug id and no project name, and nothing hooks into the Bug Manager. Not fixed yet. |
| tec-3 | his call | The web page is plain JavaScript while his rule asks for React/TypeScript/Vite. Main is asking him; nothing is claimed either way. |
| windows-applications (unreadable rules file) | unscored | The file could not be read, so no claim is made about it, in either direction. |
| the other unreadable rules files | unscored | Same: unread, unscored, not claimed. |
