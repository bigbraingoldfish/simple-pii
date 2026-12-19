// INT-E6 — Polish round check: home from every screen, one meaning per colour,
// rail rows that find their type, readable outputs, narrow widths, storage and
// the round 4 screenshot set, in both themes.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { goHome, loadSample, setTheme } from './helpers/ui.js';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import {
  createSession,
  assignPlaceholders,
  renderDataset,
} from '../src/engine/treat.js';
import { encodeText } from '../src/engine/text.js';
import { cleanName } from '../src/engine/report.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const ORIGIN = 'http://localhost:4111/';
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const OUT_DIR = path.join(ROOT, 'test-results', 'round4');

const rulesJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/rules-v1.json'), 'utf8'));
const lexiconJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/lexicon-en.json'), 'utf8'));
const R = compileRules(rulesJson, lexiconJson);
const LABELS = new Map(R.catalog.map((c) => [c.type, c.label]));

const SAMPLES = [
  ['tickets', 'support-tickets.csv', 'row'],
  ['customers', 'customer-list.csv', 'row'],
  ['email', 'email-thread.txt', 'line'],
  ['chats', 'chat-transcripts.jsonl', 'record'],
];
const THEMES = ['light', 'dark'];
const SIZES = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const RESTORE_TEXT =
  'Summary for [NAME_1] ([EMAIL_1]): refund one of the duplicate charges on order 100245 and confirm by phone at [PHONE_1]. [NAME_3] should own the follow-up.\n\n' +
  'For [NAME_7], update the shipping address to [ADDRESS_1] before the next shipment. Reply to [NAME_99] today.';

const STORAGE_VALUES = [
  'Maria Gonzalez',
  'maria.gonzalez@example.com',
  '4111 1111 1111 1111',
  '(312) 555-0148',
  '1428 Elm Street',
  'T-48201',
  'jane.morris@example.com',
  '312-555-0101',
  'daniel.brooks@example.com',
  '4012 8888 8888',
  'laura.chen@example.com',
  '206-555-0119',
];

function engineOracle(fileName) {
  const bytes = fs.readFileSync(path.join(ROOT, 'fixtures/samples', fileName));
  const { dataset: ds } = loadDataset(fileName, bytes, R);
  const first = scanDataset(ds, { modes: {}, terms: [], decisions: {}, ignored: new Set() }, R)
    .detections;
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
  return {
    name: cleanName(fileName),
    text,
    bytes: encodeText(text, ds.bom),
  };
}

async function openContext(browser, { width, height }) {
  const context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    baseURL: ORIGIN,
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
  expect(requests.filter((url) => url !== TEST_URL && url !== ORIGIN)).toEqual([]);
}

async function ensureTheme(page, theme) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current !== theme) await setTheme(page, theme);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe(theme);
}

async function decideAll(page) {
  for (let i = 0; i < 200; i += 1) {
    const gate = await page.evaluate(() => window.__pii.canExport());
    if (!gate || !gate.mustDecide) break;
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);
}

async function showView(page, view) {
  await page.getByTestId(view === 'original' ? 'view-original' : 'view-clean').click();
  await expect(
    page.getByTestId(view === 'original' ? 'view-original' : 'view-clean')
  ).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__pii.whenIdle());
}

const previewRoot = (key) =>
  key === 'tickets' || key === 'customers' ? '#grid' : '[data-testid="doc"]';
const countSelector = (key) =>
  key === 'email'
    ? '[data-testid="doc-line"]'
    : key === 'chats'
      ? '[data-testid="doc-block"]'
      : '#grid tbody tr';

async function collectStyles(page, rootSelector) {
  return page.evaluate(
    ({ rootSelector }) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      const rgb = (value, prop = 'backgroundColor') => {
        probe.style[prop] = '';
        probe.style[prop] = value;
        return getComputedStyle(probe)[prop];
      };
      const tokens = {
        tokBg: rgb('var(--tok-bg)'),
        tok: rgb('var(--tok)', 'color'),
        mark: rgb('var(--mark)'),
        ink: rgb('var(--ink)', 'color'),
        attn: rgb('var(--attn)', 'color'),
        muted: rgb('var(--muted)', 'color'),
      };
      const root = document.querySelector(rootSelector);
      const items = [];
      if (root) {
        for (const el of root.querySelectorAll(
          '[data-testid="hl"], [data-testid="out"]'
        )) {
          const cs = getComputedStyle(el);
          const before = getComputedStyle(el, '::before');
          const after = getComputedStyle(el, '::after');
          const parent = el.parentElement ? getComputedStyle(el.parentElement) : null;
          items.push({
            testid: el.getAttribute('data-testid'),
            id: el.getAttribute('data-id'),
            type: el.getAttribute('data-type'),
            status: el.getAttribute('data-status'),
            title: el.getAttribute('title'),
            ariaLabel: el.getAttribute('aria-label'),
            text: el.textContent,
            background: cs.backgroundColor,
            color: cs.color,
            parentColor: parent ? parent.color : null,
            decorationLine: cs.textDecorationLine,
            decorationStyle: cs.textDecorationStyle,
            decorationThickness: cs.textDecorationThickness,
            decorationColor: cs.textDecorationColor,
            borderBottomStyle: cs.borderBottomStyle,
            borderBottomWidth: cs.borderBottomWidth,
            borderBottomColor: cs.borderBottomColor,
            before: before.content,
            after: after.content,
          });
        }
      }
      probe.remove();
      return { tokens, items };
    },
    { rootSelector }
  );
}

function assertColourTable({ tokens, items }, theme) {
  const ink = theme === 'light' ? tokens.ink : 'rgb(255, 232, 154)';
  for (const it of items) {
    const label = LABELS.get(it.type);
    expect(it.before, `::before on ${it.testid}`).toMatch(/^(none|normal)$/);
    if (it.testid === 'out') {
      expect(it.status, 'out data-status').toBe('applied');
      expect(it.title, 'out title').toBe(label);
      expect(it.ariaLabel, 'out aria-label').toBe(label + ', changed');
      expect(it.background, 'out background').toBe(tokens.tokBg);
      expect(it.color, 'out colour').toBe(tokens.tok);
      expect(it.after, 'out ::after').toMatch(/^(none|normal)$/);
      continue;
    }
    if (it.status === 'applied') {
      expect(it.background, `applied ${it.id} bg`).toBe(tokens.tokBg);
      expect(it.color, `applied ${it.id} colour`).toBe(tokens.tok);
      expect(it.ariaLabel, `applied ${it.id} aria-label`).toContain(label);
      expect(it.decorationLine, 'applied ' + it.id + ' has no underline').toBe('none');
      expect(it.borderBottomStyle, 'applied ' + it.id + ' bottom border').toBe('none');
      expect(it.after).toMatch(/^(none|normal)$/);
    } else if (it.status === 'pending') {
      expect(it.background, `pending ${it.id} bg`).toBe(tokens.mark);
      expect(it.color, `pending ${it.id} colour`).toBe(ink);
      expect(it.borderBottomStyle).toBe('dashed');
      expect(it.borderBottomWidth).toBe('2px');
      expect(it.borderBottomColor, `pending ${it.id} border colour`).toBe(tokens.attn);
      expect(it.after).not.toMatch(/^(none|normal)$/);
    } else {
      expect(['ignored', 'kept']).toContain(it.status);
      expect(it.background, `${it.status} ${it.id} bg`).toBe('rgba(0, 0, 0, 0)');
      expect(it.color, `${it.status} ${it.id} colour`).toBe(it.parentColor);
      expect(it.decorationLine).toBe('underline');
      expect(it.decorationStyle).toBe('dotted');
      expect(it.decorationThickness).toBe('2px');
      expect(it.decorationColor, `${it.status} ${it.id} decoration colour`).toBe(tokens.attn);
      expect(it.borderBottomWidth).toBe('0px');
      expect(it.after).toMatch(/^(none|normal)$/);
    }
  }
}

async function assertNoWrap(page, label) {
  const report = await page.evaluate(() => {
    const badOuts = Array.from(document.querySelectorAll('[data-testid="out"]'))
      .filter((el) => el.getClientRects().length !== 1)
      .map((el) => el.textContent);

    const headerProblems = [];
    for (const th of Array.from(document.querySelectorAll('#grid thead th'))) {
      const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (p && p.classList && p.classList.contains('col-mode-note')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const nodes = [];
      let text = '';
      let n = walker.nextNode();
      while (n) {
        nodes.push({ node: n, start: text.length });
        text += n.textContent;
        n = walker.nextNode();
      }
      const segments = text.split(/ |(?<=_)/).filter((s) => s.length > 0);
      const wbrCount = th.querySelectorAll('wbr').length;
      let cursor = 0;
      for (const seg of segments) {
        const start = text.indexOf(seg, cursor);
        cursor = start + seg.length;
        const end = start + seg.length;
        let startNode = null;
        let endNode = null;
        for (const entry of nodes) {
          const len = entry.node.textContent.length;
          if (!startNode && start >= entry.start && start < entry.start + len) {
            startNode = { node: entry.node, offset: start - entry.start };
          }
          if (end <= entry.start + len && end > entry.start) {
            endNode = { node: entry.node, offset: end - entry.start };
            break;
          }
        }
        if (!startNode || !endNode) {
          headerProblems.push({ header: text, segment: seg, reason: 'no range' });
          continue;
        }
        const range = document.createRange();
        range.setStart(startNode.node, startNode.offset);
        range.setEnd(endNode.node, endNode.offset);
        const rects = Array.from(range.getClientRects());
        if (rects.length === 0) {
          headerProblems.push({ header: text, segment: seg, reason: 'empty rects' });
          continue;
        }
        const tops = rects.map((r) => Math.round(r.top));
        const spread = Math.max(...tops) - Math.min(...tops);
        if (spread > 1) {
          headerProblems.push({ header: text, segment: seg, reason: 'mixed tops', tops });
        }
      }
      if (wbrCount < segments.length - 1) {
        headerProblems.push({
          header: text,
          reason: 'missing wbr',
          wbrCount,
          segments: segments.length,
        });
      }
    }
    return { badOuts, headerProblems };
  });
  expect(report.badOuts, `${label} outs`).toEqual([]);
  expect(report.headerProblems, `${label} headers`).toEqual([]);
}

async function railRows(page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '[data-testid="rail-type-head"][data-type], [data-testid="rail-chip"][data-type]'
      )
    ).map((el) => ({
      testid: el.getAttribute('data-testid'),
      type: el.getAttribute('data-type'),
    }))
  );
}

async function checkRailRow(page, key, unit, row, view) {
  const selector =
    '[data-testid="' + row.testid + '"][data-type="' + row.type + '"]';
  await page.locator(selector).click();
  await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'true');
  const showRows = page.locator('[data-testid="rail-show-rows"]');
  if (await showRows.first().isVisible().catch(() => false)) {
    await showRows.first().click();
  }

  const filter = page.getByTestId('type-filter');
  await expect(filter).toHaveCount(1);
  const filterText = (await filter.textContent()).trim();
  const label = LABELS.get(row.type);
  const m = filterText.match(/^Showing ([\d,]+) (row|rows|line|lines|record|records) with (.+)$/);
  expect(m, `${key} ${row.type} filter text: ${filterText}`).not.toBeNull();
  const n = parseInt(m[1].replace(/,/g, ''), 10);
  const unitWord = n === 1 ? unit : unit + 's';
  expect(m[2], `${key} ${row.type} unit`).toBe(unitWord);
  expect(m[3], `${key} ${row.type} label`).toBe(label);

  const count = await page.locator(countSelector(key)).count();
  expect(count, `${key} ${row.type} visible ${unit}s`).toBe(n);
  expect(count, `${key} ${row.type} has values`).toBeGreaterThan(0);

  const outline = await page.evaluate(
    ({ rootSelector, type }) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      probe.style.color = 'var(--ink)';
      const ink = getComputedStyle(probe).color;
      probe.remove();
      const root = document.querySelector(rootSelector);
      const els = root
        ? Array.from(
            root.querySelectorAll('[data-testid="hl"], [data-testid="out"]')
          )
        : [];
      const problems = [];
      let matched = 0;
      for (const el of els) {
        const cs = getComputedStyle(el);
        if (el.getAttribute('data-type') === type) {
          matched += 1;
          if (
            cs.outlineStyle !== 'none' ||
            cs.borderTopLeftRadius !== '3px' ||
            !/0px 0px 0px 2px/.test(cs.boxShadow) ||
            !cs.boxShadow.includes(ink) ||
            (cs.boxDecorationBreak || cs.webkitBoxDecorationBreak) !== 'clone'
          ) {
            problems.push({
              type,
              outlineStyle: cs.outlineStyle,
              boxShadow: cs.boxShadow,
              radius: cs.borderTopLeftRadius,
              ink,
            });
          }
        } else if (cs.outlineStyle !== 'none' || cs.boxShadow !== 'none') {
          problems.push({
            other: el.getAttribute('data-type'),
            outlineStyle: cs.outlineStyle,
            boxShadow: cs.boxShadow,
          });
        }
      }
      return { problems, matched, count: els.length };
    },
    { rootSelector: previewRoot(key), type: row.type }
  );
  expect(outline.matched, `${key} ${row.type} outlined values`).toBeGreaterThan(0);
  expect(outline.problems, `${key} ${row.type} ${view} outlines`).toEqual([]);

  const clear = page.getByTestId('type-filter-clear');
  if ((await clear.count()) > 0) {
    await clear.click();
  } else {
    await page.locator(selector).click();
  }
  await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('type-filter')).toHaveCount(0);
}

async function setRoute(page, hash) {
  const link =
    hash === '#/restore'
      ? page.getByTestId('nav-restore')
      : hash === '#/about'
        ? page.getByTestId('nav-about')
        : page.getByTestId('nav-clean');
  if (await link.isVisible()) {
    await link.click();
  } else {
    await page.evaluate((h) => {
      location.hash = h;
    }, hash);
  }
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash);
}

async function assertNoSideways(page, label) {
  const dims = await page.evaluate(() => ({
    docSW: document.documentElement.scrollWidth,
    docCW: document.documentElement.clientWidth,
    bodySW: document.body.scrollWidth,
    iw: window.innerWidth,
  }));
  expect(dims.docSW, `${label} document scrollWidth`).toBeLessThanOrEqual(dims.docCW);
  expect(dims.bodySW, `${label} body scrollWidth`).toBeLessThanOrEqual(dims.iw);
}

// ---------------------------------------------------------------------------
// 8 sample x theme checks
// ---------------------------------------------------------------------------

for (const [key, fileName, unit] of SAMPLES) {
  for (const theme of THEMES) {
    test(`polish: ${key} in ${theme}`, async ({ browser }) => {
      for (const size of SIZES) {
        const session = await openContext(browser, size);
        const { page } = session;
        try {
          await ensureTheme(page, theme);
          await loadSample(page, key);
          await page.evaluate(() => window.__pii.whenIdle());

          // (a) Colour table and legend on the freshly loaded workspace.
          await showView(page, 'clean');
          const cleanStyles = await collectStyles(page, previewRoot(key));
          expect(cleanStyles.items.length, `${key} ${theme} ${size.width} clean items`).toBeGreaterThan(0);
          assertColourTable(cleanStyles, theme);
          const legend = page.getByTestId('color-legend');
          await expect(legend).toBeVisible();
          const legendText = await legend.textContent();
          for (const word of ['Changed', 'Needs a look', 'Kept as written']) {
            expect(legendText, `${key} legend ${word}`).toContain(word);
          }
          await showView(page, 'original');
          const originalStyles = await collectStyles(page, previewRoot(key));
          expect(originalStyles.items.length, `${key} ${theme} ${size.width} original items`).toBeGreaterThan(0);
          assertColourTable(originalStyles, theme);

          // (b) Rail rows select, outline and filter their type in both views.
          const rows = await railRows(page);
          expect(rows.length, `${key} ${theme} rail rows`).toBeGreaterThan(0);
          for (const view of ['clean', 'original']) {
            await showView(page, view);
            for (const row of rows) {
              await checkRailRow(page, key, unit, row, view);
            }
          }

          // (c) Reading: no broken chips or headers at either size.
          if (key === 'tickets' || key === 'customers') {
            await page.evaluate(() => document.fonts.ready);
            for (const view of ['clean', 'original']) {
              await showView(page, view);
              await assertNoWrap(page, `${key} ${size.width} ${view}`);
            }
          }

          // (d) Navigation: app-name returns Home from every screen.
          await goHome(page);
          await setRoute(page, '#/restore');
          await expect(page.getByTestId('screen-restore')).toBeVisible();
          await page.getByTestId('app-name').click();
          await expect(page.getByTestId('add-step')).toBeVisible();
          await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');

          await setRoute(page, '#/about');
          await expect(page.getByTestId('screen-about')).toBeVisible();
          await page.getByTestId('app-name').click();
          await expect(page.getByTestId('add-step')).toBeVisible();
          await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');

          await setRoute(page, '#/files');
          await expect(page.getByTestId('review-step')).toBeVisible();
          await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');

          // (e) Outputs: UI text and downloaded bytes equal the engine oracle.
          await decideAll(page);
          const oracle = engineOracle(fileName);
          const uiText = await page.evaluate(() => window.__pii.output().text);
          expect(uiText, `${key} ${theme} ${size.width} output text`).toBe(oracle.text);
          const dlPromise = page.waitForEvent('download');
          await page.getByTestId('download-clean').click();
          const download = await dlPromise;
          await expect(page.getByTestId('done-panel')).toBeVisible();
          expect(download.suggestedFilename(), `${key} suggested filename`).toBe(oracle.name);
          const saved = fs.readFileSync(await download.path());
          expect(saved.equals(oracle.bytes), `${key} ${theme} ${size.width} saved bytes`).toBe(true);

          // (f) Home from the Saved panel.
          await page.getByTestId('app-name').click();
          await expect(page.getByTestId('add-step')).toBeVisible();
          await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');

          // (g) Quiet.
          expectQuiet(session);
        } finally {
          expectQuiet(session);
          await session.context.close();
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Narrow widths
// ---------------------------------------------------------------------------

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
]) {
  test(`narrow: ${viewport.width}x${viewport.height} in both themes`, async ({
    browser,
  }) => {
    for (const theme of THEMES) {
      const session = await openContext(browser, viewport);
      const { page } = session;
      try {
        await ensureTheme(page, theme);

        // (1) Home with files.
        await loadSample(page, 'tickets');
        await page.getByTestId('app-name').click();
        await expect(page.getByTestId('home-files')).toBeVisible();
        expect(await page.getByTestId('home-file').count()).toBeGreaterThan(0);
        await assertNoSideways(page, `${viewport.width} ${theme} home`);

        // (2) Workspace with a selected rail type.
        await loadSample(page, 'tickets');
        await page.getByTestId('rail-summary').click();
        const phone = page.locator(
          '[data-testid="rail-type-head"][data-type="PHONE"], [data-testid="rail-chip"][data-type="PHONE"]'
        );
        await phone.click();
        await expect(phone).toHaveAttribute('aria-pressed', 'true');
        const phoneShowRows = page.locator('[data-testid="rail-show-rows"]');
        if (await phoneShowRows.isVisible().catch(() => false)) {
          await phoneShowRows.click();
        }
        await expect(page.getByTestId('type-filter')).toHaveCount(1);
        await assertNoSideways(page, `${viewport.width} ${theme} rail selected`);

        // (3) Settings.
        await page.getByTestId('settings-open').click();
        await expect(page.getByTestId('settings-dialog')).toBeVisible();
        await assertNoSideways(page, `${viewport.width} ${theme} settings`);
        await page.getByTestId('settings-close').click();
        await expect(page.getByTestId('settings-dialog')).toBeHidden();

        // (4) Put values back.
        await setRoute(page, '#/restore');
        await expect(page.getByTestId('screen-restore')).toBeVisible();
        await page.getByTestId('restore-input').fill(RESTORE_TEXT);
        await expect(page.getByTestId('restore-stats')).toHaveText(
          '6 of 7 placeholders put back. 1 not recognised.'
        );
        await assertNoSideways(page, `${viewport.width} ${theme} restore`);

        const restoreStyles = await page.evaluate(() => {
          const probe = document.createElement('span');
          document.body.appendChild(probe);
          const rgb = (value, prop = 'backgroundColor') => {
            probe.style[prop] = '';
            probe.style[prop] = value;
            return getComputedStyle(probe)[prop];
          };
          const tokens = {
            tokBg: rgb('var(--tok-bg)'),
            tok: rgb('var(--tok)', 'color'),
            mark: rgb('var(--mark)'),
            attn: rgb('var(--attn)', 'color'),
          };
          probe.remove();
          const output = document.querySelector('[data-testid="restore-output"]');
          const marks = Array.from(output.querySelectorAll('mark.restore-hit')).map((el) => {
            const cs = getComputedStyle(el);
            return {
              background: cs.backgroundColor,
              color: cs.color,
              decorationLine: cs.textDecorationLine,
              borderBottomStyle: cs.borderBottomStyle,
            };
          });
          const left = Array.from(output.querySelectorAll('.restore-left-as-is')).map((el) => {
            const cs = getComputedStyle(el);
            return {
              outlineStyle: cs.outlineStyle,
              outlineWidth: cs.outlineWidth,
              outlineColor: cs.outlineColor,
            };
          });
          const marked = Array.from(output.querySelectorAll('*'))
            .filter((el) => getComputedStyle(el).backgroundColor === tokens.mark)
            .map((el) => el.textContent);
          return { tokens, marks, left, marked };
        });

        expect(restoreStyles.marks.length, 'restored values').toBe(6);
        for (const mark of restoreStyles.marks) {
          expect(mark.background).toBe(restoreStyles.tokens.tokBg);
          expect(mark.color).toBe(restoreStyles.tokens.tok);
          expect(mark.decorationLine).toBe('none');
          expect(mark.borderBottomStyle).toBe('none');
        }
        expect(restoreStyles.marked, 'no --mark fill in restore output').toEqual([]);
        expect(restoreStyles.left.length).toBeGreaterThan(0);
        for (const left of restoreStyles.left) {
          // Chromium floors the computed outline-width of a dashed 1.5px outline
          // (declared in src/styles.css as `outline: 1.5px dashed var(--attn)`),
          // so accept either the declared or the floored integer pixel value.
          expect(left.outlineStyle).toBe('dashed');
          expect(['1.5px', '1px']).toContain(left.outlineWidth);
          expect(left.outlineColor).toBe(restoreStyles.tokens.attn);
        }

        expectQuiet(session);
      } finally {
        expectQuiet(session);
        await session.context.close();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

test('storage: only simple-pii: keys and no sample values after every flow', async ({
  browser,
}) => {
  const session = await openContext(browser, { width: 1440, height: 900 });
  const { page } = session;
  try {
    for (const [key] of SAMPLES) {
      await loadSample(page, key);
      await decideAll(page);
      if (key === 'tickets') {
        const dlPromise = page.waitForEvent('download');
        await page.getByTestId('download-clean').click();
        await dlPromise;
        await expect(page.getByTestId('done-panel')).toBeVisible();
      }
    }

    await setRoute(page, '#/restore');
    await expect(page.getByTestId('screen-restore')).toBeVisible();
    // The last sample loaded (chats) is the currently selected restore source;
    // switch to the tickets file so the tickets placeholders in RESTORE_TEXT resolve.
    const sourceSelect = page.getByTestId('restore-source-select');
    await expect(sourceSelect).toBeVisible();
    const ticketsOption = await sourceSelect
      .locator('option')
      .evaluateAll((opts) =>
        (opts.find((o) => o.textContent.startsWith('support-tickets.csv')) || {}).value
      );
    expect(ticketsOption, 'tickets source option').toBeTruthy();
    await sourceSelect.selectOption(ticketsOption);
    await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
    await page.getByTestId('restore-input').fill(RESTORE_TEXT);
    await expect(page.getByTestId('restore-stats')).toHaveText(
      '6 of 7 placeholders put back. 1 not recognised.'
    );

    await page.getByTestId('settings-open').click();
    await expect(page.getByTestId('settings-dialog')).toBeVisible();
    for (const theme of ['light', 'dark', 'system']) {
      await page.getByTestId('theme-' + theme).click();
      if (theme === 'system') {
        await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);
      } else {
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      }
    }
    await page.getByTestId('settings-close').click();
    await expect(page.getByTestId('settings-dialog')).toBeHidden();

    await goHome(page);

    const stored = await page.evaluate(async () => {
      const ls = {};
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        ls[k] = localStorage.getItem(k);
      }
      const ss = {};
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        ss[k] = sessionStorage.getItem(k);
      }
      const idb = {};
      if (indexedDB.databases) {
        const dbs = await indexedDB.databases();
        for (const info of dbs) {
          if (!info.name) continue;
          const db = await new Promise((res, rej) => {
            const req = indexedDB.open(info.name);
            req.onsuccess = () => res(req.result);
            req.onerror = () => rej(req.error);
          });
          const storeNames = Array.from(db.objectStoreNames);
          const data = {};
          for (const name of storeNames) {
            data[name] = await new Promise((res, rej) => {
              const tx = db.transaction(name, 'readonly');
              const rq = tx.objectStore(name).getAll();
              rq.onsuccess = () => res(rq.result);
              rq.onerror = () => rej(rq.error);
            });
          }
          idb[info.name] = data;
          db.close();
        }
      }
      return { ls, ss, idb };
    });

    for (const key of Object.keys(stored.ls)) {
      expect(key.startsWith('simple-pii:'), `stored key ${key}`).toBe(true);
    }
    const theme = stored.ls['simple-pii:theme'];
    if (theme !== undefined && theme !== null) {
      expect(['light', 'dark', 'system']).toContain(theme);
    }
    const json = JSON.stringify(stored);
    for (const value of STORAGE_VALUES) {
      expect(json.includes(value), `stored sample value ${value}`).toBe(false);
    }

    expectQuiet(session);
  } finally {
    expectQuiet(session);
    await session.context.close();
  }
});

// ---------------------------------------------------------------------------
// Screenshot set
// ---------------------------------------------------------------------------

function pngDims(buffer) {
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

test('screenshots: the round 4 set is saved to test-results/round4', async ({
  browser,
}) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const shots = [];
  for (const theme of THEMES) {
    shots.push(
      {
        name: `home-files-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          await decideAll(page);
          await page.getByTestId('app-name').click();
          await expect(page.getByTestId('home-files')).toBeVisible();
        },
      },
      {
        name: `workspace-clean-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          await decideAll(page);
          await showView(page, 'clean');
          await expect(page.getByTestId('status-ready')).toBeVisible();
        },
      },
      {
        name: `workspace-original-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          await decideAll(page);
          await showView(page, 'original');
          await expect(page.getByTestId('grid')).toBeVisible();
        },
      },
      {
        name: `rail-selected-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          const phone = page.locator(
            '[data-testid="rail-type-head"][data-type="PHONE"], [data-testid="rail-chip"][data-type="PHONE"]'
          );
          await phone.click();
          await expect(phone).toHaveAttribute('aria-pressed', 'true');
          await expect(page.getByTestId('type-filter')).toHaveCount(1);
        },
      },
      {
        name: `settings-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await page.getByTestId('settings-open').click();
          await expect(page.getByTestId('settings-dialog')).toBeVisible();
        },
      },
      {
        name: `saved-panel-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          await decideAll(page);
          const dlPromise = page.waitForEvent('download');
          await page.getByTestId('download-clean').click();
          await dlPromise;
          await expect(page.getByTestId('done-panel')).toBeVisible();
        },
      },
      {
        name: `restore-${theme}-1440.png`,
        theme,
        width: 1440,
        height: 900,
        setup: async (page) => {
          await loadSample(page, 'tickets');
          await decideAll(page);
          await setRoute(page, '#/restore');
          await expect(page.getByTestId('screen-restore')).toBeVisible();
          await page.getByTestId('restore-input').fill(RESTORE_TEXT);
          await expect(page.getByTestId('restore-stats')).toHaveText(
            '6 of 7 placeholders put back. 1 not recognised.'
          );
        },
      }
    );
  }
  shots.push({
    name: 'workspace-390.png',
    theme: 'light',
    width: 390,
    height: 844,
    setup: async (page) => {
      await loadSample(page, 'tickets');
      await expect(page.getByTestId('review-step')).toBeVisible();
    },
  });
  expect(shots.length).toBe(15);

  for (const shot of shots) {
    const session = await openContext(browser, {
      width: shot.width,
      height: shot.height,
    });
    const { page } = session;
    try {
      await ensureTheme(page, shot.theme);
      await shot.setup(page);
      await page.evaluate(() => document.fonts.ready);
      const outPath = path.join(OUT_DIR, shot.name);
      await page.screenshot({ path: outPath });
      expect(fs.existsSync(outPath), `${shot.name} exists`).toBe(true);
      const buf = fs.readFileSync(outPath);
      expect(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${shot.name} PNG signature`).toBe(true);
      expect(pngDims(buf), `${shot.name} dimensions`).toEqual({
        width: shot.width,
        height: shot.height,
      });
      expectQuiet(session);
    } finally {
      expectQuiet(session);
      await session.context.close();
    }
  }
});

// ---------------------------------------------------------------------------
// README
// ---------------------------------------------------------------------------

test('README describes the release file, its use steps, privacy and font licence', async () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  for (const phrase of [
    'Use it',
    'How it works',
    'What it finds',
    "What it doesn't check",
    'Privacy and security',
    'Before you use it at work',
    'For developers',
    'simple-pii.html',
    'npm test',
  ]) {
    expect(readme, 'README contains ' + phrase).toContain(phrase);
  }
  // Earlier-round README phrases must survive.
  for (const phrase of [
    'IBM Plex',
    'src/fonts/OFL.txt',
    'Put values back',
    'Try to send a test request',
  ]) {
    expect(readme, 'README still contains ' + phrase).toContain(phrase);
  }
});
