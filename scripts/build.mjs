import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  write: false,
  minify: false,
  charset: 'utf8',
  legalComments: 'none',
  loader: { '.csv': 'text', '.txt': 'text', '.jsonl': 'text' },
  logLevel: 'silent',
});

const js = result.outputFiles[0].text
  .replace(/<\/script/gi, '<\\/script')
  .replace(/<!--/g, '<\\!--');

const hash = createHash('sha256').update(js, 'utf8').digest('base64');

const policy =
  "default-src 'none'; script-src 'sha256-" +
  hash +
  "'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'";

const template = readFileSync('src/index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');

let html = template.split('{{CSP}}').join(policy);
html = html.split('<!-- CSS -->').join('<style>\n' + css + '\n</style>');
html = html.split('<!-- JS -->').join('<script>' + js + '</script>');

const external = /(?:^|\s)(?:src|href)\s*=\s*["']?(?:https?:|\/\/)/i.exec(html);
if (external) {
  console.error('External resource: ' + external[0].trim());
  process.exit(1);
}

const outDir = process.env.OUT_DIR || 'dist';
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'index.html');
writeFileSync(outPath, html, 'utf8');
console.log('Built ' + outPath + ' (' + Buffer.byteLength(html) + ' bytes)');
