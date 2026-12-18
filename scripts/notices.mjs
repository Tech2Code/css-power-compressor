// Writes THIRD-PARTY-NOTICES.txt from the licenses of the production dependencies bundled into dist/extension.js.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const paths = execSync('npm ls --omit=dev --all --parseable', { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).slice(1);
const seen = new Set();
let out = 'CSS Power Compressor bundles the following third-party packages.\n';
for (const dir of paths) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const id = `${pkg.name}@${pkg.version}`;
  if (seen.has(id)) continue;
  seen.add(id);
  const file = existsSync(dir) ? readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f)) : undefined;
  out += `\n${'='.repeat(78)}\n${id} — ${pkg.license ?? 'see package'}\n${'='.repeat(78)}\n`;
  out += file ? readFileSync(join(dir, file), 'utf8').trim() + '\n' : `License: ${pkg.license}\n`;
}
writeFileSync('THIRD-PARTY-NOTICES.txt', out);
console.log(`THIRD-PARTY-NOTICES.txt: ${seen.size} packages`);
