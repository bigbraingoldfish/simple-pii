import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(
  readFileSync(resolve(here, '../fixtures/reference-values.json'), 'utf8')
);
const rules = JSON.parse(readFileSync(resolve(here, '../fixtures/rules-v1.json'), 'utf8'));

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const WORD = { mask: 'masked', remove: 'removed', keep: 'kept', placeholder: 'placeholder' };

function fmt(n) {
  return Number(n).toLocaleString('en-US');
}

function expectedFor(key) {
  const counts = reference.samples[key].counts;
  const prefixTypes = [];
  const chipTypes = [];
  const chipTexts = {};
  for (const cat of rules.catalog) {
    const count = counts[cat.type] || 0;
    if (count <= 0) continue;
    if (cat.prefix != null) {
      prefixTypes.push(cat.type);
    } else {
      chipTypes.push(cat.type);
      chipTexts[cat.type] = cat.label + ' ' + fmt(count) + ' found, ' + WORD[cat.default];
    }
  }
  return { prefixTypes, chipTypes, chipTexts, counts };
}

async function openPage(browser, { dark = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: dark ? 'dark' : 'light',
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('request', (req) => requests.push(req.url()));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
}

function typeArray(page) {
  return page
    .locator('[data-testid="rail-type"]')
    .evaluateAll((els) => els.map((el) => el.dataset.type));
}

function chipArray(page) {
  return page
    .locator('[data-testid="rail-chip"]')
    .evaluateAll((els) => els.map((el) => el.dataset.type));
}

test.describe('UI-E20 findings rail', () => {
  test('every sample lists types in two groups with real counts and rule words', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser);
    for (const key of ['tickets', 'customers', 'email', 'chats']) {
      await loadSample(page, key);
      const expected = expectedFor(key);
      expect(await typeArray(page)).toEqual(expected.prefixTypes);
      expect(await chipArray(page)).toEqual(expected.chipTypes);

      for (const type of expected.prefixTypes) {
        const count = await page
          .locator('[data-testid="rail-type"][data-type="' + type + '"] [data-testid="rail-count"]')
          .textContent();
        expect(count).toBe(fmt(expected.counts[type]) + ' found');
      }
      for (const type of expected.chipTypes) {
        const text = await page
          .locator('[data-testid="rail-chip"][data-type="' + type + '"]')
          .textContent();
        expect(text).toBe(expected.chipTexts[type]);
      }
    }
    problems();
    await context.close();
  });

  test('tickets intro and old panels are gone; one row open at a time', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await expect(page.getByTestId('rail-intro')).toHaveText(
      'We found 119 personal details in 24 rows. Everything below is already handled with safe defaults.'
    );
    for (const id of [
      'findings-panel',
      'columns-panel',
      'treatment-select',
      'type-lock',
      'panel-toggle-findings',
      'panel-toggle-columns',
    ]) {
      await expect(page.getByTestId(id)).toHaveCount(0);
    }

    await page
      .locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-head"]')
      .click();
    await expect(
      page.locator('[data-testid="treatment-seg"][data-type="NAME"]')
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-body"]')
    ).not.toHaveAttribute('hidden', /.*/);

    await page
      .locator('[data-testid="rail-type"][data-type="EMAIL"] [data-testid="rail-type-head"]')
      .click();
    await expect(page.locator('[data-testid="treatment-seg"]:visible')).toHaveCount(1);
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-body"]')
    ).toHaveAttribute('hidden', /.*/);
    problems();
    await context.close();
  });

  test('Person name flow: options, note, Mask, masked cells, Undo', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await page
      .locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-head"]')
      .click();
    const seg = page.locator('[data-testid="treatment-seg"][data-type="NAME"]');
    await expect(seg.locator('[data-testid="treatment-opt"]')).toHaveText([
      'Placeholder',
      'Mask',
      'Remove',
      'Keep',
    ]);
    await expect(
      seg.locator('[data-testid="treatment-opt"][data-value="placeholder"][aria-pressed="true"]')
    ).toHaveCount(1);
    const nameRow = page.locator('[data-testid="rail-type"][data-type="NAME"]');
    await expect(nameRow.getByTestId('treatment-note')).toHaveText(
      'The same value gets the same placeholder everywhere, so the AI can still tell them apart.'
    );

    await seg.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
    await page.evaluate(() => window.__pii.whenIdle());

    const seg2 = page.locator('[data-testid="treatment-seg"][data-type="NAME"]');
    await expect(
      seg2.locator('[data-testid="treatment-opt"][data-value="mask"][aria-pressed="true"]')
    ).toHaveCount(1);
    await expect(page.locator('[data-testid="rail-type"][data-type="NAME"]').getByTestId('treatment-note')).toHaveText(
      'Most of it is hidden; the last few characters stay.'
    );
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-example"]')
    ).toHaveText('M. G.');

    const col3 = await page
      .locator('#grid td[data-col="3"]')
      .evaluateAll((els) => els.map((el) => el.textContent));
    expect(col3.length).toBeGreaterThan(0);
    for (const text of col3) expect(text.startsWith('[NAME')).toBe(false);
    const firstCell = await page.evaluate(() => {
      const td = document.querySelector('#grid td[data-row="1"][data-col="3"]');
      return td ? td.textContent : null;
    });
    expect(firstCell).toBe('M. G.');

    await expect(page.locator('.toast-message')).toHaveText(
      /62 .+ items will now use Mask\./
    );
    await page.locator('[data-testid="toast-undo"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-example"]')
    ).toHaveText('[NAME_1]');
    const restoredCell = await page.evaluate(() => {
      const td = document.querySelector('#grid td[data-row="1"][data-col="3"]');
      return td ? td.textContent : null;
    });
    expect(restoredCell).toBe('[NAME_1]');
    problems();
    await context.close();
  });

  test('locked chips: SECRET is a static span, Card number offers Mask and Remove', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    const secret = page.locator('[data-testid="rail-chip"][data-type="SECRET"]');
    await expect(secret).toHaveCount(1);
    const secretInfo = await secret.evaluate((el) => ({
      tag: el.tagName,
      role: el.getAttribute('role'),
      tabindex: el.getAttribute('tabindex'),
    }));
    expect(secretInfo).toEqual({ tag: 'SPAN', role: null, tabindex: null });
    await expect(
      page.locator('#rail').getByRole('button', { name: /^Password or secret key/ })
    ).toHaveCount(0);

    const card = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
    await expect(card).toHaveJSProperty('tagName', 'BUTTON');
    await expect(card).toHaveAttribute('aria-expanded', 'false');
    await card.click();
    const cardSeg = page.locator('[data-testid="treatment-seg"][data-type="CARD_NUMBER"]');
    await expect(cardSeg.locator('[data-testid="treatment-opt"]')).toHaveText([
      'Mask',
      'Remove',
    ]);
    await cardSeg.locator('[data-testid="treatment-opt"][data-value="remove"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]')).toHaveText(
      'Card number 2 found, removed'
    );
    await page.locator('[data-testid="toast-undo"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]')).toHaveText(
      'Card number 2 found, masked'
    );
    problems();
    await context.close();
  });

  test('column settings open in a sheet; skipping a column leaves its values', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await page.locator('[data-testid="columns-open"]').click();
    await expect(page.locator('#columns-sheet')).toBeVisible();
    await expect(page.locator('#columns-sheet [data-testid="column-row"]')).toHaveCount(11);
    await page
      .locator('#columns-sheet [data-testid="column-mode"][data-col="3"]')
      .selectOption('SKIP');
    await page.evaluate(() => window.__pii.whenIdle());
    await page.locator('[data-testid="columns-sheet-close"]').click();
    await expect(page.locator('#columns-sheet')).toBeHidden();

    await page.getByTestId('view-clean').click();
    await page.evaluate(() => window.__pii.whenIdle());
    if ((await page.locator('#grid th[data-col="3"]').count()) === 0) {
      await page.getByTestId('show-all-columns').click();
    }
    const cells = await page
      .locator('#grid td[data-col="3"]')
      .evaluateAll((els) => els.map((el) => el.textContent));
    expect(cells.length).toBeGreaterThan(0);
    expect(cells[0]).toBe('Maria Gonzalez');
    for (const text of cells) expect(text).not.toContain('[NAME');
    await expect(page.locator('#grid th[data-col="3"]')).toContainText('Not changed');
    problems();
    await context.close();
  });

  test('rail tools: term open, hint, and column settings', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await expect(page.getByTestId('term-open')).toHaveText('Add a word to always remove');
    await expect(page.locator('.rail-hint')).toContainText(
      'Or select any text in your data and choose Remove this.'
    );
    await expect(page.getByTestId('columns-open')).toHaveText('Column settings');
    await page.getByTestId('term-open').click();
    await expect(page.getByTestId('term-dialog')).toBeVisible();
    await page.getByTestId('term-close').click();
    problems();
    await context.close();
  });

  test('dark theme repeats the rail layout', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { dark: true });
    await loadSample(page, 'tickets');
    const expected = expectedFor('tickets');
    expect(await typeArray(page)).toEqual(expected.prefixTypes);
    expect(await chipArray(page)).toEqual(expected.chipTypes);
    for (const type of expected.prefixTypes) {
      const count = await page
        .locator('[data-testid="rail-type"][data-type="' + type + '"] [data-testid="rail-count"]')
        .textContent();
      expect(count).toBe(fmt(expected.counts[type]) + ' found');
    }
    await expect(page.getByTestId('rail-intro')).toHaveText(
      'We found 119 personal details in 24 rows. Everything below is already handled with safe defaults.'
    );
    await page
      .locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-head"]')
      .click();
    await expect(
      page.locator('[data-testid="treatment-seg"][data-type="NAME"] [data-testid="treatment-opt"]')
    ).toHaveText(['Placeholder', 'Mask', 'Remove', 'Keep']);
    problems();
    await context.close();
  });
});
