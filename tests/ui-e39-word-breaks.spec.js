// UI-E39 — No breaks inside a word in table cells: values break only after
// @, ., / or _ or at spaces; columns sized for the longest segment; round 5
// screenshot set saved.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';
import { ensureRailOpen } from './helpers/rail.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const SHOTS = path.join(root, 'test-results/round5');
const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];

async function openPage(browser, viewport = { width: 1280, height: 720 }) {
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

async function loadSample(page, key) {
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
    await window.__pii.whenIdle();
  }, key);
}

async function loadTickets(page) {
  await loadSample(page, 'tickets');
}

test('table highlights break only at natural points at three widths', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, VIEWPORTS[1]);
  try {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      for (const sample of ['tickets', 'customers']) {
        await loadSample(page, sample);
        await expect(page.getByTestId('review-step')).toBeVisible();
        await expect(page.getByTestId('grid')).toBeVisible();
        await page.getByTestId('view-original').click();
        await page.evaluate(() => document.fonts.ready);

        const result = await page.evaluate(() => {
          const BREAK = new Set(['@', '.', '/', '_']);
          const violations = [];
          const marks = Array.from(document.querySelectorAll('[data-testid="grid"] td .hl'));
          const dets = window.__pii.detections();
          const byId = new Map(dets.map((d) => [d.id, d]));

          const segments = (s) => {
            const out = [];
            let start = 0;
            for (let i = 0; i < s.length; i++) {
              if (BREAK.has(s[i])) {
                out.push({ text: s.slice(start, i + 1), start, end: i + 1 });
                start = i + 1;
              } else if (/\s/.test(s[i])) {
                if (i > start) out.push({ text: s.slice(start, i), start, end: i });
                start = i + 1;
              }
            }
            if (start < s.length) out.push({ text: s.slice(start), start, end: s.length });
            return out;
          };

          for (const el of marks) {
            const det = byId.get(el.dataset.id);
            const text = el.textContent;
            if (!det) {
              violations.push({ id: el.dataset.id, reason: 'missing detection' });
              continue;
            }
            if (text !== det.value) {
              violations.push({ id: det.id, reason: 'text mismatch', text, value: det.value });
              continue;
            }
            if (text.includes('\u200b')) {
              violations.push({ id: det.id, reason: 'zero width space' });
            }
            const expectedWbr = Array.from(text).filter((c) => BREAK.has(c)).length;
            const wbrCount = el.querySelectorAll('wbr').length;
            if (wbrCount !== expectedWbr) {
              violations.push({ id: det.id, reason: 'wbr count', wbrCount, expectedWbr });
            }

            // Range rects: every segment must sit on one line.
            const textNodes = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let node;
            let total = 0;
            while ((node = walker.nextNode())) {
              textNodes.push({ node, start: total, end: total + node.data.length });
              total += node.data.length;
            }
            const rangeAt = (s, e) => {
              const r = document.createRange();
              let setStart = false;
              for (const tn of textNodes) {
                if (!setStart && s >= tn.start && s < tn.end) {
                  r.setStart(tn.node, s - tn.start);
                  setStart = true;
                }
                if (setStart && e > tn.start && e <= tn.end) {
                  r.setEnd(tn.node, e - tn.start);
                  break;
                }
              }
              return r;
            };
            for (const seg of segments(text)) {
              if (!seg.text) continue;
              const r = rangeAt(seg.start, seg.end);
              const rects = Array.from(r.getClientRects()).filter((x) => x.width > 0);
              if (rects.length === 0) {
                violations.push({ id: det.id, reason: 'empty rect', seg: seg.text });
                continue;
              }
              const tops = new Set(rects.map((x) => Math.round(x.top)));
              if (tops.size !== 1) {
                violations.push({ id: det.id, reason: 'segment wrapped', seg: seg.text, tops: [...tops] });
              }
            }
          }

          const td = document.querySelector('#grid td');
          const cs = td ? getComputedStyle(td) : null;
          const pageFits =
            document.documentElement.scrollWidth <= document.documentElement.clientWidth;

          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          ctx.font = '400 13px "IBM Plex Sans"';
          const below = [];
          for (const cell of Array.from(document.querySelectorAll('#grid tbody tr:first-child td'))) {
            if (!cell.dataset.col) continue;
            const col = Number(cell.dataset.col);
            let maxSegWidth = 0;
            for (const d of dets) {
              if (typeof d.col !== 'number' || d.col !== col) continue;
              for (const seg of segments(d.value)) {
                const w = ctx.measureText(seg.text).width;
                if (w > maxSegWidth) maxSegWidth = w;
              }
            }
            if (maxSegWidth === 0) continue;
            const actual = parseFloat(cell.style.minWidth);
            const expectedLowerBound = Math.ceil(Math.min(200, maxSegWidth)) + 16;
            if (!(actual >= expectedLowerBound)) {
              below.push({ col, actual, expectedLowerBound });
            }
          }

          return {
            violations,
            tdBreakWord: cs ? cs.overflowWrap : null,
            tdWordBreak: cs ? cs.wordBreak : null,
            pageFits,
            below,
          };
        });

        expect(result.violations).toEqual([]);
        expect(result.tdBreakWord).toBe('break-word');
        expect(result.tdWordBreak).toBe('normal');
        expect(result.pageFits).toBe(true);
        expect(result.below).toEqual([]);
      }
    }
  } finally {
    expectClean(consoleErrors, pageErrors, requests);
    await context.close();
  }
});

test('column minimums are the same in both views', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, { width: 1440, height: 900 });
  try {
    await loadTickets(page);
    await page.getByTestId('view-original').click();
    const original = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#grid tbody tr:first-child td')).map((td) => [
        td.dataset.col,
        td.style.minWidth,
      ])
    );
    await page.getByTestId('view-clean').click();
    await expect(page.getByTestId('grid')).toBeVisible();
    const clean = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#grid tbody tr:first-child td')).map((td) => [
        td.dataset.col,
        td.style.minWidth,
      ])
    );
    expect(clean).toEqual(original);
  } finally {
    expectClean(consoleErrors, pageErrors, requests);
    await context.close();
  }
});

test('round 5 screenshot set is saved', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });

  for (const theme of ['light', 'dark']) {
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, { width: 1440, height: 900 });
    try {
      if (theme === 'dark') {
        await setTheme(page, 'dark');
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      }
      await page.screenshot({ path: path.join(SHOTS, `home-${theme}-1440.png`) });
      await loadTickets(page);
      await expect(page.getByTestId('review-step')).toBeVisible();
      await page.getByTestId('view-original').click();
      await page.screenshot({ path: path.join(SHOTS, `workspace-original-${theme}-1440.png`) });
      await page.getByTestId('view-clean').click();
      await page.screenshot({ path: path.join(SHOTS, `workspace-clean-${theme}-1440.png`) });
      await page.getByTestId('view-original').click();
      await ensureRailOpen(page);
      await page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]').click();
      await expect(page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#rail [data-testid="treatment-seg"][data-type="CARD_NUMBER"]')).toBeVisible();
      await page.screenshot({ path: path.join(SHOTS, `rail-numbers-${theme}-1440.png`) });
    } finally {
      expectClean(consoleErrors, pageErrors, requests);
      await context.close();
    }
  }

  {
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, { width: 390, height: 844 });
    try {
      await loadTickets(page);
      await expect(page.getByTestId('review-step')).toBeVisible();
      await page.screenshot({ path: path.join(SHOTS, 'workspace-light-390.png') });
    } finally {
      expectClean(consoleErrors, pageErrors, requests);
      await context.close();
    }
  }

  const names = [
    'home-light-1440.png',
    'home-dark-1440.png',
    'workspace-original-light-1440.png',
    'workspace-clean-light-1440.png',
    'workspace-original-dark-1440.png',
    'workspace-clean-dark-1440.png',
    'rail-numbers-light-1440.png',
    'rail-numbers-dark-1440.png',
    'workspace-light-390.png',
  ];
  for (const name of names) {
    const stat = fs.statSync(path.join(SHOTS, name));
    expect(stat.size, name).toBeGreaterThan(1000);
  }
});
