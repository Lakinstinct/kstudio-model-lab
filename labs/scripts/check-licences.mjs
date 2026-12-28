// Fails when a manifest entry has no licence, no licence link, or no NOTICE coverage.
import { readFileSync, existsSync } from 'node:fs';
import { MODELS, withMeta } from '../assets/engines/models.js';

const rows = MODELS.map(withMeta);
const problems = [];
const noticePath = new URL('../NOTICE.md', import.meta.url);
if (!existsSync(noticePath)) problems.push('NOTICE.md is missing');
const notice = existsSync(noticePath) ? readFileSync(noticePath, 'utf8') : '';
const files = {
  'Apache-2.0': 'Apache-2.0',
  MIT: 'MIT',
  'BSD-3-Clause': 'BSD-3-Clause',
  'AGPL-3.0': 'AGPL-3.0',
  'GPL-3.0': 'GPL-3.0',
  'CC BY-NC 4.0': 'CC-BY-NC-4.0',
  'CC BY-NC-SA 4.0': 'CC-BY-NC-SA-4.0',
};
// Composite licences: every named licence text must ship, and a DINOv3 condition needs the DINOv3 text.
const composites = [
  {
    test: /withoutBG Open Weights/,
    files: ['withoutBG-Open-Weights.txt', 'withoutBG-THIRD-PARTY-NOTICES.md'],
  },
  { test: /DINOv3/, files: ['DINOv3.txt'] },
];
for (const m of rows) {
  if (!m.licence) problems.push(`${m.id}: no licence name`);
  if (!m.licenceUrl) problems.push(`${m.id}: no licence link`);
  if (!notice.includes(`| ${m.name} |`)) problems.push(`${m.id}: no NOTICE line`);
  for (const c of composites) {
    if (c.test.test(m.licence)) {
      for (const f of c.files) {
        if (!existsSync(new URL(`../licences/${f}`, import.meta.url)))
          problems.push(`${m.id}: licences/${f} missing`);
      }
    }
  }
  const f = files[m.licence];
  if (f && !existsSync(new URL(`../licences/${f}.txt`, import.meta.url)))
    problems.push(`${m.id}: licences/${f}.txt missing`);
  if (m.needs === 'gated' && !m.permission)
    problems.push(`${m.id}: gated with no permission request drafted`);
}
if (problems.length) {
  console.error('licence check failed:');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log(
  `licence check passed: ${rows.length} models, every one with a licence, a link and a NOTICE line`,
);
