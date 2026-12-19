import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { setTheme } from './helpers/ui.js';

const rules = JSON.parse(readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8'));
const TYPE_LABEL = Object.fromEntries(rules.catalog.map((c) => [c.type, c.label]));
import {
  openColumnsSheet,
  setColumnMode,
  closeColumnsSheet,
} from './helpers/rail.js';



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

async function openTestPage(browser, { viewport = { width: 1280, height: 720 } } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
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

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function loadTickets(page) {
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('grid')).toBeVisible();
}


async function readDownload(download) {
  const path = await download.path();
  return readFileSync(path);
}

const viewportMetrics = (page) =>
  page.evaluate(async () => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

test('the table keeps its sticky header and first column and the page never scrolls sideways', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  const metrics = await page.evaluate(async () => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollLeft = 0;
    window.scrollTo(0, 0);
    const th = document.querySelector('#grid th.grid-head');
    const wrapRect = wrap.getBoundingClientRect();
    wrap.scrollLeft = 200;
    const firstCol = document.querySelector('#grid .grid-first');
    return {
      thPosition: getComputedStyle(th).position,
      firstColLeft: firstCol.getBoundingClientRect().left,
      wrapLeft: wrapRect.left,
    };
  });
  expect(metrics.thPosition).toBe('sticky');
  expect(Math.abs(metrics.firstColLeft - metrics.wrapLeft)).toBeLessThanOrEqual(1);

  for (const width of [900, 1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    const m = await viewportMetrics(page);
    expect(m.scrollWidth, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(m.clientWidth);
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the findings and columns panels do not scroll inside themselves', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser, {
    viewport: { width: 1440, height: 900 },
  });
  await loadTickets(page);
  await expect(page.getByTestId('rail')).toBeVisible();

  const sizes = await page.evaluate(async () => {
    const out = {};
    const rail = document.getElementById('rail');
    const people = document.querySelector('[data-testid="rail-people"]');
    const numbers = document.querySelector('[data-testid="rail-numbers"]');
    const tools = document.querySelector('[data-testid="rail-tools"]');
    out.rail = { scrollHeight: rail.scrollHeight, clientHeight: rail.clientHeight };
    out.people = { hidden: people.hidden, scrollHeight: people.scrollHeight, clientHeight: people.clientHeight };
    out.numbers = { hidden: numbers.hidden, scrollHeight: numbers.scrollHeight, clientHeight: numbers.clientHeight };
    out.tools = { hidden: tools.hidden, scrollHeight: tools.scrollHeight, clientHeight: tools.clientHeight };
    return out;
  });
  for (const [key, size] of Object.entries(sizes)) {
    if (size.hidden) continue;
    expect(size.scrollHeight, `${key} scrolls inside itself`).toBe(size.clientHeight);
  }
  expect(sizes.people.hidden).toBe(false);
  expect(sizes.numbers.hidden).toBe(false);
  expect(sizes.tools.hidden).toBe(false);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('highlights are display only, untagged, and cleaned download equals output', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);
  await page.getByTestId('view-original').click();

  const metrics = await page.evaluate(async () => {
    const detections = await window.__pii.detections();
    return Array.from(document.querySelectorAll('[data-testid="hl"]')).map((hl) => {
      const before = getComputedStyle(hl, '::before');
      const after = getComputedStyle(hl, '::after');
      return {
        id: hl.getAttribute('data-id'),
        type: hl.getAttribute('data-type'),
        status: hl.getAttribute('data-status'),
        tag: hl.getAttribute('data-tag'),
        ariaLabel: hl.getAttribute('aria-label'),
        text: hl.textContent,
        nodes: hl.childNodes.length,
        firstType: hl.firstChild ? hl.firstChild.nodeType : 0,
        stray: Array.from(hl.querySelectorAll('*')).filter(
          (el) => el.tagName !== 'WBR' && el.tagName !== 'SPAN'
        ).length,
        before: before.content,
        after: after.content,
      };
    });
  });
  expect(metrics.length).toBeGreaterThan(20);
  const detections = await page.evaluate(async () => window.__pii.detections());
  const byId = new Map(detections.map((d) => [d.id, d]));
  for (const m of metrics) {
    const det = byId.get(m.id);
    expect(det, `detection for ${m.id}`).toBeTruthy();
    expect(m.tag, 'no data-tag attribute').toBeNull();
    expect(m.before === 'none' || m.before === 'normal', 'no ::before content').toBe(true);
    expect(m.text).toBe(det.value);
    // A table highlight may hold <wbr> break points and no-break segment spans;
    // it holds no other elements and its text stays exactly the detection value.
    expect(m.nodes).toBeGreaterThan(0);
    expect(m.stray).toBe(0);
    expect([1, 3]).toContain(m.firstType);
    expect(m.ariaLabel).toContain('confidence');
    expect(m.ariaLabel).toContain(TYPE_LABEL[m.type]);
    if (m.status === 'pending') {
      expect(m.after).not.toBe('none');
      expect(m.after).not.toBe('normal');
      expect(m.after).toContain('?');
    } else {
      expect(m.after === 'none' || m.after === 'normal').toBe(true);
    }
  }

  // Locked type chip label and its size.
  const chip = page.getByTestId('rail-chip').first();
  await expect(chip.locator('.rail-label')).toHaveText('Password or secret key');
  await expect(chip.locator('[data-testid="rail-count"]')).toHaveText('3 found');
  await expect(chip.locator('[data-testid="rail-treatment"]')).toHaveText('Removed');
  await expect(page.locator('[data-testid="rail-meta"], [data-testid="rail-rule"]')).toHaveCount(0);
  const chipFontSize = await chip.evaluate(async (el) => parseFloat(getComputedStyle(el).fontSize));
  expect(chipFontSize).toBe(13);

  // Cleaned download bytes equal the __pii output bytes.
  const pending = await page.evaluate(async () =>
    window.__pii.detections().filter((d) => d.status === 'pending')
  );
  for (const det of pending) {
    await page.evaluate(async (id) => await window.__pii.decide(id, 'apply'), det.id);
  }
  expect(await page.evaluate(async () => window.__pii.canExport().ok)).toBe(true);
  await expect(page.getByTestId('download-clean')).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  const bytes = await readDownload(download);
  const out = await page.evaluate(async () => window.__pii.output());
  expect(new TextDecoder().decode(bytes)).toBe(out.text);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('a skipped column looks skipped and changes nothing on disk', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);
  await expect(page.getByTestId('rail')).toBeVisible();

  const target = await page.evaluate(async () => {
    const dets = window.__pii.detections();
    const cols = window.__pii.columns();
    let best = cols[0].index;
    let bestCount = -1;
    for (const c of cols) {
      const n = dets.filter((d) => d.col === c.index).length;
      if (n > bestCount) {
        bestCount = n;
        best = c.index;
      }
    }
    return { col: best, findings: bestCount, detected: window.__pii.summary().detected };
  });
  expect(target.findings).toBeGreaterThan(0);

  await openColumnsSheet(page);
  await setColumnMode(page, '[data-testid="column-mode"][data-col="' + target.col + '"]', 'SKIP');
  await closeColumnsSheet(page);

  await expect(page.getByTestId('column-filter')).toBeVisible();
  if ((await page.locator('#grid th[data-col="' + target.col + '"]').count()) === 0) {
    await page.getByTestId('show-all-columns').click();
  }
  await expect(page.getByTestId('show-all-columns')).toHaveAttribute('aria-pressed', 'true');
  const header = page.locator('#grid th[data-col="' + target.col + '"]');
  await expect(header).toContainText('Not changed');
  const skippedCells = page.locator('#grid td[data-col="' + target.col + '"]');
  expect(await skippedCells.count()).toBeGreaterThan(0);
  const classes = await skippedCells.evaluateAll((els) => els.map((el) => el.className));
  expect(classes.every((c) => c.includes('is-skipped'))).toBe(true);

  const colours = await page.evaluate(async (col) => {
    const skipped = document.querySelector(`#grid td[data-col="${col}"]`);
    const other = document.querySelector(`#grid td[data-col]:not([data-col="${col}"])`);
    return {
      skipped: getComputedStyle(skipped).color,
      other: other ? getComputedStyle(other).color : '',
    };
  }, target.col);
  expect(colours.other).not.toBe('');
  expect(colours.skipped).not.toBe(colours.other);

  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(
    target.detected - target.findings
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('keyboard order and Skip to table', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  await page.getByTestId('go-to-decision').focus();
  await page.getByTestId('go-to-decision').focus();
  let landed = null;
  for (let i = 0; i < 80; i += 1) {
    await page.keyboard.press('Tab');
    landed = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? el.getAttribute('data-testid') : null;
    });
    if (landed === 'decide-change') break;
  }
  expect(landed).toBe('decide-change');

  await page.getByTestId('skip-to-table').focus();
  await page.keyboard.press('Enter');
  expect(
    await page.evaluate(async () => document.activeElement === document.getElementById('grid'))
  ).toBe(true);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('plain text has no column panel and no zero count', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await page.evaluate(async () => window.__pii.loadText('note.txt', 'nothing sensitive here\n'));
  await expect(page.getByTestId('needs-you')).toHaveCount(0);

  expect(await page.locator('[data-testid="columns-open"]').count()).toBe(0);

  const text = await page.locator('body').innerText();
  expect(text).not.toContain('worth a look');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('no sideways scroll in either theme, and tags stay readable in the dark', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  for (const width of [900, 1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    const m = await viewportMetrics(page);
    expect(m.scrollWidth, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(m.clientWidth);
  }

  await page.setViewportSize({ width: 1280, height: 720 });
  await setTheme(page, 'dark');
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');

  const layout = await page.evaluate(async () => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollTop = 0;
    const rows = Array.from(document.querySelectorAll('#grid tbody tr')).filter((r) => {
      const b = r.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    }).length;
    const clamp = document.querySelector('#grid td .cell-clamp');
    return { rows, clamp: clamp ? getComputedStyle(clamp).webkitLineClamp : null };
  });
  expect(layout.rows).toBeGreaterThanOrEqual(3);
  expect(layout.clamp).toBe('3');

  const noTags = await page.evaluate(async () =>
    Array.from(document.querySelectorAll('[data-testid="hl"]')).every((hl) => {
      const before = getComputedStyle(hl, '::before');
      return hl.getAttribute('data-tag') === null && (before.content === 'none' || before.content === 'normal');
    })
  );
  expect(noTags).toBe(true);

  for (const width of [900, 1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    const m = await viewportMetrics(page);
    expect(m.scrollWidth, `no sideways scroll (dark) at ${width}px`).toBeLessThanOrEqual(
      m.clientWidth
    );
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
