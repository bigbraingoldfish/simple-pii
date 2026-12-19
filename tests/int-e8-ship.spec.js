// INT-E8 — Ready to share: tidy repository, README that matches the build,
// fresh screenshots, and the release file with its checksum.
import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://localhost:4111/';
const TEST_URL = ORIGIN + '?test=1&now=2026-03-02T09:00:00.000Z';

const LABELS = [
  'Copy text',
  'Download cleaned file',
  'Put values back',
  'Column settings',
  'About and safety',
  'Try to send a test request',
  'Remember my settings',
  'Team rules',
  'Export team rules',
  'People and contact details',
  'Numbers and secrets',
];

test('repository top level and package fields', () => {
  const out = execSync('git ls-files --cached --others --exclude-standard', {
    cwd: root,
    encoding: 'utf8',
  });
  const lines = out
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const top = [
    ...new Set(
      lines
        .filter((rel) => existsSync(path.join(root, rel)))
        .map((rel) => rel.split('/')[0])
    ),
  ].sort();
  expect(top).toEqual(
    [
      '.gitignore',
      'LICENSE',
      'README.md',
      'docs',
      'fixtures',
      'package-lock.json',
      'package.json',
      'playwright.config.js',
      'prd.md',
      'roadmap.md',
      'scripts',
      'src',
      'tests',
      'verification.md',
    ].sort()
  );

  for (const gone of ['design', 'audits', '.env.example', 'visual-smoke']) {
    expect(existsSync(path.join(root, gone)), gone + ' removed').toBe(false);
  }
  for (const rel of lines) {
    expect(rel.startsWith('design/'), 'no design/ entry: ' + rel).toBe(false);
    expect(rel.startsWith('audits/'), 'no audits/ entry: ' + rel).toBe(false);
    expect(rel.startsWith('visual-smoke/'), 'no visual-smoke/ entry: ' + rel).toBe(false);
    expect(rel === '.env.example', 'no .env.example entry').toBe(false);
  }

  expect(existsSync(path.join(root, 'docs/design-reference'))).toBe(true);
  expect(existsSync(path.join(root, 'docs/audits'))).toBe(true);

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  expect(pkg.description).toBe(
    'Make a file safe to give to AI: find and swap personal details in your browser, then put the real values back.'
  );
  expect(pkg.license).toBe('MIT');
  expect(pkg.private).toBe(true);
});

test('README labels match the build', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  const dist = readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  for (const label of LABELS) {
    expect(readme, 'README mentions ' + label).toContain(label);
    expect(dist, 'page shows ' + label).toContain(label);
  }
});

test('README paths and required files exist', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const match of readme.matchAll(linkRe)) {
    const raw = match[1];
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const target = raw.replace(/[#?].*$/, '');
    expect(existsSync(path.join(root, target)), 'README target ' + target).toBe(true);
  }

  for (const rel of [
    'docs/screenshots/workspace.png',
    'docs/screenshots/put-values-back.png',
    'docs/screenshots/home.png',
    'docs/audits',
    'prd.md',
    'roadmap.md',
    'LICENSE',
    'src/fonts/OFL.txt',
    'scripts/build.mjs',
    'src/engine',
    'src/ui',
    'fixtures',
  ]) {
    expect(existsSync(path.join(root, rel)), rel + ' exists').toBe(true);
  }

  for (const rel of [
    'docs/screenshots/workspace.png',
    'docs/screenshots/put-values-back.png',
    'docs/screenshots/home.png',
  ]) {
    const buf = readFileSync(path.join(root, rel));
    expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(buf.readUInt32BE(16), rel + ' width').toBeGreaterThanOrEqual(1000);
  }
});

test('package scripts', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  expect(typeof pkg.scripts.start).toBe('string');
  expect(pkg.scripts.start).toContain('scripts/serve.mjs');
  expect(pkg.scripts.test).toBe('playwright test');
  expect(pkg.scripts.release).toContain('scripts/release.mjs');
  expect(pkg.scripts.screenshots).toContain('scripts/screenshots.mjs');
  expect(pkg.devDependencies).toEqual({
    esbuild: '0.28.2',
    '@playwright/test': '1.56.1',
  });
  expect(pkg).not.toHaveProperty('dependencies');
});

test('release file and checksum', () => {
  execSync('npm run release', { cwd: root, stdio: 'pipe', timeout: 90000 });
  const distBytes = readFileSync(path.join(root, 'dist', 'index.html'));
  const releaseBytes = readFileSync(path.join(root, 'release', 'simple-pii.html'));
  expect(Buffer.compare(distBytes, releaseBytes)).toBe(0);
  const sums = readFileSync(path.join(root, 'release', 'SHA256SUMS.txt'), 'utf8').trim();
  expect(sums).toBe(
    createHash('sha256').update(distBytes).digest('hex') + '  simple-pii.html'
  );
});

test('no request but the page and no console error', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const requests = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('request', (req) => requests.push(req.url()));

    await page.goto(TEST_URL);
    await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

    for (const k of ['tickets', 'customers', 'email', 'chats']) {
      await page.evaluate(async (key) => {
        await window.__pii.loadSample(key);
        await window.__pii.whenIdle();
      }, k);
      await expect(page.getByTestId('review-step')).toBeVisible();
    }

    expect(requests).toEqual([TEST_URL]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
