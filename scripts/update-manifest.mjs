#!/usr/bin/env node
// Write the update manifest from a built installer, so the published JSON always names a real
// file with its real size and hash. Usage:
//   node scripts/update-manifest.mjs --installer dist/KStudio-Labs-1.0-setup.exe \
//     --version 1.0.0 --url https://kstudiolabs.pages.dev/downloads/KStudio-Labs-1.0-setup.exe \
//     --notes "first updatable build" --out dist/update.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const installer = arg('installer');
const version = arg('version');
const url = arg('url');
if (!installer || !version || !url) {
  console.error('need --installer, --version and --url');
  process.exit(2);
}

const bytes = readFileSync(installer);
const sha256 = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const manifest = {
  version,
  notes: arg('notes', ''),
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      // Option B (our Inno installer): the hash is what the app verifies against this file.
      // Option A (Tauri's own updater): this becomes the contents of the .sig file instead.
      signature: arg('signature', ''),
      url,
      size: bytes.length,
      sha256,
    },
  },
};
const out = arg('out', 'update.json');
writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${out}: ${version} ${bytes.length} bytes sha256 ${sha256}`);
