import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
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

// The display-only type tags rendered by `hl::before` (see src/ui/review.js).
const TAGS = {
  SECRET: 'SECRET',
  GIFT_CARD: 'GIFT',
  CARD_NUMBER: 'CARD',
  CARD_CVV: 'CVV',
  PIN: 'PIN',
  IBAN: 'IBAN',
  BANK_ACCOUNT: 'BANK',
  SSN: 'SSN',
  NINO: 'NI',
  CARD_EXPIRY: 'EXPIRY',
  BANK_CODE: 'ROUTING',
  EMAIL: 'EMAIL',
  PHONE: 'PHONE',
  ADDRESS: 'ADDRESS',
  POSTCODE: 'POSTCODE',
  DOB: 'DOB',
  IP: 'IP',
  URL: 'LINK',
  NAME: 'NAME',
  ID: 'ID',
  TERM: 'TERM',
};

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

const tagMetrics = async (page) => {
  const btn = page.getByTestId('view-original');
  if ((await btn.count()) > 0 && (await btn.getAttribute('aria-pressed')) === 'false') {
    await btn.click();
  }
  return page.evaluate(async () => {
    const parse = (color) => {
      const nums = (color || '').match(/[\d.]+/g);
      return nums ? nums.slice(0, 3).map(Number) : [0, 0, 0];
    };
    const luminance = (rgb) => {
      const channel = rgb.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
    };
    const contrast = (a, b) => {
      const la = luminance(parse(a));
      const lb = luminance(parse(b));
      const hi = Math.max(la, lb);
      const lo = Math.min(la, lb);
      return (hi + 0.05) / (lo + 0.05);
    };
    return Array.from(document.querySelectorAll('[data-testid="hl"]')).map((hl) => {
      const cs = getComputedStyle(hl, '::before');
      return {
        id: hl.getAttribute('data-id'),
        type: hl.getAttribute('data-type'),
        tag: hl.getAttribute('data-tag'),
        content: cs.content,
        fontSize: parseFloat(cs.fontSize),
        contrast: contrast(cs.color, cs.backgroundColor),
        text: hl.textContent,
      };
    });
  });
};

test('many compact rows with a sticky header and first column', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  const before = await page.evaluate(async () => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollLeft = 0;
    window.scrollTo(0, 0);
    const rows = Array.from(document.querySelectorAll('#grid tbody tr'));
    const inView = rows.filter((r) => {
      const b = r.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    });
    return {
      visibleRows: inView.length,
      firstRowHeight: rows[0].getBoundingClientRect().height,
      firstRowTop: rows[0].getBoundingClientRect().top,
      firstColLeft: document.querySelector('#grid .grid-first').getBoundingClientRect().left,
    };
  });
  expect(before.visibleRows).toBeGreaterThanOrEqual(6);
  expect(before.firstRowHeight).toBeLessThanOrEqual(48);

  const after = await page.evaluate(async () => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollLeft = 200;
    window.scrollTo(0, 200);
    const firstRow = document.querySelector('#grid tbody tr');
    const head = document.querySelector('#grid th.grid-head');
    return {
      headBottom: head.getBoundingClientRect().bottom,
      firstRowTop: firstRow.getBoundingClientRect().top,
      firstColLeft: document.querySelector('#grid .grid-first').getBoundingClientRect().left,
      scrolled: { top: window.scrollY, left: wrap.scrollLeft },
    };
  });
  expect(after.scrolled.left).toBeGreaterThan(0);
  expect(after.headBottom).toBeGreaterThan(0);
  expect(after.firstRowTop).toBeLessThan(before.firstRowTop);
  expect(Math.abs(after.firstColLeft - before.firstColLeft)).toBeLessThanOrEqual(1);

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

test('type tags are visible, labelled and display only', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  const tags = await tagMetrics(page);
  expect(tags.length).toBeGreaterThan(20);
  const detections = await page.evaluate(async () => window.__pii.detections());
  const byId = new Map(detections.map((d) => [d.id, d]));
  for (const t of tags) {
    expect(TAGS[t.type], `known type for ${t.type}`).toBeTruthy();
    expect(t.tag).toBe(TAGS[t.type]);
    expect(t.content).toBe('"' + t.tag + '"');
    expect(t.fontSize).toBeGreaterThanOrEqual(10);
    expect(t.contrast).toBeGreaterThanOrEqual(4.5);
    const det = byId.get(t.id);
    expect(det).toBeTruthy();
    expect(t.text).toBe(det.value);
  }

  // Locked type chip label and its size.
  const chip = page.getByTestId('rail-chip').first();
  await expect(chip).toHaveText('Password or secret key 3, removed');
  const chipFontSize = await chip.evaluate(async (el) => parseFloat(getComputedStyle(el).fontSize));
  expect(chipFontSize).toBe(13);

  // Each highlight holds exactly its detected value as a single text node: the
  // tag lives in CSS, not in the DOM text, so it cannot reach any output.
  const nodes = await page.evaluate(async () =>
    Array.from(document.querySelectorAll('[data-testid="hl"]')).map((hl) => ({
      text: hl.textContent,
      nodes: hl.childNodes.length,
      firstType: hl.firstChild ? hl.firstChild.nodeType : 0,
    }))
  );
  for (const n of nodes) {
    expect(n.nodes).toBe(1);
    expect(n.firstType).toBe(3);
  }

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

  const header = page.locator('#grid th').nth(target.col);
  await expect(header).toContainText('Not changed');
  const skippedCells = page.locator('#grid td[data-col="' + target.col + '"]');
  expect(await skippedCells.count()).toBeGreaterThan(0);
  const classes = await skippedCells.evaluateAll((els) => els.map((el) => el.className));
  expect(classes.every((c) => c.includes('is-skipped'))).toBe(true);

  const colours = await page.evaluate(async (col) => {
    const skipped = document.querySelector(`#grid td[data-col="${col}"]`);
    const other = document.querySelector(`#grid td[data-col="${col === 0 ? 1 : 0}"]`);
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

  await page.getByTestId('skip-to-table').click();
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
  await page.getByTestId('theme-toggle').click();
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');

  const rows = await page.evaluate(async () => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollTop = 0;
    return Array.from(document.querySelectorAll('#grid tbody tr')).filter((r) => {
      const b = r.getBoundingClientRect();
      return b.top >= 0 && b.bottom <= window.innerHeight;
    }).length;
  });
  expect(rows).toBeGreaterThanOrEqual(6);

  const tags = await tagMetrics(page);
  for (const t of tags) {
    expect(t.fontSize).toBeGreaterThanOrEqual(10);
    expect(t.contrast).toBeGreaterThanOrEqual(4.5);
  }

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
