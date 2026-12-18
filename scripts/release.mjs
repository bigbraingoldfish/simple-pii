import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function main() {
  const distPath = path.join(root, 'dist', 'index.html');
  if (!existsSync(distPath)) {
    console.error('dist/index.html is missing; run npm run build');
    process.exit(1);
  }
  const bytes = readFileSync(distPath);
  const releaseDir = path.join(root, 'release');
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(path.join(releaseDir, 'simple-pii.html'), bytes);
  const hash = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), hash + '  simple-pii.html\n');
  console.log(`Released release/simple-pii.html (${bytes.length} bytes)`);
  console.log(`SHA-256 ${hash}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
