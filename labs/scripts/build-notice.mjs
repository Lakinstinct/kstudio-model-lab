// Regenerates NOTICE.md from the model manifest so the two can never drift.
import { writeFileSync } from 'node:fs';
import { MODELS, withMeta, NEEDS_LABEL } from '../assets/engines/models.js';

const rows = MODELS.map(withMeta);
const lines = [];
lines.push('# NOTICE', '');
lines.push(
  'Every model this lab can load, with its author, source, licence and what it needs.',
  '',
);
lines.push(
  'Generated from assets/engines/models.js by scripts/build-notice.mjs. Do not edit by hand.',
  '',
);
lines.push('| Model | Job | Author | Source | Licence | Terms | Needs |');
lines.push('| --- | --- | --- | --- | --- | --- | --- |');
for (const m of rows) {
  const src = m.url ? m.url.split('/resolve/')[0] : m.licenceUrl || '';
  lines.push(
    `| ${m.name} | ${m.job} | ${m.author} | ${src} | ${m.licence} | ${m.licenceUrl || 'see source'} | ${NEEDS_LABEL[m.needs]} |`,
  );
}
const gated = rows.filter((m) => m.permission);
if (gated.length) {
  lines.push('', '## Permission requests drafted for the owner to send', '');
  for (const m of gated) {
    lines.push(`### ${m.name}`, '', `To: ${m.permission.to}`, '', '> ' + m.permission.text, '');
  }
}
const attribution = rows.filter((m) => /Apache-2.0|CC BY/.test(m.licence));
if (attribution.length) {
  lines.push('', '## Attribution lines shown in the page', '');
  for (const m of attribution)
    lines.push(`- ${m.name} — ${m.author} — ${m.licence} — ${m.licenceUrl || ''}`);
}
writeFileSync(new URL('../NOTICE.md', import.meta.url), lines.join('\n') + '\n');
console.log(`NOTICE.md written: ${rows.length} models`);
