import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { setTheme } from './helpers/ui.js';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const distPath = path.join(projectRoot, 'dist', 'index.html');

const ESBUILD_OPTIONS = {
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
};

const TOKENS = [
  ['--paper', '#F3F4F1', '#101319'],
  ['--surface', '#FFFFFF', '#171B23'],
  ['--raised', '#F7F8F6', '#1C212B'],
  ['--ink', '#172033', '#E9ECF1'],
  ['--ink-2', '#4B5567', '#B4BCC9'],
  ['--muted', '#5F6675', '#9AA3B2'],
  ['--line', '#D9DCE1', '#2A303C'],
  ['--edge', '#808894', '#6B7486'],
  ['--mark', '#FFE36E', '#5C4B0E'],
  ['--tok-bg', '#E4EAFF', '#1F2B55'],
  ['--tok', '#233A8B', '#C3CEFF'],
  ['--safe', '#17734F', '#5ED39E'],
  ['--attn', '#B4361A', '#FF8A65'],
  ['--attn-bg', '#FDF1EC', '#2A1A14'],
];

function buildOnce(outDir) {
  return execFileSync(process.execPath, ['scripts/build.mjs'], {
    cwd: projectRoot,
    stdio: 'pipe',
    env: { ...process.env, OUT_DIR: outDir },
  });
}

test('build is deterministic and self-contained', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'simple-pii-build-'));
  try {
    const before = statSync(distPath).mtimeMs;
    buildOnce(outDir);
    const first = readFileSync(path.join(outDir, 'index.html'));
    const out = buildOnce(outDir);
    const second = readFileSync(path.join(outDir, 'index.html'));

    expect(Buffer.compare(first, second)).toBe(0);
    expect(out.toString()).toContain('Built ');
    expect(out.toString()).toContain(path.join(outDir, 'index.html'));
    expect(statSync(distPath).mtimeMs).toBe(before);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }

  const pkg = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
  expect(pkg.name).toBe('simple-pii');
  expect(pkg.version).toBe('1.0.0');
  expect(pkg.private).toBe(true);
  expect(pkg.type).toBe('module');
  expect(pkg.scripts.build).toBe('node scripts/build.mjs');
  expect(pkg.scripts.start).toBe('node scripts/build.mjs && node scripts/serve.mjs');
  expect(pkg.scripts.test).toBe('playwright test');
  expect(pkg.devDependencies).toEqual({ esbuild: '0.28.2', '@playwright/test': '1.56.1' });
  expect('dependencies' in pkg).toBe(false);

  const css = readFileSync(path.join(projectRoot, 'src', 'styles.css'), 'utf8');
  for (const [name, light, dark] of TOKENS) {
    expect(css, `missing token name ${name}`).toContain(name + ':');
    expect(css, `missing light value for ${name}`).toContain(light);
    expect(css, `missing dark value for ${name}`).toContain(dark);
  }
});

test('built file has one inline script and the exact CSP', async () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'simple-pii-build-'));
  let html;
  try {
    buildOnce(outDir);
    html = readFileSync(path.join(outDir, 'index.html'), 'utf8');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }

  expect((html.match(/<script/g) || []).length).toBe(1);
  expect(/<script[^>]*\ssrc=/i.test(html)).toBe(false);
  expect(/(?:^|\s)(?:src|href)\s*=\s*["']?(?:https?:|\/\/)/i.test(html)).toBe(false);

  const openIdx = html.indexOf('<script>');
  const closeIdx = html.lastIndexOf('</script>');
  expect(openIdx).toBeGreaterThan(-1);
  expect(closeIdx).toBeGreaterThan(openIdx);

  const inline = html.slice(openIdx + '<script>'.length, closeIdx);

  const bundle = await esbuild.build({ ...ESBUILD_OPTIONS });
  const expected = bundle.outputFiles[0].text
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
  expect(inline).toBe(expected);

  const hash = createHash('sha256').update(inline, 'utf8').digest('base64');
  const expectedPolicy =
    "default-src 'none'; script-src 'sha256-" +
    hash +
    "'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'";

  const meta = /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"[^>]*>/i.exec(html);
  expect(meta).not.toBeNull();
  expect(meta[1]).toBe(expectedPolicy);

  expect(Buffer.byteLength(html)).toBeLessThan(1.5 * 1024 * 1024);
});

test('server headers and 404', async ({ request }) => {
  const ok = await request.get('/');
  expect(ok.status()).toBe(200);
  const headers = ok.headers();
  expect(headers['content-type']).toContain('text/html');
  expect(headers['cache-control']).toBe('no-store');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');

  const missing = await request.get('/nope');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).toContain('text/plain');
  expect(await missing.text()).toBe('Not found');
});

test('shell loads with no network and no console errors', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  const httpRequests = [];
  const consoleErrors = [];
  const pageErrors = [];

  page.on('request', (req) => {
    if (req.url().startsWith('http')) httpRequests.push(req.url());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/?test=1&now=2026-03-02T09:00:00.000Z', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  expect(httpRequests.length).toBe(1);
  // The request URL carries no fragment; the page URL gains a `#/` route after boot.
  expect(httpRequests[0]).toBe(page.url().split('#')[0]);

  const state = await page.evaluate(async () => ({
    ready: window.__pii.ready,
    version: window.__pii.version,
    rulesVersion: window.__pii.rulesVersion,
    lastViolation: window.__pii.lastViolation,
    lastCopied: window.__pii.lastCopied,
  }));
  expect(state.ready).toBe(true);
  expect(state.version).toBe('1.0.0');
  expect(state.rulesVersion).toBe('2026.12.2');
  expect(state.lastViolation).toBeNull();
  expect(state.lastCopied).toBeNull();

  await expect(page.getByTestId('app-name')).toHaveText('Simple PII');
  await expect(page.getByTestId('privacy-badge')).toContainText(
    'Works offline. Nothing leaves this tab.'
  );
  const footer = await page.getByTestId('app-footer').textContent();
  expect(footer).toContain('Simple PII 1.0.0');
  expect(footer).toContain('rules 2026.12.2');

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  await context.close();
});

test('tabs route and mark the current page', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/?test=1&now=2026-03-02T09:00:00.000Z');
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  await expect(page.getByTestId('nav-clean')).toHaveText('Your files');
  expect(await page.getByTestId('nav-clean').getAttribute('href')).toBe('#/');
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });

  const cases = [
    ['nav-restore', '#/restore', 'screen-restore'],
    ['nav-about', '#/about', 'screen-about'],
    ['nav-clean', '#/files', 'screen-clean'],
  ];

  for (const [navId, hash, screenId] of cases) {
    await page.getByTestId(navId).click();
    await expect(page).toHaveURL(new RegExp(hash.replace('#/', '#\\/')));
    await expect.poll(() => page.evaluate(async () => location.hash)).toBe(hash);

    await expect(page.getByTestId(screenId)).toBeVisible();
    for (const other of ['screen-clean', 'screen-restore', 'screen-about']) {
      if (other !== screenId) await expect(page.getByTestId(other)).toBeHidden();
    }

    for (const [otherNav] of cases) {
      if (otherNav === navId) {
        await expect(page.getByTestId(otherNav)).toHaveAttribute('aria-current', 'page');
      } else {
        await expect(page.getByTestId(otherNav)).not.toHaveAttribute('aria-current', 'page');
      }
    }
  }

  await context.close();

  const directContext = await browser.newContext();
  const directPage = await directContext.newPage();
  await directPage.goto('/?test=1#/about');
  await directPage.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await expect(directPage.getByTestId('screen-about')).toBeVisible();
  await expect(directPage.getByTestId('screen-clean')).toBeHidden();
  await expect(directPage.getByTestId('nav-about')).toHaveAttribute('aria-current', 'page');
  await directContext.close();
});

test('theme follows the system, toggles, and persists', async ({ browser }) => {
  const lightContext = await browser.newContext({ colorScheme: 'light' });
  const page = await lightContext.newPage();
  await page.goto('/?test=1&now=2026-03-02T09:00:00.000Z');
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('light');
  expect(await page.evaluate(async () => localStorage.getItem('simple-pii:theme'))).toBeNull();

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('settings-close').click();

  await setTheme(page, 'dark');
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(async () => localStorage.getItem('simple-pii:theme'))).toBe('dark');

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(async () => localStorage.getItem('simple-pii:theme'))).toBe('dark');

  await setTheme(page, 'light');
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('light');
  await lightContext.close();

  const darkContext = await browser.newContext({ colorScheme: 'dark' });
  const darkPage = await darkContext.newPage();
  await darkPage.goto('/?test=1&now=2026-03-02T09:00:00.000Z');
  await darkPage.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(await darkPage.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');
  expect(await darkPage.evaluate(async () => localStorage.getItem('simple-pii:theme'))).toBeNull();
  await darkContext.close();
});

test('the page cannot reach the internet', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  const httpRequests = [];
  const consoleErrors = [];
  page.on('request', (req) => {
    if (req.url().startsWith('http')) httpRequests.push(req.url());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto('/?test=1&now=2026-03-02T09:00:00.000Z');
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  const outcome = await page.evaluate(async () =>
    fetch('https://example.com/simple-pii-test').then(
      () => 'resolved',
      () => 'rejected'
    )
  );
  expect(outcome).toBe('rejected');

  await expect
    .poll(() => page.evaluate(async () => window.__pii.lastViolation && window.__pii.lastViolation.directive))
    .toBe('connect-src');

  expect(httpRequests.length).toBe(1);
  for (const message of consoleErrors) {
    expect(message).toMatch(/Content Security Policy/);
  }

  await context.close();
});
