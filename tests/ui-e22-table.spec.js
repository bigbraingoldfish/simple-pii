import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/engine/csv.js';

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
  await expect(page.getByTestId('grid')).toBeVisible();
}

async function sideScrollMetrics(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector('.grid-wrap--table');
    wrap.scrollLeft = 0;
    const wrapLeft = wrap.getBoundingClientRect().left;
    wrap.scrollLeft = 200;
    const first = document.querySelector('#grid tbody .grid-first');
    const doc = document.documentElement;
    const out = {
      scrollLeft: wrap.scrollLeft,
      firstLeft: first.getBoundingClientRect().left,
      wrapLeft,
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
    };
    wrap.scrollLeft = 0;
    return out;
  });
}

function tableGeometry(page) {
  return page.evaluate(() => {
    const wrap = document.querySelector('.grid-wrap--table');
    const grid = document.getElementById('grid');
    const gridWidth = grid.getBoundingClientRect().width;
    const thEls = Array.from(document.querySelectorAll('#grid thead th'));
    const ths = thEls.map((th) => th.textContent.trim());
    const widest = thEls
      .map((th) => ({
        col: th.getAttribute('data-col'),
        ratio: th.getBoundingClientRect().width / gridWidth,
      }))
      .sort((a, b) => b.ratio - a.ratio)[0];
    const freeTd = widest ? document.querySelector(`#grid td[data-col="${widest.col}"]`) : null;
    const clamp = freeTd ? freeTd.querySelector('.cell-clamp') : null;
    const wrapRect = wrap.getBoundingClientRect();
    const cellRect = freeTd ? freeTd.getBoundingClientRect() : null;
    return {
      headers: ths,
      wrapScrollWidth: wrap.scrollWidth,
      wrapClientWidth: wrap.clientWidth,
      gridScrollWidth: grid.scrollWidth,
      gridClientWidth: grid.clientWidth,
      freeRatio: widest ? widest.ratio : 0,
      firstCellRight: cellRect ? cellRect.right : 0,
      wrapRight: wrapRect.right,
      clamp: clamp ? getComputedStyle(clamp).webkitLineClamp : null,
    };
  });
}

test('tickets show the finding columns and free text room at 1280 and 1440', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'tickets');

  let m = await tableGeometry(page);
  expect(m.headers).toEqual([
    'Ticket ID',
    'Requester',
    'Requester Email',
    'Phone',
    'Description',
    'Agent',
  ]);
  const columnFilter = page.getByTestId('column-filter');
  await expect(columnFilter).toBeVisible();
  await expect(columnFilter).toHaveAttribute('role', 'group');
  await expect(columnFilter).toHaveAttribute('aria-label', 'Columns');
  await expect(page.getByTestId('cols-personal')).toHaveText('Columns with personal details');
  await expect(page.getByTestId('cols-personal')).toHaveAttribute('aria-pressed', 'true');
  const toggle = page.getByTestId('show-all-columns');
  await expect(toggle).toHaveText('All 11 columns');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await toggle.click();
  await expect(page.locator('#grid thead th')).toHaveCount(11);
  const allHeaders = await page.locator('#grid thead th').allTextContents();
  for (const name of ['Created', 'Status', 'Subject', 'Order ID', 'Refund']) {
    expect(allHeaders.map((s) => s.trim())).toContain(name);
  }
  await expect(page.getByTestId('show-all-columns')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('cols-personal')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('cols-personal').click();
  await expect(page.locator('#grid thead th')).toHaveCount(6);

  m = await tableGeometry(page);
  expect(m.wrapScrollWidth).toBe(m.wrapClientWidth);
  expect(m.gridScrollWidth).toBeLessThanOrEqual(m.gridClientWidth);
  expect(m.freeRatio).toBeGreaterThanOrEqual(0.3);
  expect(m.firstCellRight).toBeLessThanOrEqual(m.wrapRight + 1);
  expect(m.clamp).toBe('3');

  await page.setViewportSize({ width: 1440, height: 900 });
  m = await tableGeometry(page);
  expect(m.wrapScrollWidth).toBe(m.wrapClientWidth);
  expect(m.freeRatio).toBeGreaterThanOrEqual(0.3);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('customers show the finding columns and free text room at 1280 and 1440', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'customers');

  let m = await tableGeometry(page);
  expect(m.headers).toEqual([
    'customer_id',
    'first_name',
    'last_name',
    'email',
    'phone',
    'street',
    'zip',
    'date_of_birth',
    'notes',
  ]);
  await expect(page.getByTestId('column-filter')).toBeVisible();
  const toggle = page.getByTestId('show-all-columns');
  await expect(toggle).toHaveText('All 14 columns');
  await toggle.click();
  await expect(page.locator('#grid thead th')).toHaveCount(14);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  m = await tableGeometry(page);
  expect(m.wrapScrollWidth).toBeGreaterThan(m.wrapClientWidth);
  expect(m.freeRatio).toBeGreaterThanOrEqual(0.3);
  let side = await sideScrollMetrics(page);
  expect(Math.abs(side.firstLeft - side.wrapLeft)).toBeLessThanOrEqual(1);
  expect(side.docScrollWidth).toBeLessThanOrEqual(side.docClientWidth);

  await page.setViewportSize({ width: 1440, height: 900 });
  m = await tableGeometry(page);
  expect(m.wrapScrollWidth).toBeGreaterThan(m.wrapClientWidth);
  expect(m.freeRatio).toBeGreaterThanOrEqual(0.3);
  side = await sideScrollMetrics(page);
  expect(Math.abs(side.firstLeft - side.wrapLeft)).toBeLessThanOrEqual(1);
  expect(side.docScrollWidth).toBeLessThanOrEqual(side.docClientWidth);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('one Tab stop, arrow rows, row detail and the chip roving path', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'tickets');

  await page.getByTestId('coverage-link').focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe(
    'rows-all'
  );
  await page.getByTestId('show-all-columns').focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe(
    'grid'
  );
  const tabStops = await page.evaluate(() => ({
    grid: document.getElementById('grid').getAttribute('tabindex'),
    inner: Array.from(
      document.querySelectorAll('#grid td, #grid [data-testid="hl"], #grid [data-testid="out"]')
    ).filter((el) => el.getAttribute('tabindex') === '0').length,
  }));
  expect(tabStops.grid).toBe('0');
  expect(tabStops.inner).toBe(0);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(
    await page.evaluate(() =>
      document.querySelector('#grid tr[data-row="2"]').classList.contains('is-active')
    )
  ).toBe(true);

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('row-detail')).toBeVisible();
  await expect(page.locator('#row-detail-title')).toHaveText('Row 2');
  await expect(page.locator('#row-detail [data-testid="row-detail-field"]')).toHaveCount(11);

  const parsed = parseCsv(
    readFileSync('fixtures/samples/support-tickets.csv', 'utf8').replace(/\r\n/g, '\n'),
    ','
  );
  const expectedDescription = parsed.rows[2][7];
  const detail = await page.evaluate(() => {
    const dd = document.querySelector(
      '#row-detail [data-testid="row-detail-field"][data-col="7"] [data-testid="row-detail-value"]'
    );
    const cs = getComputedStyle(dd);
    return {
      text: dd.textContent,
      lineClamp: cs.webkitLineClamp,
      scrollHeight: dd.scrollHeight,
      clientHeight: dd.clientHeight,
      childNodes: dd.childNodes.length,
    };
  });
  expect(detail.text).toBe(expectedDescription);
  expect(['none', 'unset', '']).toContain(detail.lineClamp);
  expect(detail.scrollHeight).toBeLessThanOrEqual(detail.clientHeight);
  expect(detail.childNodes).toBe(1);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('row-detail')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe(
    'grid'
  );

  await page.keyboard.press('ArrowUp');
  expect(
    await page.evaluate(() =>
      document.querySelector('#grid tr[data-row="1"]').classList.contains('is-active')
    )
  ).toBe(true);
  await page.keyboard.press('ArrowDown');
  expect(
    await page.evaluate(() =>
      document.querySelector('#grid tr[data-row="2"]').classList.contains('is-active')
    )
  ).toBe(true);

  await page.keyboard.press('ArrowRight');
  let chipInfo = await page.evaluate(() => {
    const chips = Array.from(
      document.querySelectorAll(
        '#grid tr[data-row="2"] [data-testid="hl"], #grid tr[data-row="2"] [data-testid="out"]'
      )
    );
    const active = document.activeElement;
    return {
      count: chips.length,
      index: chips.indexOf(active),
      tabindex: active ? active.getAttribute('tabindex') : null,
      id: active ? active.getAttribute('data-id') : null,
      firstId: chips[0] ? chips[0].getAttribute('data-id') : null,
    };
  });
  expect(chipInfo.count).toBeGreaterThan(0);
  expect(chipInfo.index).toBe(0);
  expect(chipInfo.tabindex).toBe('-1');
  expect(chipInfo.id).toBe(chipInfo.firstId);
  const firstChipId = chipInfo.id;

  await page.keyboard.press('ArrowRight');
  const secondChip = await page.evaluate(() => {
    const chips = Array.from(
      document.querySelectorAll(
        '#grid tr[data-row="2"] [data-testid="hl"], #grid tr[data-row="2"] [data-testid="out"]'
      )
    );
    const index = chips.indexOf(document.activeElement);
    return { count: chips.length, index, id: document.activeElement.getAttribute('data-id') };
  });
  if (chipInfo.count > 1) {
    expect(secondChip.index).toBe(1);
    expect(secondChip.id).not.toBe(firstChipId);
  } else {
    expect(secondChip.index).toBe(0);
    expect(secondChip.id).toBe(firstChipId);
  }

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('det-popover')).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const el = document.activeElement;
      return el ? el.getAttribute('data-id') : null;
    })
  ).toBe(secondChip.id);

  await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return false;
      const inGrid = Boolean(el.closest('#grid'));
      const isChip =
        el.getAttribute('data-testid') === 'hl' || el.getAttribute('data-testid') === 'out';
      return inGrid || isChip;
    })
  ).toBe(false);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('clicking a row opens detail and selection there removes the word', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadSample(page, 'tickets');

  await page.locator('#grid td[data-row="2"][data-col="0"]').click();
  await expect(page.getByTestId('row-detail')).toBeVisible();
  await expect(page.locator('#row-detail-title')).toHaveText('Row 2');

  const word = await page.evaluate(() => {
    const dd = document.querySelector(
      '#row-detail [data-testid="row-detail-field"][data-col="7"] [data-testid="row-detail-value"]'
    );
    const node = dd.firstChild;
    const text = node.textContent;
    const m = text.match(/\S+/);
    const range = document.createRange();
    range.setStart(node, m.index);
    range.setEnd(node, m.index + m[0].length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    return m[0];
  });

  const markSel = page.getByTestId('mark-selection');
  await expect(markSel).toBeVisible();
  await expect(markSel).toHaveText('Remove this');
  await markSel.click();

  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await expect(page.getByTestId('term-text')).toHaveValue(word);
  await page.getByTestId('term-close').click();

  await page.getByTestId('row-detail-close').click();
  await expect(page.getByTestId('row-detail')).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe(
    'grid'
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
