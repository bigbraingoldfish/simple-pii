import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import {
  readFileSync,
  statSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptKey } from '../src/engine/keyfile.js';
import { openColumnsSheet, closeColumnsSheet } from './helpers/rail.js';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const distPath = path.join(projectRoot, 'dist', 'index.html');

const TEST_URL = '/?test=1&now=2026-03-02T09:00:00.000Z';
const PASSPHRASE = 'correct horse battery';
const OK_KEY_TEXT = "This isn't a restore key we can read.";
const WRONG_PASS_TEXT = "That passphrase doesn't unlock this key.";
const UNREADABLE_FILE_TEXT =
  "This file doesn't look like text, so Simple PII can't check it.";

async function openPage(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    if (req.url().startsWith('http')) requests.push(req.url());
  });
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  for (const url of requests) {
    expect(url.startsWith('http://localhost:4111/')).toBe(true);
  }
}

test('repeated column names are treated as a header and labelled apart', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);

  await page.evaluate(async () => window.__pii.reset());
  const shape = await page.evaluate(async () =>
    window.__pii.loadText(
      'dupes.csv',
      'name,name,email\n' +
        'Jane Doe,Jane Doe,jane.doe@example.com\n' +
        'Bob Smith,Bob Smith,bob@example.com\n' +
        'Cara Diaz,Cara Diaz,cara@example.com\n'
    )
  );
  expect(shape).toEqual({ id: shape.id, kind: 'csv', rows: 3, columns: 3 });

  const names = await page.evaluate(async () => window.__pii.columns().map((c) => c.name));
  expect(names).toEqual(['name', 'name (2)', 'email']);

  const dets = await page.evaluate(async () => window.__pii.detections());
  const first = dets.find(
    (d) => d.type === 'NAME' && d.status === 'applied' && d.row === 1 && d.col === 0
  );
  const second = dets.find(
    (d) => d.type === 'NAME' && d.status === 'applied' && d.row === 1 && d.col === 1
  );
  expect(first).toBeTruthy();
  expect(second).toBeTruthy();

  await openColumnsSheet(page);
  const columnNameTexts = await page
    .locator('[data-testid="column-row"] .column-name')
    .allTextContents();
  expect(columnNameTexts).toContain('name (2)');
  await closeColumnsSheet(page);

  const out = await page.evaluate(async () => window.__pii.output());
  expect(out.ok).toBe(true);
  expect(out.text.split('\n')[0]).toBe('name,name,email');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('a header-only file loads as empty with a clear message', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);

  await page.evaluate(async () => window.__pii.reset());
  const shape = await page.evaluate(async () =>
    window.__pii.loadText('only-header.csv', 'name,email\n')
  );
  expect(shape.rows).toBe(0);
  expect(shape.columns).toBe(2);

  await expect(page.getByTestId('header-only-note')).toBeVisible();
  await expect(page.getByTestId('header-only-note')).toHaveText(
    'This file has column names but no rows.'
  );
  const barShape = await page.locator('#file-switcher-meta').textContent();
  expect(barShape.startsWith('0 rows')).toBe(true);

  const dets = await page.evaluate(async () => window.__pii.detections());
  expect(dets.length).toBe(0);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('bytes that are not text are refused whatever the extension', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);

  await page.evaluate(async () => window.__pii.reset());
  await page.getByTestId('file-input').setInputFiles({
    name: 'x.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x61, 0x62, 0x63, 0x00, 0x64]),
  });

  await expect(page.getByTestId('load-error')).toBeVisible();
  await expect(page.getByTestId('load-error')).toHaveText(UNREADABLE_FILE_TEXT);
  expect(await page.evaluate(async () => window.__pii.datasets().length)).toBe(0);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('damaged restore keys are refused before key derivation', async ({ browser }) => {
  const good = JSON.parse(
    await encryptKey([['[NAME_1]', 'Jane Doe']], PASSPHRASE, {
      iterations: 600000,
      now: '2026-03-02T09:00:00.000Z',
    })
  );

  const damaged = [
    { ...good, kdf: { ...good.kdf, iterations: 4000000000 } },
    { ...good, kdf: { ...good.kdf, name: 'scrypt' } },
    { ...good, data: '!!!!' },
  ];

  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser);
  await page.evaluate(async () => {
    location.hash = '#/restore';
  });
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-key-link').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();

  for (const doc of damaged) {
    await page.getByTestId('key-file').setInputFiles({
      name: 'bad-key.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(doc)),
    });
    await page.getByTestId('key-pass').fill(PASSPHRASE);
    const t0 = Date.now();
    await page.getByTestId('key-unlock').click();
    await expect(page.getByTestId('key-status')).toHaveText(OK_KEY_TEXT, { timeout: 2000 });
    expect(Date.now() - t0).toBeLessThan(2000);
    await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();
    await expect(page.getByTestId('key-file-name')).toHaveText('bad-key.json');
    await expect(page.getByTestId('key-unlock')).toBeEnabled();
  }

  await page.getByTestId('key-file').setInputFiles({
    name: 'good-key.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(good)),
  });
  await page.getByTestId('key-pass').fill('wrong passphrase here');
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-status')).toHaveText(WRONG_PASS_TEXT, {
    timeout: 30000,
  });
  await expect(page.getByTestId('key-pass')).toHaveValue('');
  await expect(page.getByTestId('key-pass')).toBeFocused();
  await expect(page.getByTestId('key-unlock')).toBeDisabled();
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the build check leaves dist/index.html alone', () => {
  const before = statSync(distPath).mtimeMs;
  const outDir = mkdtempSync(path.join(tmpdir(), 'simple-pii-build-'));
  try {
    const run = () =>
      execFileSync(process.execPath, ['scripts/build.mjs'], {
        cwd: projectRoot,
        stdio: 'pipe',
        env: { ...process.env, OUT_DIR: outDir },
      });
    run();
    const first = readFileSync(path.join(outDir, 'index.html'));
    run();
    const second = readFileSync(path.join(outDir, 'index.html'));
    expect(Buffer.compare(first, second)).toBe(0);
    writeFileSync(path.join(outDir, 'sample.txt'), 'ok');
    expect(statSync(distPath).mtimeMs).toBe(before);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
