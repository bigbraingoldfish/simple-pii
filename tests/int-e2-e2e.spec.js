// INT-E2 — end-to-end flows on every sample, locality, storage, accessibility,
// contrast, resize, and the README, driven through the page UI alone.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';



async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

async function ensureOriginal(page) {
  const btn = page.getByTestId('view-original');
  if ((await btn.count()) > 0 && (await btn.getAttribute('aria-pressed')) === 'false') {
    await btn.click();
    await page.evaluate(() => window.__pii && window.__pii.whenIdle && window.__pii.whenIdle());
  }
}

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const reference = JSON.parse(
  fs.readFileSync(path.join(root, 'fixtures/reference-values.json'), 'utf8')
);

const STORAGE_KEYS = [
  'simple-pii:notice:v1',
  'simple-pii:theme',
  'simple-pii:choices:v1',
];
const FORBIDDEN_IN_STORAGE = [
  'maria.gonzalez@example.com',
  'Maria Gonzalez',
  '4111 1111 1111 1111',
  'Summer2024!',
  'GB82 WEST',
  '123-45-6789',
];

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    baseURL: ORIGIN,
    ...options,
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
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, requests, consoleErrors, pageErrors };
}

function expectQuiet({ requests, consoleErrors, pageErrors }) {
  expect(consoleErrors, 'console errors').toEqual([]);
  expect(pageErrors, 'page errors').toEqual([]);
  expect(
    requests.filter((url) => url !== TEST_URL),
    'every request except the document itself'
  ).toEqual([]);
}

async function downloadTo(page, testId, targetPath) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(testId).click(),
  ]);
  const name = download.suggestedFilename();
  await download.saveAs(targetPath);
  return { name, text: fs.readFileSync(targetPath, 'utf8') };
}

// Runs in the page: collect accessible names, dialog contracts, and SVG labels.
function collectViolations() {
  const isVisible = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const cs = window.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  };
  const textOf = (el) => (el && el.textContent ? el.textContent.trim() : '');
  const resolveIds = (value) =>
    String(value || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => textOf(document.getElementById(id)))
      .join(' ')
      .trim();
  const nameOf = (el) => {
    const aria = (el.getAttribute('aria-label') || '').trim();
    if (aria) return aria;
    const byIds = resolveIds(el.getAttribute('aria-labelledby'));
    if (byIds) return byIds;
    if (el.id) {
      const labels = document.querySelectorAll('label[for]');
      for (const label of labels) {
        if (label.getAttribute('for') === el.id && textOf(label)) return textOf(label);
      }
    }
    const wrapping = el.closest('label');
    if (wrapping && textOf(wrapping)) return textOf(wrapping);
    const own = textOf(el);
    if (own) return own;
    const title = (el.getAttribute('title') || '').trim();
    if (title) return title;
    const alt = (el.getAttribute('alt') || '').trim();
    if (alt) return alt;
    return '';
  };

  const controls = [];
  for (const el of document.querySelectorAll(
    'button, input, select, textarea, [role="button"]'
  )) {
    if (!isVisible(el)) continue;
    controls.push({
      testid: el.getAttribute('data-testid'),
      tag: el.tagName.toLowerCase(),
      name: nameOf(el),
    });
  }

  const dialogs = [];
  for (const el of document.querySelectorAll('[role="dialog"]')) {
    if (!isVisible(el)) continue;
    const labelledby = (el.getAttribute('aria-labelledby') || '').trim();
    dialogs.push({
      testid: el.getAttribute('data-testid'),
      role: el.getAttribute('role'),
      modal: el.getAttribute('aria-modal'),
      labelledby,
      labelText: resolveIds(labelledby),
    });
  }

  const svgs = [];
  for (const el of document.querySelectorAll('svg')) {
    if (!isVisible(el)) continue;
    svgs.push({
      testid: el.getAttribute('data-testid'),
      hidden: el.getAttribute('aria-hidden') === 'true',
      hasTitle: Boolean(el.querySelector('title')),
    });
  }

  return { controls, dialogs, svgs };
}

function expectAccessible(snapshot, label) {
  const nameless = snapshot.controls.filter((c) => !c.name);
  expect(
    nameless,
    `${label}: every visible control has an accessible name`
  ).toEqual([]);
  const unlabelledSvg = snapshot.svgs.filter((s) => !s.hidden && !s.hasTitle);
  expect(
    unlabelledSvg,
    `${label}: every visible svg is aria-hidden or has a title`
  ).toEqual([]);
  for (const dialog of snapshot.dialogs) {
    expect(dialog.role, `${label}: dialog role`).toBe('dialog');
    expect(dialog.modal, `${label}: dialog aria-modal`).toBe('true');
    expect(dialog.labelledby, `${label}: dialog aria-labelledby`).not.toBe('');
    expect(dialog.labelText, `${label}: dialog label resolves to text`).not.toBe('');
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

async function ensureTheme(page, target) {
  const current = await page.evaluate(async () => document.documentElement.dataset.theme);
  if (current !== target) await page.getByTestId('theme-toggle').click();
  await expect
    .poll(() => page.evaluate(async () => document.documentElement.dataset.theme))
    .toBe(target);
}

async function expectNoSidewaysScroll(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(async () => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label} does not scroll sideways`).toBeLessThanOrEqual(innerWidth);
}

async function isVisible(page, testId) {
  return page.getByTestId(testId).isVisible();
}

async function closeIfOpen(page, testId) {
  if (await isVisible(page, testId)) await page.getByTestId(testId).click();
}

// Load a sample through the UI and wait until its review is on screen.
async function loadSampleThroughUi(page, key, fileName) {
  await page.getByTestId('nav-clean').click();
  await ensureFileMenuOpen(page);
  await page.getByTestId('add-another').click();
  await page.getByTestId('sample-' + key).click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.locator('#file-switcher-name')).toHaveText(fileName);
}

async function restoreThroughUi(page, cleanedText, expectedCount) {
  await page.getByTestId('nav-restore').click();
  await page.getByTestId('restore-input').fill(cleanedText);
  await page.getByTestId('restore-run').click();
  await expect(page.getByTestId('restore-stats')).toHaveText(
    `Restored ${expectedCount} placeholders.`
  );
  await expect(page.getByTestId('restore-unknown')).toBeHidden();
}

// ---------------------------------------------------------------------------
// The primary end-to-end test
// ---------------------------------------------------------------------------

test('every sample is loaded, decided, exported, and restored through the UI alone', async (
  { browser },
  testInfo
) => {
  const { context, page, requests, consoleErrors, pageErrors } = await openTestPage(browser);

  try {
    // ---------- Add step: accessibility + resize ----------
    await expect(page.getByTestId('add-step')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Add step');

    await page.setViewportSize({ width: 900, height: 800 });
    await expectNoSidewaysScroll(page, 'Add step at 900x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectNoSidewaysScroll(page, 'Add step at 1440x900');
    await page.setViewportSize({ width: 1280, height: 800 });

    // ---------- Part A: keyboard reaches the sample and loads it ----------
    await page.evaluate(async () => {
      document.body.setAttribute('tabindex', '-1');
      document.body.focus();
    });
    let reached = false;
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab');
      const testid = await page.evaluate(async () =>
        document.activeElement ? document.activeElement.getAttribute('data-testid') : null
      );
      if (testid === 'sample-tickets') {
        reached = true;
        break;
      }
    }
    expect(reached, 'Tab reaches sample-tickets').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.locator('#file-switcher-name')).toHaveText('support-tickets.csv');

    // ---------- Accessibility: Review and each dialog ----------
    expectAccessible(await page.evaluate(collectViolations), 'Review');

    await ensureOriginal(page);
    await page.getByTestId('hl').first().click();
    await expect(page.getByTestId('det-popover')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Review with finding popover open');
    await page.getByTestId('det-close').click();

    await page.getByTestId('check-open').click();
    await expect(page.getByTestId('check-panel')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Review with Check these open');
    await page.getByTestId('check-close').click();

    await page.getByTestId('term-open').click();
    await expect(page.getByTestId('term-dialog')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Review with term dialog open');
    await page.getByTestId('term-close').click();

    // ---------- Contrast in both themes (Review) ----------
    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      const tokens = await contrastTokens(page);
      expect(tokens.theme, `${theme} theme active`).toBe(theme);
      expect(
        ratio(tokens.text, tokens.bg),
        `${theme}: body text contrast`
      ).toBeGreaterThanOrEqual(7);
      expect(
        ratio(tokens.text2, tokens.surface),
        `${theme}: --text-2 on --surface contrast`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens.muted, tokens.surface),
        `${theme}: --muted on --surface contrast`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens.accentText, tokens.accent),
        `${theme}: primary button text contrast`
      ).toBeGreaterThanOrEqual(4.5);
    }

    // ---------- Resize: Review ----------
    for (const [width, height] of [
      [900, 800],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await expectNoSidewaysScroll(page, `Review at ${width}x${height}`);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    await expect(page.getByTestId('action-bar')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Export step');

    await page.getByTestId('nav-restore').click();
    await expect(page.getByTestId('screen-restore')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Restore screen');

    await page.getByTestId('nav-about').click();
    await expect(page.getByTestId('screen-about')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'About screen');

    await page.getByTestId('settings-open').click();
    await expect(page.getByTestId('settings-dialog')).toBeVisible();
    expectAccessible(await page.evaluate(collectViolations), 'Settings dialog open');
    await page.getByTestId('settings-close').click();

    // Back to the tickets review before deciding on its findings.
    await page.getByTestId('nav-clean').click();
    if (!(await page.getByTestId('review-step').isVisible())) {
      await ensureFileMenuOpen(page);
      await page.locator('[data-testid="file-item"][aria-current="true"]').click();
    }
    await page.getByTestId('check-open').click();
    const firstItem = page.getByTestId('check-item').first();
    await expect(firstItem.getByTestId('check-type')).toContainText(/card number/i);
    await page.keyboard.press('a');
    await expect(page.getByTestId('check-snippet').first()).toHaveText('Dallas');
    await page.keyboard.press('n');
    await expect(page.getByTestId('check-snippet').first()).toHaveText('Austin');
    await page.keyboard.press('n');
    await expect(page.getByTestId('status-blocked')).toBeHidden();
    await page.getByTestId('check-close').click();

    // ---------- Part B: export the tickets ----------
    await expect(page.getByTestId('status-blocked')).toBeHidden();
    await expect(page.getByTestId('download-clean')).toBeEnabled();
    await page.setViewportSize({ width: 900, height: 800 });
    await expectNoSidewaysScroll(page, 'Export at 900x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectNoSidewaysScroll(page, 'Export at 1440x900');
    await page.setViewportSize({ width: 1280, height: 800 });

    const cleanCsv = await downloadTo(
      page,
      'download-clean',
      testInfo.outputPath('support-tickets-clean.csv')
    );
    expect(cleanCsv.name).toBe('support-tickets-clean.csv');
    const reportJson = await downloadTo(
      page,
      'download-report-json',
      testInfo.outputPath('support-tickets-report.json')
    );
    expect(reportJson.name).toBe('support-tickets-report.json');

    const report = JSON.parse(reportJson.text);
    expect(report.summary.mustDecide).toBe(0);
    // The near-miss card is applied on top of the 116 values the sample already changes.
    expect(report.summary.changed).toBe(117);
    expect(report.summary.leftForReview).toBe(0);

    // ---------- Part C: restore the cleaned tickets ----------
    await restoreThroughUi(page, cleanCsv.text, reference.samples.tickets.placeholdersInOutput);

    // ---------- The other three samples, the same UI-only flow ----------
    const rest = [
      { key: 'customers', file: 'customer-list.csv', clean: 'customer-list-clean.csv' },
      { key: 'email', file: 'email-thread.txt', clean: 'email-thread-clean.txt' },
      { key: 'chats', file: 'chat-transcripts.jsonl', clean: 'chat-transcripts-clean.jsonl' },
    ];

    for (const sample of rest) {
      const reportName = sample.file.replace(/\.[^.]+$/, '-report.json');
      await loadSampleThroughUi(page, sample.key, sample.file);
      await expect(page.getByTestId('status-blocked')).toBeHidden();
      const clean = await downloadTo(
        page,
        'download-clean',
        testInfo.outputPath(sample.clean)
      );
      expect(clean.name).toBe(sample.clean);
      const reportFile = await downloadTo(
        page,
        'download-report-json',
        testInfo.outputPath(reportName)
      );
      expect(reportFile.name).toBe(reportName);
      await restoreThroughUi(
        page,
        clean.text,
        reference.samples[sample.key].placeholdersInOutput
      );
    }

    // ---------- Locality and storage over the whole flow ----------
    expectQuiet({ requests, consoleErrors, pageErrors });

    const storage = await page.evaluate(async () => ({
      keys: Object.keys(localStorage),
      dump: JSON.stringify(localStorage),
    }));
    for (const key of storage.keys) {
      expect(STORAGE_KEYS, `storage key ${key} is allowed`).toContain(key);
    }
    for (const value of FORBIDDEN_IN_STORAGE) {
      expect(storage.dump, `localStorage does not contain ${value}`).not.toContain(value);
    }
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// Negative control: prove the collectors actually detect broken markup
// ---------------------------------------------------------------------------

test('the collectors catch broken markup', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  try {
    await page.evaluate(async () => {
      const app = document.getElementById('app');
      const button = document.createElement('button');
      button.id = 'neg-nameless';
      button.setAttribute('data-testid', 'neg-nameless');
      button.textContent = '';
      const dialog = document.createElement('div');
      dialog.id = 'neg-dialog';
      dialog.setAttribute('data-testid', 'neg-dialog');
      dialog.setAttribute('role', 'dialog');
      dialog.style.width = '20px';
      dialog.style.height = '20px';
      dialog.style.position = 'fixed';
      dialog.style.top = '0';
      dialog.style.left = '0';
      app.appendChild(button);
      app.appendChild(dialog);
    });

    const broken = await page.evaluate(collectViolations);
    expect(
      broken.controls.filter((c) => c.testid === 'neg-nameless' && c.name === ''),
      'the nameless button is reported'
    ).toHaveLength(1);
    const reported = broken.dialogs.find((d) => d.testid === 'neg-dialog');
    expect(reported, 'the modal-less dialog is reported').toBeTruthy();
    expect(reported.modal, 'the dialog has no aria-modal').not.toBe('true');

    // A clean snapshot from the same page has none of those violations.
    await page.evaluate(async () => {
      document.getElementById('neg-nameless').remove();
      document.getElementById('neg-dialog').remove();
    });
    const repaired = await page.evaluate(collectViolations);
    expect(repaired.controls.filter((c) => !c.name)).toEqual([]);
    expect(repaired.dialogs.find((d) => d.testid === 'neg-dialog')).toBeUndefined();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// The contrast helper itself, and the README / source tree
// ---------------------------------------------------------------------------

test('the contrast helper returns the standard black-on-white ratio', async () => {
  const value = ratio('#000000', '#ffffff');
  expect(value).toBeGreaterThan(20.9);
  expect(value).toBeLessThan(21.1);
});

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

test('the README and source tree match the shipped fixtures', async () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  for (const needle of [
    '# Simple PII',
    'npm install',
    'npm start',
    'http://localhost:4111',
    'dist/index.html',
  ]) {
    expect(readme, `README contains ${needle}`).toContain(needle);
  }
  for (const paragraph of rules.notices.notice.paragraphs) {
    expect(readme, 'README contains the notice paragraph verbatim').toContain(paragraph);
  }
  for (const item of rules.notices.notChecked) {
    expect(readme, 'README contains the not-checked item verbatim').toContain(item);
  }

  const srcFiles = walk(path.join(root, 'src'));
  expect(srcFiles.length, 'src has files').toBeGreaterThan(0);
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, 'utf8');
    expect(
      text,
      `no src file mentions reference-values (${path.relative(root, file)})`
    ).not.toContain('reference-values');
  }
});
