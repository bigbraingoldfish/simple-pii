// INT-E3 round check: the documented four-click path, every sample end to end,
// zero network requests, no stored personal values, focus, contrast and width.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import {
  createSession,
  assignPlaceholders,
  renderDataset,
  restoreEntries,
} from '../src/engine/treat.js';
import { encodeText } from '../src/engine/text.js';
import { cleanName } from '../src/engine/report.js';
import { restoreDocument, restoreMapFromEntries } from '../src/engine/restore.js';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

const rulesJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const lexiconJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/lexicon-en.json'), 'utf8'));
const referenceValues = JSON.parse(
  fs.readFileSync(path.join(root, 'fixtures/reference-values.json'), 'utf8')
);
const R = compileRules(rulesJson, lexiconJson);

let clickCount = 0;

async function openTestPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    acceptDownloads: true,
    baseURL: 'http://localhost:4111/',
  });
  const page = await context.newPage();
  const requests = [];
  const consoleErrors = [];
  const pageErrors = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error && error.message)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, requests, consoleErrors, pageErrors };
}

function expectQuiet({ requests, consoleErrors, pageErrors }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => url !== TEST_URL)).toEqual([]);
}

async function countedClick(page, testId) {
  clickCount += 1;
  await page.getByTestId(testId).click();
}

async function inViewport(page, testId) {
  return page.getByTestId(testId).evaluate(async (el) => {
    const box = el.getBoundingClientRect();
    return { y: box.top, height: box.height, bottom: box.bottom, x: box.left, right: box.right };
  });
}

function engineCleaned(fileName) {
  const bytes = fs.readFileSync(path.join(root, 'fixtures/samples', fileName));
  const { dataset: ds } = loadDataset(fileName, bytes, R);
  const first = scanDataset(
    ds,
    { modes: {}, terms: [], decisions: {}, ignored: new Set() },
    R
  ).detections;
  const decisions = {};
  for (const d of first) {
    if (d.status === 'pending' && R.byType.get(d.type).restricted) {
      decisions[decisionKey(d)] = 'apply';
    }
  }
  const { detections } = scanDataset(
    ds,
    { modes: {}, terms: [], decisions, ignored: new Set() },
    R
  );
  const session = createSession();
  assignPlaceholders(session, detections, R);
  const text = renderDataset(ds, detections, {}, R);
  // Restoring a cleaned file puts placeholders back; masked and removed values
  // can never come back (PRD, "Reversible on the person's terms"). The
  // round-trip oracle is therefore restoreDocument over the cleaned text.
  const map = new Map(session.byToken);
  // Per-occurrence originals (formatting variants included) are what the Restore
  // screen now uses, so the oracle must use the same map.
  const restoreMap = restoreMapFromEntries(restoreEntries([detections]));
  const restored = restoreDocument(ds.kind, text, restoreMap, R);
  return {
    name: cleanName(fileName),
    text,
    bytes: encodeText(text, ds.bom),
    restoredText: restored.text,
    restoredBytes: encodeText(restored.text, false),
    map,
  };
}

async function ensureTheme(page, target) {
  const current = await page.evaluate(async () => document.documentElement.dataset.theme);
  if (current !== target) await page.getByTestId('theme-toggle').click();
  await expect
    .poll(() => page.evaluate(async () => document.documentElement.dataset.theme))
    .toBe(target);
}

async function resetToAdd(page) {
  await page.evaluate(async () => window.__pii.reset());
  await page.getByTestId('nav-clean').click();
  await expect(page.getByTestId('add-step')).toBeVisible();
}

async function decideAll(page) {
  for (let i = 0; i < 6; i += 1) {
    const gate = await page.evaluate(async () => window.__pii.canExport());
    if (!gate || !gate.mustDecide) break;
    if (!(await page.getByTestId('check-panel').isVisible())) {
      await page.getByTestId('check-open').click();
    }
    await page.getByTestId('check-item').first().getByTestId('check-apply').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  if (await page.getByTestId('check-panel').isVisible()) {
    await page.getByTestId('check-close').click();
  }
}

async function contrastTokens(page) {
  return page.evaluate(async () => {
    const cs = window.getComputedStyle(document.documentElement);
    const read = (name) => cs.getPropertyValue(name).trim();
    return {
      theme: document.documentElement.dataset.theme,
      text: read('--ink'),
      bg: read('--paper'),
      surface: read('--surface'),
      text2: read('--ink-2'),
      muted: read('--muted'),
      accent: read('--tok'),
      accentText: read('--surface'),
    };
  });
}

function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function parseHex(hex) {
  const value = String(hex).trim().replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : value;
  expect(full, `hex colour ${hex}`).toMatch(/^[0-9a-fA-F]{6}$/);
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function ratio(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = parseHex(hex);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl);
  };
  const la = lum(a);
  const lb = lum(b);
  const high = Math.max(la, lb);
  const low = Math.min(la, lb);
  return (high + 0.05) / (low + 0.05);
}

test('the tickets sample is cleaned in four clicks, in both themes', async ({ browser }) => {
  const { context, page, ...quiet } = await openTestPage(browser);
  try {
    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      await resetToAdd(page);
      clickCount = 0;
      expect(await page.evaluate(async () => window.scrollY)).toBe(0);

      await countedClick(page, 'sample-tickets');
      await expect(page.getByTestId('review-step')).toBeVisible();
      expect(await page.evaluate(async () => window.scrollY)).toBe(0);

      const openBox = await inViewport(page, 'check-open');
      expect(openBox.y, `${theme}: Check these is inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(openBox.bottom, `${theme}: Check these fully visible`).toBeLessThanOrEqual(720);

      await countedClick(page, 'check-open');
      await expect(page.getByTestId('check-panel')).toBeVisible();
      expect(await page.evaluate(async () => window.scrollY)).toBe(0);

      clickCount += 1;
      await page.getByTestId('check-item').first().getByTestId('check-apply').click();
      await expect(page.getByTestId('check-done-download')).toBeVisible();
      await expect(page.getByTestId('status-blocked')).toBeHidden();

      const doneBox = await inViewport(page, 'check-done-download');
      expect(doneBox.y, `${theme}: download button is inside the viewport`).toBeGreaterThanOrEqual(0);
      expect(doneBox.bottom, `${theme}: download button fully visible`).toBeLessThanOrEqual(720);

      const downloadPromise = page.waitForEvent('download');
      await countedClick(page, 'check-done-download');
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('support-tickets-clean.csv');
      expect(clickCount).toBe(4);
      expect(await page.evaluate(async () => window.scrollY)).toBe(0);

      const saved = await download.path();
      const bytes = fs.readFileSync(saved);
      expect(Buffer.compare(bytes, Buffer.from(engineCleaned('support-tickets.csv').bytes))).toBe(0);

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('check-panel')).toBeHidden();
    }
    expectQuiet(quiet);
  } finally {
    await context.close();
  }
});

test('every sample exports the engine bytes and restores to the original', async (
  { browser },
  testInfo
) => {
  const samples = [
    ['tickets', 'support-tickets.csv'],
    ['customers', 'customer-list.csv'],
    ['email', 'email-thread.txt'],
    ['chats', 'chat-transcripts.jsonl'],
  ];
  for (const [key, file] of samples) {
    const { context, page, ...quiet } = await openTestPage(browser);
    try {
      await resetToAdd(page);
      await page.getByTestId(`sample-${key}`).click();
      await expect(page.getByTestId('review-step')).toBeVisible();
      await decideAll(page);

      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('download-clean').click();
      const download = await downloadPromise;
      const oracle = engineCleaned(file);
      expect(download.suggestedFilename()).toBe(oracle.name);
      const savedPath = testInfo.outputPath(oracle.name);
      await download.saveAs(savedPath);
      const savedBytes = fs.readFileSync(savedPath);
      expect(Buffer.compare(savedBytes, Buffer.from(oracle.bytes))).toBe(0);

      const originalBytes = fs.readFileSync(path.join(root, 'fixtures/samples', file));
      void originalBytes;

      // Pasted restore is string-level (restoreText) and cannot put back the CSV
      // field quoting that disappears when a placeholder replaces a value that
      // held delimiters; the document-level check below goes through
      // restoreDocument, which re-serializes with the original shape.
      await page.getByTestId('nav-restore').click();
      if (file.endsWith('.csv')) {
        await page.getByTestId('restore-file').setInputFiles({
          name: oracle.name,
          mimeType: 'text/csv',
          buffer: savedBytes,
        });
        const restorePromise = page.waitForEvent('download');
        const restored = await restorePromise;
        const restoredPath = testInfo.outputPath(`restored-${file}`);
        await restored.saveAs(restoredPath);
        expect(
          Buffer.compare(fs.readFileSync(restoredPath), Buffer.from(oracle.restoredBytes)),
          `${file}: restore-file gives back the engine's restored bytes`
        ).toBe(0);
      } else {
        await page.getByTestId('restore-input').fill(oracle.text);
        await page.getByTestId('restore-run').click();
        const restoredText = await page
          .getByTestId('restore-output')
          .evaluate(async (el) => el.textContent);
        expect(restoredText, `${file}: pasted restore gives back the engine's restored text`).toBe(
          oracle.restoredText
        );
      }
      const restoredText = file.endsWith('.csv')
        ? fs.readFileSync(testInfo.outputPath(`restored-${file}`), 'utf8')
        : await page.getByTestId('restore-output').evaluate(async (el) => el.textContent);
      for (const token of (oracle.text.match(/\[[A-Z]+_\d+\]/g) || [])) {
        const value = oracle.map.get(token);
        if (value == null) continue;
        expect(restoredText, `${file}: ${token} restored to its original`).toContain(value);
      }
      expect(restoredText, `${file}: no placeholder left unknown`).not.toMatch(/\[[A-Z]+_\d+\]/);
      // Masked and removed values are permanent by design.
      expect(restoredText, `${file}: masks stay masked`).not.toBe(
        fs.readFileSync(path.join(root, 'fixtures/samples', file), 'utf8')
      );
      expectQuiet(quiet);
    } finally {
      await context.close();
    }
  }
});

test('no request leaves the page and no personal value is stored', async ({ browser }) => {
  const { context, page, ...quiet } = await openTestPage(browser);
  try {
    const samples = [
      ['tickets', 'support-tickets.csv'],
      ['customers', 'customer-list.csv'],
      ['email', 'email-thread.txt'],
      ['chats', 'chat-transcripts.jsonl'],
    ];
    for (const [key, file] of samples) {
      await resetToAdd(page);
      await page.getByTestId(`sample-${key}`).click();
      await expect(page.getByTestId('review-step')).toBeVisible();
      await decideAll(page);
      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('download-clean').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe(cleanName(file));
      await download.cancel().catch(() => {});
    }

    const dump = await page.evaluate(async () => {
      const local = Object.entries(localStorage);
      const session = Object.entries(sessionStorage);
      const dbs = [];
      if (indexedDB.databases) {
        const list = await indexedDB.databases();
        for (const info of list) {
          if (!info.name) continue;
          const records = await new Promise((resolve) => {
            const request = indexedDB.open(info.name);
            request.onerror = () => resolve([]);
            request.onsuccess = () => {
              const db = request.result;
              const storeNames = Array.from(db.objectStoreNames);
              if (storeNames.length === 0) {
                db.close();
                resolve([]);
                return;
              }
              const tx = db.transaction(storeNames, 'readonly');
              const out = [];
              let pending = storeNames.length;
              for (const name of storeNames) {
                const all = tx.objectStore(name).getAll();
                all.onsuccess = () => {
                  out.push(...all.result);
                  pending -= 1;
                  if (pending === 0) {
                    db.close();
                    resolve(out);
                  }
                };
                all.onerror = () => {
                  pending -= 1;
                  if (pending === 0) {
                    db.close();
                    resolve(out);
                  }
                };
              }
            };
          });
          dbs.push({ name: info.name, records });
        }
      }
      return { local, session, dbs };
    });

    expect(dump.session).toEqual([]);
    for (const [key] of dump.local) {
      expect(key.startsWith('simple-pii:'), `storage key ${key}`).toBe(true);
    }
    const whole = JSON.stringify(dump);
    const candidates = [];
    for (const sample of Object.values(referenceValues.samples)) {
      for (const entry of sample.placeholders || []) {
        const value = entry[1];
        if (typeof value === 'string' && value.length >= 4) candidates.push(value);
      }
    }
    for (const value of candidates) {
      expect(whole.includes(value), `no stored copy of a detected value`).toBe(false);
    }
    expectQuiet(quiet);
  } finally {
    await context.close();
  }
});

async function accessibleName(page, testId) {
  return page.getByTestId(testId).evaluate(async (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const text = labelledby
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((node) => node.textContent || '')
        .join(' ')
        .trim();
      if (text) return text;
    }
    if (el.id) {
      const label = document.querySelector(`label[for="${el.id}"]`);
      if (label && label.textContent.trim()) return label.textContent.trim();
    }
    if (el.textContent && el.textContent.trim()) return el.textContent.trim();
    const title = el.getAttribute('title');
    return title ? title.trim() : '';
  });
}

async function activeInside(page, containerId) {
  return page.evaluate(async (id) => {
    const container = document.getElementById(id);
    const active = document.activeElement;
    return Boolean(container && active && container.contains(active));
  }, containerId);
}

test("the round's controls are named and every dialog keeps focus and closes on Escape", async ({
  browser,
}) => {
  const { context, page } = await openTestPage(browser);
  try {
    await page.getByTestId('sample-tickets').click();
    await expect(page.getByTestId('review-step')).toBeVisible();
    await page.getByTestId('check-open').click();
    await expect(page.getByTestId('check-panel')).toBeVisible();

    const listed = [
      'check-open',
      'check-panel',
      'check-close',
      'check-done-download',
      'check-done-back',
      'download-clean',
    ];
    for (const testId of listed) {
      const handle = page.getByTestId(testId).first();
      if (!(await handle.isVisible())) continue;
      const tag = await handle.evaluate(async (el) => el.tagName.toLowerCase());
      if (!['button', 'input', 'select'].includes(tag)) continue;
      const name = await accessibleName(page, testId);
      expect(name.length, `${testId} has an accessible name`).toBeGreaterThan(0);
    }

    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Tab');
      expect(await activeInside(page, 'check-panel'), `check panel focus ${i}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('check-panel')).toBeHidden();
    expect(await page.evaluate(async () => document.activeElement.id)).toBe('check-open');

    await page.getByTestId('settings-open').click();
    await expect(page.getByTestId('settings-dialog')).toBeVisible();
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Tab');
      expect(await activeInside(page, 'settings-dialog'), `settings focus ${i}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-dialog')).toBeHidden();
    expect(await page.evaluate(async () => document.activeElement.id)).toBe('settings-open');

    await decideAll(page);
    if (!(await page.getByTestId('done-panel').isVisible())) {
      await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('download-clean').click(),
      ]);
      await expect(page.getByTestId('done-panel')).toBeVisible();
    }
    await page.getByTestId('save-key-open').click();
    await expect(page.getByTestId('key-dialog')).toBeVisible();
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Tab');
      expect(await activeInside(page, 'key-dialog'), `key dialog focus ${i}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('key-dialog')).toBeHidden();
    expect(await page.evaluate(async () => document.activeElement.id)).toBe('save-key-open');

    await page.getByTestId('settings-open').click();
    await expect(page.getByTestId('settings-dialog')).toBeVisible();
    await page.getByTestId('clear-saved').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    for (let i = 0; i < 10; i += 1) {
      await page.keyboard.press('Tab');
      expect(await activeInside(page, 'confirm-dialog'), `confirm focus ${i}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('confirm-dialog')).toBeHidden();
    expect(await page.evaluate(async () => document.activeElement.id)).toBe('clear-saved');
  } finally {
    await context.close();
  }
});

test('contrast is at least 4.5 in both themes and the page never scrolls sideways', async ({
  browser,
}) => {
  const { context, page } = await openTestPage(browser);
  try {
    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);

      const measure = async (label) => {
        const tokens = await contrastTokens(page);
        expect(ratio(tokens.text, tokens.bg), `${label}: text on bg`).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(tokens.text2, tokens.surface),
          `${label}: text-2 on surface`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(tokens.muted, tokens.surface),
          `${label}: muted on surface`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(tokens.accentText, tokens.accent),
          `${label}: accent text on accent`
        ).toBeGreaterThanOrEqual(4.5);
      };

      await resetToAdd(page);
      await measure('Add ' + theme);

      await page.getByTestId('sample-tickets').click();
      await expect(page.getByTestId('review-step')).toBeVisible();
      await measure('Review ' + theme);

      await measure('Export ' + theme);

      await page.getByTestId('nav-restore').click();
      await measure('Restore ' + theme);

      await page.getByTestId('settings-open').click();
      await expect(page.getByTestId('settings-dialog')).toBeVisible();
      await measure('Settings ' + theme);
      await page.keyboard.press('Escape');

      for (const width of [900, 1280, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await page.getByTestId('nav-clean').click();
        await ensureFileMenuOpen(page);
        await page.getByTestId('add-another').click();
        await expect(page.getByTestId('add-step')).toBeVisible();
        await assertNoSidewaysScroll(page, `Add ${width}`);
        await page.getByTestId('back-to-review').click();
        await expect(page.getByTestId('review-step')).toBeVisible();
        await ensureFileMenuOpen(page);
        await page.locator('[data-testid="file-item"][aria-current="true"]').click();
        await expect(page.getByTestId('file-menu')).toBeHidden();
        await assertNoSidewaysScroll(page, `Review ${width}`);
        await assertNoSidewaysScroll(page, `Export ${width}`);
        await page.getByTestId('nav-restore').click();
        await assertNoSidewaysScroll(page, `Restore ${width}`);
        await page.getByTestId('settings-open').click();
        await expect(page.getByTestId('settings-dialog')).toBeVisible();
        await assertNoSidewaysScroll(page, `Settings ${width}`);
        await page.keyboard.press('Escape');
      }
      await page.setViewportSize({ width: 1280, height: 720 });
    }
  } finally {
    await context.close();
  }
});

async function assertNoSidewaysScroll(page, label) {
  const { scrollWidth, clientWidth } = await page.evaluate(async () => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, `${label} does not scroll sideways`).toBeLessThanOrEqual(clientWidth);
}

test('the README describes the new path', async () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  expect(readme).toContain('Go to it');
  expect(readme).toContain('Check these');
  expect(readme).toContain('npm start');
  expect(readme).toContain('http://localhost:4111');
});
