import { test, expect } from '@playwright/test';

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

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('screen-clean')).toBeVisible();
}

const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
];

test('chips and header segments never break mid-token at three widths in both views', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const sample of ['tickets', 'customers']) {
      await loadSample(page, sample);
      await expect(page.getByTestId('grid')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      for (const view of ['original', 'clean']) {
        await page.getByTestId('view-' + view).click();
        await expect(page.getByTestId('grid')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);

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

          const td = document.querySelector('#grid td');
          const out = document.querySelector('[data-testid="out"]');
          return {
            badOuts,
            headerProblems,
            tdFont: td ? getComputedStyle(td).fontFamily : '',
            outFont: out ? getComputedStyle(out).fontFamily : '',
            outWhiteSpace: out ? getComputedStyle(out).whiteSpace : '',
            outCount: document.querySelectorAll('[data-testid="out"]').length,
          };
        });

        expect(report.badOuts, `${sample} ${viewport.width} ${view} outs`).toEqual([]);
        expect(report.headerProblems, `${sample} ${viewport.width} ${view} headers`).toEqual([]);
        expect(report.tdFont, `${sample} ${viewport.width} ${view} td font`).toContain(
          'IBM Plex Sans'
        );
        if (view === 'clean') {
          expect(report.outCount).toBeGreaterThan(0);
          expect(report.outFont, `${sample} ${viewport.width} clean out font`).toContain(
            'IBM Plex Mono'
          );
          expect(report.outWhiteSpace).toBe('nowrap');
        }
      }
    }
  }
  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('customers scroll sideways inside the table box with the first column fixed at three widths', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'customers');
  await expect(page.getByTestId('grid')).toBeVisible();

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const m = await page.evaluate(() => {
      const wrap = document.querySelector('.grid-wrap--table');
      wrap.scrollLeft = 0;
      const first = document.querySelector('#grid tbody .grid-first');
      const wrapLeft = wrap.getBoundingClientRect().left;
      const scrollWidth = wrap.scrollWidth;
      const clientWidth = wrap.clientWidth;
      wrap.scrollLeft = 200;
      const after = wrap.scrollLeft;
      const firstLeft = first.getBoundingClientRect().left;
      wrap.scrollLeft = 0;
      const doc = document.documentElement;
      return {
        scrollWidth,
        clientWidth,
        after,
        firstLeft,
        wrapLeft,
        docScrollWidth: doc.scrollWidth,
        docClientWidth: doc.clientWidth,
      };
    });
    expect(m.scrollWidth, `customers scroll at ${viewport.width}`).toBeGreaterThan(m.clientWidth);
    expect(m.after).toBeGreaterThan(0);
    expect(
      Math.abs(m.firstLeft - m.wrapLeft),
      `first column fixed at ${viewport.width}`
    ).toBeLessThanOrEqual(1);
    expect(m.docScrollWidth, `page no sideways scroll at ${viewport.width}`).toBeLessThanOrEqual(
      m.docClientWidth
    );
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('tickets fit their box at 1280 and 1440', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'tickets');
  await expect(page.getByTestId('grid')).toBeVisible();

  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    const m = await page.evaluate(() => {
      const wrap = document.querySelector('.grid-wrap--table');
      wrap.scrollLeft = 0;
      const doc = document.documentElement;
      return {
        scrollWidth: wrap.scrollWidth,
        clientWidth: wrap.clientWidth,
        docScrollWidth: doc.scrollWidth,
        docClientWidth: doc.clientWidth,
      };
    });
    expect(m.scrollWidth, `tickets fit at ${width}`).toBe(m.clientWidth);
    expect(m.docScrollWidth, `page no sideways scroll at ${width}`).toBeLessThanOrEqual(
      m.docClientWidth
    );
  }

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('plain text uses Sans with line breaks and JSON Lines uses Mono', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await loadSample(page, 'email');
  await expect(page.getByTestId('doc')).toBeVisible();
  const email = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('[data-testid="doc"]'));
    return { fontFamily: cs.fontFamily, whiteSpace: cs.whiteSpace };
  });
  expect(email.fontFamily).toContain('IBM Plex Sans');
  expect(email.whiteSpace).toBe('pre-wrap');

  await loadSample(page, 'chats');
  await expect(page.getByTestId('doc')).toBeVisible();
  const chats = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('[data-testid="doc"]'));
    return { fontFamily: cs.fontFamily, whiteSpace: cs.whiteSpace };
  });
  expect(chats.fontFamily).toContain('IBM Plex Mono');
  expect(chats.whiteSpace).toBe('pre-wrap');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
