// UI-E57 — Truncation sweep: no cut-off label on any screen, width or theme.
// Walks Home, every sample in both views, the workspace detail states, the
// Saved panel, every dialog, Put values back and About at five widths in both
// themes, measuring every visible text-bearing element for clipped labels and
// sideways scroll.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { encryptKey } from '../src/engine/keyfile.js';
import { ensureRailOpen, clearTypeFilter, closeRailSheet, closeRailX, openColumnsSheet, closeColumnsSheet } from './helpers/rail.js';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const WIDTHS = [390, 1024, 1280, 1440, 1920];
const THEMES = ['light', 'dark'];
const ALLOWED_IDS = [
  'file-switcher-name',
  'file-switcher-meta',
  'restore-source-select',
  'key-file-name',
];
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

async function openSweepPage(browser, { width, height = 900, theme }) {
  const context = await browser.newContext({
    viewport: { width, height },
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
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean({ consoleErrors, pageErrors, requests }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function gotoNav(page, testid) {
  const link = page.getByTestId(testid);
  if (!(await link.isVisible())) {
    await page.getByTestId('nav-menu').click();
  }
  await link.click();
}

// Single self-contained in-page measurement. No page-side globals.
async function measure(page) {
  return page.evaluate((allowed) => {
    const ALLOWED = new Set(allowed);
    const SKIP = [
      '.visually-hidden',
      '.skip-to-table',
      '[hidden]',
      '[aria-hidden="true"]',
      '#grid td',
      '#grid th',
      '#doc',
      '.doc',
      '#demo-card',
      '.hl',
      '.out',
      'pre',
      'code',
      'textarea',
      'input',
      'select option',
      'svg',
      'style',
      'script',
      'noscript',
    ].join(', ');
    const truncated = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.id && ALLOWED.has(el.id)) continue;
      if (el.closest(SKIP)) continue;
      const hasDirectText = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && n.textContent.trim()
      );
      if (!hasDirectText) continue;
      if (el.getClientRects().length === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue;

      const kinds = [];
      if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        kinds.push('ellipsis');
      }
      if (
        (cs.overflowX === 'hidden' || cs.overflowX === 'clip') &&
        cs.whiteSpace === 'nowrap' &&
        el.scrollWidth > el.clientWidth + 1
      ) {
        kinds.push('clipped');
      }
      if (
        (cs.overflowY === 'hidden' || cs.overflowY === 'clip') &&
        el.scrollHeight > el.clientHeight + 1
      ) {
        kinds.push('clipped-y');
      }
      if (kinds.length === 0) continue;
      for (const kind of kinds) {
        truncated.push({
          kind,
          tag: el.tagName,
          id: el.id || '',
          testid: el.getAttribute('data-testid') || '',
          cls:
            el.className && el.className.baseVal !== undefined
              ? ''
              : String(el.className || ''),
          text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 80),
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
        });
      }
    }
    // A <select> has no direct text node and Chromium reports
    // scrollWidth === clientWidth for it, so measure the selected option's
    // text with a canvas using the select's own computed font and compare it
    // to the select's usable text box (content width minus the native arrow).
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const ARROW_ALLOWANCE = 18;
    for (const el of document.querySelectorAll('select')) {
      if (el.id && ALLOWED.has(el.id)) continue;
      if (el.getClientRects().length === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue;
      const opt = el.options[el.selectedIndex];
      if (!opt) continue;
      const text = opt.text.trim();
      if (!text) continue;
      ctx.font =
        cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      const textWidth = ctx.measureText(text).width;
      const boxWidth =
        el.clientWidth -
        parseFloat(cs.paddingLeft || '0') -
        parseFloat(cs.paddingRight || '0') -
        ARROW_ALLOWANCE;
      if (textWidth > boxWidth + 1) {
        truncated.push({
          kind: 'select-option',
          tag: el.tagName,
          id: el.id || '',
          testid: el.getAttribute('data-testid') || '',
          cls:
            el.className && el.className.baseVal !== undefined
              ? ''
              : String(el.className || ''),
          text: text.slice(0, 80),
          clientWidth: el.clientWidth,
          scrollWidth: Math.round(textWidth),
          clientHeight: el.clientHeight,
          scrollHeight: el.clientHeight,
        });
      }
    }
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    return {
      truncated,
      sideways: scrollWidth > innerWidth + 1,
      scrollWidth,
      innerWidth,
    };
  }, ALLOWED_IDS);
}

async function assertSweep(page, label) {
  const r = await measure(page);
  expect(
    r.truncated,
    label + ' truncated: ' + JSON.stringify(r.truncated, null, 2)
  ).toEqual([]);
  expect(
    r.sideways,
    label +
      ' sideways scroll: scrollWidth ' +
      r.scrollWidth +
      ' vs innerWidth ' +
      r.innerWidth
  ).toBe(false);
}

async function assertExceptionTitles(page) {
  for (const id of ['file-switcher-name', 'file-switcher-meta', 'key-file-name']) {
    const loc = page.locator('#' + id);
    if ((await loc.count()) > 0 && (await loc.first().isVisible())) {
      const r = await loc.first().evaluate((el) => ({
        title: el.getAttribute('title'),
        text: el.textContent.trim(),
      }));
      expect(r.title, id + ' title should match its text').toBe(r.text);
    }
  }
  const sel = page.locator('#restore-source-select');
  if ((await sel.count()) > 0 && (await sel.first().isVisible())) {
    const r = await sel.first().evaluate((el) => ({
      title: el.getAttribute('title'),
      text: el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : '',
    }));
    expect(r.title, 'restore-source-select title should match the selected option').toBe(r.text);
  }
}

async function loadSample(page, key) {
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
    await window.__pii.whenIdle();
  }, key);
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => location.hash === '#/files');
}

async function settle(page) {
  await page.evaluate(() => window.__pii.whenIdle());
}

// The column-mode select shows the currently selected option's label, so a
// long option only truncates once it is chosen. Walk every mode the control
// offers, measure while each is selected, then put the column back to auto.
async function sweepColumnModes(page, label) {
  const sel = page.locator('#columns-sheet select.column-mode').first();
  if ((await sel.count()) === 0) return;
  for (const mode of ['SKIP', 'OMIT', 'TEXT', 'auto']) {
    if ((await sel.locator('option[value="' + mode + '"]').count()) === 0) continue;
    await sel.selectOption(mode);
    await settle(page);
    await assertSweep(page, label + ' columns sheet mode ' + mode);
  }
}

async function walkScreens(page, label) {
  await assertSweep(page, label + ' home');
  await page.getByTestId('sample-tickets').waitFor();

  for (const key of ['tickets', 'customers', 'email', 'chats']) {
    await loadSample(page, key);
    await assertSweep(page, label + ' ' + key + ' original');
    await page.getByTestId('view-clean').click();
    await settle(page);
    await assertSweep(page, label + ' ' + key + ' cleaned');
    await page.getByTestId('view-original').click();
    await settle(page);
  }

  // Workspace detail states, once per walk on the tickets sample.
  await loadSample(page, 'tickets');

  // (a) selected type
  await ensureRailOpen(page);
  await page.locator('[data-testid="rail-type"]').first().locator('[data-testid="rail-type-head"]').click();
  await settle(page);
  await closeRailSheet(page);
  await assertSweep(page, label + ' selected type');
  await clearTypeFilter(page);

  // (b) kept type
  await page.evaluate(async () => {
    await window.__pii.setTreatment('ADDRESS', 'keep');
    await window.__pii.whenIdle();
  });
  await ensureRailOpen(page);
  await assertSweep(page, label + ' kept type');
  await page.evaluate(async () => {
    await window.__pii.setTreatment('ADDRESS', 'placeholder');
    await window.__pii.whenIdle();
  });
  await closeRailX(page);

  // (c) Column settings, with every column mode selected in turn
  await openColumnsSheet(page);
  await assertSweep(page, label + ' columns sheet');
  await sweepColumnModes(page, label);
  await closeColumnsSheet(page);
  await closeRailX(page);
}

async function downloadClean(page) {
  await page.evaluate(async () => {
    const restricted = [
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
    for (let guard = 0; guard < 200; guard += 1) {
      const pending = window.__pii
        .detections()
        .find((d) => d.status === 'pending' && restricted.includes(d.type));
      if (!pending) break;
      await window.__pii.decide(pending.id, 'apply');
    }
    await window.__pii.whenIdle();
  });
  const dl = page.waitForEvent('download');
  await page.locator('[data-testid="download-clean"]:visible').first().click();
  await confirmKept(page);
  await dl;
  await expect(page.getByTestId('done-panel')).toBeVisible();
}

async function walkDialogs(page, label) {
  // Saved panel for tickets, then a second cleaned source for customers.
  await downloadClean(page);
  await assertSweep(page, label + ' saved panel');
  await assertExceptionTitles(page);
  await page.getByTestId('done-back').click();
  await expect(page.getByTestId('done-panel')).toBeHidden();

  await loadSample(page, 'customers');
  await downloadClean(page);
  await assertSweep(page, label + ' saved panel');
  await assertExceptionTitles(page);
  await page.getByTestId('done-back').click();
  await expect(page.getByTestId('done-panel')).toBeHidden();

  // (1) settings-dialog
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await assertSweep(page, label + ' settings dialog');
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  // (2) term-dialog
  await page.evaluate(async () => {
    await window.__pii.addTerm('North America Enterprise Support Division', 'TERM');
    await window.__pii.whenIdle();
  });
  await ensureRailOpen(page);
  await page.getByTestId('term-open').click();
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await assertSweep(page, label + ' term dialog');
  await page.getByTestId('term-close').click();
  await expect(page.getByTestId('term-dialog')).toBeHidden();
  await closeRailX(page);

  // (3) columns-sheet
  await ensureRailOpen(page);
  await page.getByTestId('columns-open').click();
  await expect(page.getByTestId('columns-sheet')).toBeVisible();
  await assertSweep(page, label + ' columns dialog');
  await sweepColumnModes(page, label);
  await closeColumnsSheet(page);
  await closeRailX(page);

  // (4) kept-confirm
  await page.evaluate(async () => {
    await window.__pii.setTreatment('NAME', 'keep');
    await window.__pii.whenIdle();
  });
  await page.locator('[data-testid="download-clean"]:visible').first().click();
  await expect(page.getByTestId('kept-confirm')).toBeVisible();
  await assertSweep(page, label + ' kept confirm');
  await page.getByTestId('kept-confirm-cancel').click();
  await expect(page.getByTestId('kept-confirm')).toBeHidden();
  await page.evaluate(async () => {
    await window.__pii.setTreatment('NAME', 'placeholder');
    await window.__pii.whenIdle();
  });

  // (5) key-dialog
  await downloadClean(page);
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await assertSweep(page, label + ' key dialog');
  await page.getByTestId('key-cancel').click();
  await expect(page.getByTestId('key-dialog')).toBeHidden();
  await page.getByTestId('done-back').click();
  await expect(page.getByTestId('done-panel')).toBeHidden();
}

async function walkRestore(page, label, testInfo) {
  await gotoNav(page, 'nav-restore');
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await assertSweep(page, label + ' restore empty');

  await page.getByTestId('restore-input').fill('Hi [NAME_1], your code is [EMAIL_1]. Reply to [NAME_9].');
  await settle(page);
  await assertSweep(page, label + ' restore with answer');

  await page.getByTestId('restore-key-link').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();
  await assertSweep(page, label + ' key panel');

  const keyText = await encryptKey(
    [
      ['[NAME_1]', 'Jane Doe'],
      ['[EMAIL_1]', 'jane.doe@example.com'],
    ],
    'correct horse battery',
    { iterations: 600000, now: '2026-03-02T09:00:00.000Z' }
  );
  const keyPath = testInfo.outputPath(
    'support-tickets-restore-key-for-the-north-america-region-2026-03-02.json'
  );
  fs.writeFileSync(keyPath, keyText);
  await page.getByTestId('key-file').setInputFiles(keyPath);
  await assertSweep(page, label + ' key chosen');
  await assertExceptionTitles(page);
  await page.getByTestId('key-pass').fill('correct horse battery');
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeHidden({ timeout: 30000 });
  await expect(page.getByTestId('restore-source')).toContainText('Using restore key');
  await assertSweep(page, label + ' restored from key');
}

async function walkAbout(page, label) {
  await gotoNav(page, 'nav-about');
  await expect(page.getByTestId('screen-about')).toBeVisible();
  await assertSweep(page, label + ' about');
  await page.evaluate(() => {
    document.querySelectorAll('#screen-about details').forEach((d) => {
      d.open = true;
    });
  });
  await assertSweep(page, label + ' about expanded');
}

test.describe('UI-E57 truncation sweep', () => {
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test('no cut-off labels at ' + width + 'px in ' + theme, async ({ browser }, testInfo) => {
        test.slow();
        const { context, page, consoleErrors, pageErrors, requests } = await openSweepPage(
          browser,
          { width, theme }
        );
        const label = width + 'px ' + theme;
        try {
          await walkScreens(page, label);
          await walkDialogs(page, label);
          await walkRestore(page, label, testInfo);
          await walkAbout(page, label);
          expectClean({ consoleErrors, pageErrors, requests });
        } finally {
          await context.close();
        }
      });
    }
  }

  test('the sweep catches a forced truncation', async ({ browser }) => {
    const { context, page, consoleErrors, pageErrors, requests } = await openSweepPage(browser, {
      width: 1280,
      theme: 'light',
    });
    try {
      await page.evaluate(() => {
        const el = document.createElement('div');
        el.id = 'probe-cut';
        el.style.cssText =
          'width: 80px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; position: fixed; top: 0; left: 0;';
        el.textContent = 'a label far too long for its box';
        document.body.appendChild(el);
      });
      const withProbe = await measure(page);
      const hit = withProbe.truncated.find((t) => t.id === 'probe-cut');
      expect(hit, 'probe should be reported').toBeTruthy();
      expect(hit.kind).toBe('ellipsis');

      await page.evaluate(() => {
        const el = document.getElementById('probe-cut');
        if (el) el.remove();
      });
      await page.evaluate(() => {
        const sel = document.createElement('select');
        sel.id = 'probe-select';
        sel.className = 'column-mode';
        sel.style.cssText =
          'width: 90px; min-width: 0; max-width: none; text-overflow: ellipsis; white-space: nowrap;';
        const opt = document.createElement('option');
        opt.text = 'Send as written (not checked)';
        sel.appendChild(opt);
        document.body.appendChild(sel);
      });
      const withSelectProbe = await measure(page);
      const selectHit = withSelectProbe.truncated.find((t) => t.id === 'probe-select');
      expect(selectHit, 'a select whose option text does not fit should be reported').toBeTruthy();
      expect(selectHit.kind).toBe('select-option');

      await page.evaluate(() => {
        const sel = document.getElementById('probe-select');
        if (sel) sel.remove();
      });
      const after = await measure(page);
      expect(after.truncated.find((t) => t.id === 'probe-cut')).toBeFalsy();
      expect(after.truncated.find((t) => t.id === 'probe-select')).toBeFalsy();
      expectClean({ consoleErrors, pageErrors, requests });
    } finally {
      await context.close();
    }
  });
});
