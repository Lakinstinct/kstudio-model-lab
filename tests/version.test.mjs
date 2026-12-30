// Runs in CI and can fail the build. The version is one string everywhere: version.js is the
// source, and tauri.conf.json and the changelog must agree with it.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(`${root}${p}`, 'utf8');

const versionJs = read('labs/assets/version.js');
const display = /VERSION = '([^']+)'/.exec(versionJs)[1];
const semver = /SEMVER = '([^']+)'/.exec(versionJs)[1];
const conf = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
const changelog = read('labs/CHANGELOG.md');

assert.match(display, /^V\d+\.\d+(\.\d+)?$/, `display version looks wrong: ${display}`);
assert.match(semver, /^\d+\.\d+\.\d+$/, `semver looks wrong: ${semver}`);
assert.equal(conf.version, semver, 'tauri.conf.json version disagrees with version.js');
assert.equal(`V${semver}`.replace(/\.0$/, ''), display, 'display and semver disagree');
assert.ok(changelog.includes(`## ${display} —`), `changelog has no "## ${display} —" heading`);
const firstHeading = (changelog.match(/^## .+$/m) || [''])[0];
assert.equal(firstHeading, `## ${display} — 2026-12-30`, `changelog leads with "${firstHeading}", not ${display}`);

// the top bar chip in both pages must show the same string
for (const page of ['labs/index.html', 'labs/desktop.html']) {
  const html = read(page);
  assert.ok(html.includes(`>${display}</button>`), `${page} version chip is not ${display}`);
}
console.log(`version ok: ${display} / ${semver}`);
