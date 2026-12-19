import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { clearTypeFilter } from './helpers/rail.js';

const here = dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(
  readFileSync(resolve(here, '../fixtures/reference-values.json'), 'utf8')
);
const rules = JSON.parse(readFileSync(resolve(here, '../fixtures/rules-v1.json'), 'utf8'));

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const TREATMENT = {
  placeholder: 'Placeholder',
  mask: 'Masked',
  remove: 'Removed',
  keep: 'Kept as written',
};

function fmt(n) {
  return Number(n).toLocaleString('en-US');
}

function expectedFor(key) {
  const counts = reference.samples[key].counts;
  const prefixTypes = [];
  const chipTypes = [];
  const treatmentWords = {};
  for (const cat of rules.catalog) {
    const count = counts[cat.type] || 0;
    if (count <= 0) continue;
    treatmentWords[cat.type] = TREATMENT[cat.default];
    if (cat.prefix != null) {
      prefixTypes.push(cat.type);
    } else {
      chipTypes.push(cat.type);
    }
  }
  return { prefixTypes, chipTypes, treatmentWords, counts };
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
        const cat = rules.catalog.find((c) => c.type === type);
        const row = page.locator('[data-testid="rail-type"][data-type="' + type + '"]');
        const head = row.locator('[data-testid="rail-type-head"]');
        const count = await head.locator('[data-testid="rail-count"]').textContent();
        expect(count).toBe(fmt(expected.counts[type]) + ' found');
        await expect(head.locator('.rail-label')).toHaveText(cat.label);
        await expect(head.locator('[data-testid="rail-treatment"]')).toHaveText(
          expected.treatmentWords[type]
        );
      }
      for (const type of expected.chipTypes) {
        const cat = rules.catalog.find((c) => c.type === type);
        const chip = page.locator('[data-testid="rail-chip"][data-type="' + type + '"]');
        await expect(chip.locator('.rail-label')).toHaveText(cat.label);
        await expect(chip.locator('[data-testid="rail-count"]')).toHaveText(
          fmt(expected.counts[type]) + ' found'
        );
        await expect(chip.locator('[data-testid="rail-treatment"]')).toHaveText(
          expected.treatmentWords[type]
        );
      }
      await expect(page.locator('[data-testid="rail-meta"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="rail-rule"]')).toHaveCount(0);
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
    ).toHaveCount(1);

    await page
      .locator('[data-testid="rail-type"][data-type="EMAIL"] [data-testid="rail-type-head"]')
      .click();
    await expect(page.locator('[data-testid="treatment-seg"]:visible')).toHaveCount(1);
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-body"]')
    ).toHaveCount(0);
    await expect(
      page.locator('[data-testid="rail-type-head"][data-type="NAME"]')
    ).toHaveAttribute('aria-expanded', 'false');
    await clearTypeFilter(page);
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
    await expect(seg.locator('[data-testid="treatment-name"]')).toHaveText([
      'Placeholder',
      'Mask',
      'Remove',
      'Keep',
    ]);
    await expect(
      seg.locator('[data-testid="treatment-opt"][data-value="placeholder"][aria-checked="true"]')
    ).toHaveCount(1);
    await expect(
      seg
        .locator('[data-testid="treatment-opt"][data-value="placeholder"]')
        .locator('[data-testid="treatment-effect"]')
    ).toHaveText(
      'Each different value gets its own label, the same in every file you clean in this tab. The AI can count and compare them, and you can put them back.'
    );

    await seg.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
    await page.evaluate(() => window.__pii.whenIdle());

    const seg2 = page.locator('[data-testid="treatment-seg"][data-type="NAME"]');
    await expect(
      seg2.locator('[data-testid="treatment-opt"][data-value="mask"][aria-checked="true"]')
    ).toHaveCount(1);
    await expect(
      seg2
        .locator('[data-testid="treatment-opt"][data-value="mask"]')
        .locator('[data-testid="treatment-effect"]')
    ).toHaveText(
      'Hides most of it, as shown. Different values can end up looking the same. Can\'t be put back.'
    );
    await expect(
      page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-example"]')
    ).toHaveText('M. G.');

    await clearTypeFilter(page);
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

  test('every Numbers and secrets row is a selectable button', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    const secret = page.locator('[data-testid="rail-chip"][data-type="SECRET"]');
    await expect(secret).toHaveCount(1);
    const secretInfo = await secret.evaluate((el) => ({
      tag: el.tagName,
      role: el.getAttribute('role'),
      pressed: el.getAttribute('aria-pressed'),
      staticClass: el.classList.contains('is-static'),
      typeWrapper: Boolean(el.closest('[data-testid="rail-type"]')),
      headId: Boolean(el.closest('#rail-type-head')),
      label: el.querySelector('.rail-label') ? el.querySelector('.rail-label').textContent : null,
      count: el.querySelector('[data-testid="rail-count"]')
        ? el.querySelector('[data-testid="rail-count"]').textContent
        : null,
      rule: el.querySelector('[data-testid="rail-treatment"]')
        ? el.querySelector('[data-testid="rail-treatment"]').textContent
        : null,
    }));
    expect(secretInfo).toEqual({
      tag: 'BUTTON',
      role: null,
      pressed: 'false',
      staticClass: false,
      typeWrapper: false,
      headId: false,
      label: 'Password or secret key',
      count: '3 found',
      rule: 'Removed',
    });

    await secret.click();
    await expect(secret).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('type-filter')).toHaveText(
      'Showing 3 rows with Password or secret key'
    );
    await expect(page.locator('#grid tbody tr')).toHaveCount(3);
    await expect(
      page.locator('#rail [data-testid="treatment-seg"][data-type="SECRET"]')
    ).toHaveCount(0);
    await page.getByTestId('type-filter-clear').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('#grid tbody tr')).toHaveCount(24);
    await expect(secret).toHaveAttribute('aria-pressed', 'false');

    const card = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
    await expect(card).toHaveJSProperty('tagName', 'BUTTON');
    await expect(card).toHaveAttribute('aria-pressed', 'false');
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    const cardSeg = page.locator('#rail [data-testid="treatment-seg"][data-type="CARD_NUMBER"]');
    await expect(cardSeg.locator('[data-testid="treatment-name"]')).toHaveText([
      'Mask',
      'Remove',
    ]);
    await cardSeg.locator('[data-testid="treatment-opt"][data-value="remove"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    const cardChip = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
    await expect(cardChip.locator('.rail-label')).toHaveText('Card number');
    await expect(cardChip.locator('[data-testid="rail-count"]')).toHaveText('2 found');
    await expect(cardChip.locator('[data-testid="rail-treatment"]')).toHaveText('Removed');
    await page.locator('[data-testid="toast-undo"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(cardChip.locator('.rail-label')).toHaveText('Card number');
    await expect(cardChip.locator('[data-testid="rail-count"]')).toHaveText('2 found');
    await expect(cardChip.locator('[data-testid="rail-treatment"]')).toHaveText('Masked');
    await clearTypeFilter(page);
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
    await expect(page.getByTestId('column-filter')).toBeVisible();
    if ((await page.locator('#grid th[data-col="3"]').count()) === 0) {
      await page.getByTestId('show-all-columns').click();
    }
    await expect(page.getByTestId('show-all-columns')).toHaveAttribute('aria-pressed', 'true');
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
      page.locator('[data-testid="treatment-seg"][data-type="NAME"] [data-testid="treatment-name"]')
    ).toHaveText(['Placeholder', 'Mask', 'Remove', 'Keep']);
    problems();
    await context.close();
  });

  test('a kept type shows the kept badge, not an example', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await page.evaluate(async () => {
      await window.__pii.setTreatment('NAME', 'keep');
      await window.__pii.whenIdle();
    });
    const row = page.locator('[data-testid="rail-type"][data-type="NAME"]');
    await expect(row.locator('[data-testid="rail-kept"]')).toBeVisible();
    await expect(row.locator('[data-testid="rail-kept"]')).toHaveText('kept as written');
    await expect(row.locator('[data-testid="rail-example"]')).toHaveCount(0);
    await expect(row.locator('[data-testid="rail-treatment"]')).toHaveCount(0);
    await expect(row.locator('[data-testid="rail-count"]')).toHaveText('62 found, 62 kept');
    const keptColor = await row.evaluate((el) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      probe.style.color = 'var(--attn)';
      const attn = getComputedStyle(probe).color;
      probe.remove();
      const kept = el.querySelector('.rail-count-kept');
      return { attn, kept: kept ? getComputedStyle(kept).color : null };
    });
    expect(keptColor.kept).toBe(keptColor.attn);

    await page.evaluate(async () => {
      await window.__pii.setTreatment('NAME', 'placeholder');
      await window.__pii.whenIdle();
    });
    await expect(row.locator('[data-testid="rail-kept"]')).toHaveCount(0);
    await expect(row.locator('[data-testid="rail-example"]')).toHaveText('[NAME_1]');
    await expect(row.locator('[data-testid="rail-treatment"]')).toHaveCount(1);
    problems();
    await context.close();
  });
});
