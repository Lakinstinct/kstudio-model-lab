// The published manifest must describe the file it names, and a version that is already published
// with different bytes must not be silently replaced. Both are tested here against the real script.
import { strict as assert } from 'node:assert';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'ksl-manifest-'));
const installer = join(dir, 'KStudio-Labs-1.0-setup.exe');
writeFileSync(installer, Buffer.from('not really an installer, but bytes are bytes'));

const run = (...args) =>
  execFileSync('node', [`${root}scripts/update-manifest.mjs`, ...args], { encoding: 'utf8' });

const out1 = join(dir, 'update.json');
run('--installer', installer, '--version', '1.0.0', '--url', 'https://example.test/a.exe', '--out', out1);
const m1 = JSON.parse(readFileSync(out1, 'utf8'));
const plate = m1.platforms['windows-x86_64'];
const bytes = readFileSync(installer);
assert.equal(plate.size, bytes.length, 'manifest size is not the file size');
assert.equal(plate.sha256, createHash('sha256').update(bytes).digest('hex').toUpperCase(), 'manifest sha256 is not the file hash');
assert.equal(m1.version, '1.0.0');
assert.ok(plate.url.startsWith('https://'), 'manifest url must be absolute https');

// same version, same bytes: allowed (a re-run of the same build)
run('--installer', installer, '--version', '1.0.0', '--url', 'https://example.test/a.exe', '--out', out1);

// same version, different bytes: refused
writeFileSync(installer, Buffer.from('different bytes now'));
let refused = false;
try {
  run('--installer', installer, '--version', '1.0.0', '--url', 'https://example.test/a.exe', '--out', out1);
} catch (e) {
  refused = true;
  assert.match(String(e.stdout || '') + String(e.stderr || ''), /already published/i, 'refusal must say why');
}
assert.ok(refused, 'republishing 1.0.0 with different bytes was allowed');

// a new version with different bytes is fine
run('--installer', installer, '--version', '1.0.1', '--url', 'https://example.test/b.exe', '--out', join(dir, 'update2.json'));
console.log('manifest ok: size, hash, absolute url, and the republish guard');
