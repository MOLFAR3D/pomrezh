// Fails the build if anything that looks like a credential ended up in dist/.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../dist/', import.meta.url);
const PATTERNS = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, 'Anthropic API key'],
  [/\bsk-(proj-)?[A-Za-z0-9_-]{32,}/, 'OpenAI API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [/\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'JWT'],
  [/client_secret["']?\s*[:=]\s*["'][^"']{8,}/, 'OAuth client secret'],
];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(js|mjs|html|css|json|webmanifest|txt|map)$/.test(name)) yield p;
  }
}

let found = 0;
let scanned = 0;
const root = decodeURIComponent(ROOT.pathname).replace(/^\/([A-Za-z]:)/, '$1');
for (const f of files(root)) {
  scanned++;
  const text = readFileSync(f, 'utf8');
  for (const [re, label] of PATTERNS) {
    const m = re.exec(text);
    if (m) {
      found++;
      console.error(`✗ ${label} у ${f}: ${m[0].slice(0, 12)}…`);
    }
  }
}
if (!scanned) {
  console.error('dist/ порожній — спершу виконайте збірку.');
  process.exit(2);
}
console.log(found ? `Знайдено підозрілих збігів: ${found}` : `Секретів не знайдено (перевірено файлів: ${scanned}).`);
process.exit(found ? 1 : 0);
