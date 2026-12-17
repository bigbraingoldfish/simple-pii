import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext(options);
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

const items = (page) => page.locator('[data-testid="check-item"]');

test('the Check these drawer, keyboard decisions, terms, and the export gate', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  await expect(page.getByTestId('check-count-required')).toHaveText('1');
  await expect(page.getByTestId('check-count-optional')).toHaveText('2 worth a look');
  await expect(page.getByTestId('check-badge')).toHaveText('1');

  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await expect(items(page)).toHaveCount(3);

  const first = items(page).nth(0);
  await expect(first.getByTestId('check-type')).toHaveText('Card number');
  await expect(first.getByTestId('check-required')).toHaveText('Required');
  await expect(first.getByTestId('check-snippet')).toContainText('4111 1111 1111 1112');
  await expect(first.getByTestId('check-where')).toHaveText('Row 13 \u00b7 Description');
  await expect(items(page).nth(1).getByTestId('check-snippet')).toHaveText('Dallas');
  await expect(items(page).nth(2).getByTestId('check-snippet')).toHaveText('Austin');

  expect(await page.evaluate(async () => window.__pii.canExport())).toEqual({
    ok: false,
    mustDecide: 1,
  });
  expect(
    await page.evaluate(async () =>
      window.__pii.exportCleaned().then(
        () => 'resolved',
        (e) => e.code
      )
    )
  ).toBe('EXPORT_BLOCKED');

  await page.getByTestId('check-close').click();
  await expect(page.getByTestId('check-panel')).toBeHidden();

  await page.getByTestId('step-export').click();
  await expect(page.getByTestId('export-blocked-reason')).toContainText(
    'Decide on 1 item first'
  );
  await page.getByTestId('export-open-check').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  const firstId = await items(page).nth(0).getAttribute('data-id');
  expect(await page.evaluate(async () => document.activeElement?.getAttribute('data-id'))).toBe(firstId);

  // Keys that are not decisions must change nothing.
  await page.keyboard.press('x');
  await page.keyboard.press('F2');
  await expect(items(page).nth(0)).toHaveAttribute('data-status', 'pending');
  await expect(items(page)).toHaveCount(3);
  expect(await page.evaluate(async () => window.__pii.canExport())).toEqual({
    ok: false,
    mustDecide: 1,
  });

  // Apply the near-miss card.
  await page.keyboard.press('a');
  await expect.poll(() => page.evaluate(async () => window.__pii.canExport())).toEqual({
    ok: true,
    mustDecide: 0,
  });
  await expect(page.getByTestId('export-blocked-reason')).toBeHidden();
  await expect(items(page)).toHaveCount(2);
  expect(await page.evaluate(async () => document.activeElement?.getAttribute('data-id'))).toBe(
    await items(page).nth(0).getAttribute('data-id')
  );
  await expect(items(page).nth(0).getByTestId('check-snippet')).toHaveText('Dallas');

  // Ignore Dallas, then Austin.
  await page.keyboard.press('n');
  await expect(items(page)).toHaveCount(1);
  await page.keyboard.press('n');
  await expect(items(page)).toHaveCount(0);
  await expect(page.getByTestId('check-empty')).toContainText('All decided. Your file is ready.');
  await expect(page.getByTestId('check-badge')).toBeHidden();
  await expect(page.getByTestId('check-count-required')).toBeHidden();
  await expect(page.getByTestId('check-count-optional')).toBeHidden();
  expect(await page.evaluate(async () => window.__pii.summary().leftForReview)).toBe(0);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('check-panel')).toBeHidden();

  // ---------- Terms ----------
  await page.getByTestId('step-review').click();
  await page.getByTestId('term-open').click();
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await page.getByTestId('term-text').fill('SPRING25');
  await page.getByTestId('term-type').selectOption({ label: 'Other' });
  await page.getByTestId('term-add').click();

  await expect(page.locator('[data-testid="term-item"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="term-item"]')).toHaveAttribute('data-term', 'spring25');
  await expect(page.getByTestId('term-dialog')).toBeVisible();

  const termDets = () =>
    page.evaluate(async () => window.__pii.detections().filter((d) => d.method === 'term'));
  await expect.poll(termDets).toHaveLength(1);
  const springDet = (await termDets())[0];
  expect(springDet.type).toBe('TERM');
  expect(springDet.row).toBe(22);
  expect(springDet.status).toBe('applied');
  expect(springDet.placeholder).toBe('[TERM_1]');
  expect(await page.evaluate(async () => window.__pii.output().text)).toContain('[TERM_1]');

  await page.getByTestId('term-text').fill('jdoe84');
  await page.getByTestId('term-type').selectOption({ label: 'Customer or account ID' });
  await page.getByTestId('term-add').click();
  await expect.poll(termDets).toHaveLength(2);
  const idDet = (await termDets()).find((d) => d.type === 'ID');
  expect(idDet).toBeTruthy();
  expect(idDet.placeholder).toBe('[ID_1]');

  await page
    .locator('[data-testid="term-item"][data-term="spring25"] [data-testid="term-remove"]')
    .click();
  await expect(page.locator('[data-testid="term-item"][data-term="spring25"]')).toHaveCount(0);
  await expect.poll(termDets).toHaveLength(1);
  expect((await termDets())[0].type).toBe('ID');
  await page.getByTestId('term-close').click();
  await expect(page.getByTestId('term-dialog')).toBeHidden();

  // ---------- Mark as personal from a selection ----------
  await page.evaluate(async () => {
    window.__pii.reset();
    return window.__pii.loadSample('email');
  });
  await expect(page.getByTestId('doc')).toBeVisible();

  await page.evaluate(async () => {
    const docEl = document.getElementById('doc');
    const target = 'Northwind Traders';
    const full = docEl.textContent;
    const index = full.indexOf(target);
    if (index < 0) throw new Error('target text not found');
    const walker = document.createTreeWalker(docEl, NodeFilter.SHOW_TEXT);
    let node;
    let count = 0;
    let startNode = null;
    let startOff = 0;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (startNode === null && index < count + len) {
        startNode = node;
        startOff = index - count;
      }
      if (startNode !== null && index + target.length <= count + len) {
        const range = document.createRange();
        range.setStart(startNode, startOff);
        range.setEnd(node, index + target.length - count);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        break;
      }
      count += len;
    }
  });

  await expect(page.getByTestId('mark-selection')).toBeVisible();
  await page.getByTestId('mark-selection').click();
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  expect(await page.getByTestId('term-text').inputValue()).toBe('Northwind Traders');
  await page.getByTestId('term-close').click();

  // ---------- Terms apply to every loaded file ----------
  await page.evaluate(async () => {
    window.__pii.reset();
    await window.__pii.loadSample('tickets');
    await window.__pii.loadSample('customers');
  });
  await page.evaluate(async () => await window.__pii.addTerm('email', 'TERM'));
  const flags = await page.evaluate(async () =>
    window.__pii.datasets().map((d) =>
      window.__pii.detections(d.id).some((x) => x.method === 'term')
    )
  );
  expect(flags).toEqual([true, true]);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
