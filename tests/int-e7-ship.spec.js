// INT-E7 — Ready to post: licence, release file and checksum, README
// screenshots and claims, clean repository, and the whole round on every
// sample in both themes.
import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { confirmKept } from './helpers/ui.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://localhost:4111/';
const TEST_URL = ORIGIN + '?test=1&now=2026-03-02T09:00:00.000Z';
const PASSPHRASE = 'correct horse battery';
const RESTRICTED = [
  'SECRET',
  'GIFT_CARD',
  'CARD_NUMBER',
  'CARD_CVV',
  'PIN',
  'IBAN',
  'BANK_ACCOUNT',
  'SSN',
  'NINO',
];
const KEEPABLE = ['NAME', 'EMAIL', 'PHONE', 'ADDRESS', 'DOB', 'POSTCODE', 'IP', 'URL', 'ID'];
const LABELS = [
  'Copy text',
  'Download cleaned file',
  'Put values back',
  'About and safety',
  'Try to send a test request',
  'Remember my settings',
  'Export team rules',
];

function walkFiles(dir, exts) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full);
  }
  return out;
}

test('release artifacts, licence, scripts, ignore rules and screenshots are in place', () => {
  execSync('npm run release', { cwd: root, stdio: 'pipe', timeout: 90000 });

  const distBytes = readFileSync(path.join(root, 'dist', 'index.html'));
  const releaseBytes = readFileSync(path.join(root, 'release', 'simple-pii.html'));
  expect(Buffer.compare(distBytes, releaseBytes)).toBe(0);

  const sums = readFileSync(path.join(root, 'release', 'SHA256SUMS.txt'), 'utf8');
  expect(sums.trim()).toBe(createHash('sha256').update(distBytes).digest('hex') + '  simple-pii.html');

  const licence = readFileSync(path.join(root, 'LICENSE'), 'utf8');
  expect(licence).toContain('MIT License');
  expect(licence).toContain('Copyright (c) 2026 Simple PII contributors');

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  expect(typeof pkg.scripts.release).toBe('string');
  expect(pkg.scripts.release).toContain('scripts/release.mjs');
  expect(typeof pkg.scripts.screenshots).toBe('string');
  expect(pkg.scripts.screenshots).toContain('scripts/screenshots.mjs');

  const ignoreLines = readFileSync(path.join(root, '.gitignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim());
  expect(ignoreLines).toContain('release/');

  for (const rel of [
    'docs/screenshots/workspace.png',
    'docs/screenshots/put-values-back.png',
    'docs/screenshots/home.png',
  ]) {
    const full = path.join(root, rel);
    expect(existsSync(full), rel + ' exists').toBe(true);
    const buf = readFileSync(full);
    expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(buf.readUInt32BE(16)).toBeGreaterThanOrEqual(1000);
  }

  for (const rel of [
    'probe-e31.mjs',
    'probe2.mjs',
    'probe3.mjs',
    'probe4.mjs',
    'scripts/smoke-ui-e11.mjs',
  ]) {
    expect(existsSync(path.join(root, rel)), rel + ' is gone').toBe(false);
  }

  const stale = ['smoke-ui-e11', 'probe-e31', 'probe2', 'probe3', 'probe4'];
  const scanned = [
    path.join(root, 'package.json'),
    ...walkFiles(path.join(root, 'scripts'), ['.mjs', '.js']),
    ...walkFiles(path.join(root, 'tests'), ['.js']).filter(
      (p) => p !== path.join(root, 'tests', 'int-e7-ship.spec.js')
    ),
  ];
  for (const file of scanned) {
    const text = readFileSync(file, 'utf8');
    for (const needle of stale) {
      expect(text.includes(needle), file + ' mentions ' + needle).toBe(false);
    }
  }
});

test('README paths and quoted labels match what ships', () => {
  const readme = readFileSync(path.join(root, 'README.md'), 'utf8');
  const dist = readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');

  const linkRe = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const match of readme.matchAll(linkRe)) {
    const raw = match[1];
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const target = raw.replace(/[#?].*$/, '');
    expect(existsSync(path.join(root, target)), 'README target ' + target).toBe(true);
  }

  for (const rel of ['LICENSE', 'src/fonts/OFL.txt', 'prd.md', 'roadmap.md', 'docs/audits']) {
    expect(existsSync(path.join(root, rel)), rel + ' exists').toBe(true);
  }

  for (const label of LABELS) {
    expect(readme, 'README quotes ' + label).toContain(label);
    expect(dist, 'page shows ' + label).toContain(label);
  }
});

test('the release file opens from disk like a double-clicked download', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (req) => requests.push(req.url()));
  try {
    const url = pathToFileURL(path.join(root, 'release', 'simple-pii.html')).href + '?test=1';
    await page.goto(url);
    await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
    await expect(page.getByTestId('add-step')).toBeVisible();
    await expect(page.getByTestId('screen-clean')).toBeVisible();
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((u) => !u.startsWith('file://'))).toEqual([]);
  } finally {
    await context.close();
  }
});

const SAMPLES = [
  ['tickets', 'support-tickets.csv', 'support-tickets-clean.csv'],
  ['customers', 'customer-list.csv', 'customer-list-clean.csv'],
  ['email', 'email-thread.txt', 'email-thread-clean.txt'],
  ['chats', 'chat-transcripts.jsonl', 'chat-transcripts-clean.jsonl'],
];

for (const [sampleKey, sampleName, cleanName] of SAMPLES) {
  for (const theme of ['light', 'dark']) {
    test('round flows: ' + sampleKey + ' in ' + theme, async ({ browser }, testInfo) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        colorScheme: theme,
        acceptDownloads: true,
      });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const requests = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('request', (req) => requests.push(req.url()));

      let secondContext = null;
      try {
        await page.goto(TEST_URL);
        await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

        await page.evaluate(async (k) => {
          await window.__pii.loadSample(k);
          await window.__pii.whenIdle();
        }, sampleKey);
        await expect(page.getByTestId('review-step')).toBeVisible();

        const picked = await page.evaluate((keepable) => {
          const dets = window.__pii.detections();
          const type = keepable.find((t) =>
            dets.some((d) => d.type === t && d.status === 'applied')
          );
          return { type, kind: window.__pii.datasets()[0].kind };
        }, KEEPABLE);
        expect(picked.type, 'a keepable type with an applied finding').toBeTruthy();
        await page.evaluate(async (t) => {
          await window.__pii.setTreatment(t, 'keep');
          await window.__pii.whenIdle();
        }, picked.type);
        await page.getByTestId('view-clean').click();
        await page.evaluate(() => window.__pii.whenIdle());

        const selector =
          (picked.kind === 'csv' || picked.kind === 'tsv' ? '#grid' : '#doc') +
          ' [data-testid="hl"][data-type="' +
          picked.type +
          '"]';
        const marks = page.locator(selector);
        expect(await marks.count()).toBeGreaterThanOrEqual(1);
        const first = marks.first();
        await expect(first).toHaveAttribute('data-status', 'kept');
        const styles = await first.evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            style: cs.textDecorationStyle,
            line: cs.textDecorationLine,
            color: cs.textDecorationColor,
          };
        });
        expect(styles.style).toBe('dotted');
        expect(styles.line).toContain('underline');
        expect(styles.color).toBe(theme === 'light' ? 'rgb(180, 54, 26)' : 'rgb(255, 138, 101)');

        await page.evaluate(async (restricted) => {
          for (let guard = 0; guard < 200; guard += 1) {
            if (window.__pii.canExport().ok) break;
            const d = window.__pii
              .detections()
              .find((x) => x.status === 'pending' && restricted.includes(x.type));
            if (!d) break;
            await window.__pii.decide(d.id, 'apply');
            await window.__pii.whenIdle();
          }
        }, RESTRICTED);
        await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);

        const keptSummary = page.getByTestId('kept-summary');
        await expect(keptSummary).toBeVisible();
        await expect(keptSummary).toHaveText(/^[\d,]+ kept as written$/);

        const downloadPromise = page.waitForEvent('download');
        await page.getByTestId('download-clean').click();
        await confirmKept(page);
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(cleanName);
        await download.saveAs(testInfo.outputPath('clean-' + cleanName));
        await expect(page.getByTestId('done-panel')).toBeVisible();

        await page.getByTestId('save-key-open').click();
        await expect(page.getByTestId('key-dialog')).toBeVisible();
        await page.getByTestId('key-pass-1').fill(PASSPHRASE);
        await page.getByTestId('key-pass-2').fill(PASSPHRASE);
        const keyPath = testInfo.outputPath(sampleKey + '-restore-key.json');
        const [keyDownload] = await Promise.all([
          page.waitForEvent('download', { timeout: 30000 }),
          page.getByTestId('key-save').click(),
        ]);
        await keyDownload.saveAs(keyPath);

        const entries = await page.evaluate(() => window.__pii.placeholders());
        const pair = entries.find(([token]) => token === '[EMAIL_1]');
        expect(pair, 'session has [EMAIL_1]').toBeTruthy();
        const token = pair[0];
        const original = pair[1];
        const keyJson = JSON.parse(readFileSync(keyPath, 'utf8'));
        expect(keyJson.format).toBe('simple-pii-restore-key');
        expect(keyJson.version).toBe(1);

        await context.close();

        secondContext = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: theme,
          acceptDownloads: true,
        });
        const page2 = await secondContext.newPage();
        const consoleErrors2 = [];
        const pageErrors2 = [];
        const requests2 = [];
        page2.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors2.push(msg.text());
        });
        page2.on('pageerror', (err) => pageErrors2.push(String(err)));
        page2.on('request', (req) => requests2.push(req.url()));

        await page2.goto(TEST_URL);
        await page2.getByTestId('nav-restore').click();
        await expect(page2.getByTestId('screen-restore')).toBeVisible();
        await page2.getByTestId('restore-key-link').click();
        await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();
        await page2.getByTestId('key-file').setInputFiles(keyPath);
        await page2.getByTestId('key-pass').fill(PASSPHRASE);
        await page2.getByTestId('key-unlock').click();
        await expect(page2.getByTestId('key-unlock-dialog')).toBeHidden({ timeout: 30000 });
        await expect(page2.getByTestId('restore-source')).toContainText('Using restore key');
        await page2.getByTestId('restore-input').fill('Hi ' + token + ', thanks for your patience.');
        await expect(page2.getByTestId('restore-output')).toContainText(original);

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(requests.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
        expect(consoleErrors2).toEqual([]);
        expect(pageErrors2).toEqual([]);
        expect(requests2.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
      } finally {
        await context.close().catch(() => {});
        if (secondContext) await secondContext.close().catch(() => {});
      }
    });
  }
}
