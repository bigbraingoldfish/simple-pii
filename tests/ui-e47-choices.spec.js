// UI-E47 — treatment cards with live previews and plain effects, merge warnings
// for Mask and Remove, and a cross-file treatment toast.
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const EFFECTS = [
  'Each different value gets its own label, the same in every file you clean in this tab. The AI can count and compare them, and you can put them back.',
  "Hides most of it, as shown. Different values can end up looking the same. Can't be put back.",
  "Every value becomes the same marker. The AI can't tell them apart. Can't be put back.",
  "Goes to the AI as written. You'll be asked to confirm before you copy or download.",
];

const CAPTION =
  'Card, bank, password, Social Security and National Insurance numbers never get placeholders, so they can never come back into an AI answer. Masked numbers keep the last 4 digits.';

async function openPage(browser, { colorScheme = 'light' } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme,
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
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
  }, key);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function openEmail(page) {
  const clear = page.locator('[data-testid="type-filter-clear"]');
  if ((await clear.count()) > 0 && (await clear.first().isVisible())) {
    await clear.first().click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  await page
    .locator('[data-testid="rail-type"][data-type="EMAIL"] [data-testid="rail-type-head"]')
    .click();
  await expect(page.locator('[data-testid="treatment-seg"][data-type="EMAIL"]')).toBeVisible();
}

test('Email address shows four cards with live previews and plain effects', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');
  await openEmail(page);

  const panel = page.locator('[data-testid="treatment-panel"]');
  await expect(panel).toBeVisible();

  const cards = panel.locator('[data-testid="treatment-opt"]');
  await expect(cards).toHaveCount(4);
  expect(await cards.evaluateAll((els) => els.map((el) => el.getAttribute('data-value')))).toEqual([
    'placeholder',
    'mask',
    'remove',
    'keep',
  ]);
  await expect(cards.locator('[data-testid="treatment-name"]')).toHaveText([
    'Placeholder',
    'Mask',
    'Remove',
    'Keep',
  ]);
  await expect(cards.locator('[data-testid="treatment-preview"]')).toHaveText([
    '[EMAIL_1]',
    'm***@example.com',
    '[EMAIL REMOVED]',
    'maria.gonzalez@example.com',
  ]);
  await expect(cards.locator('[data-testid="treatment-effect"]')).toHaveText(EFFECTS);
  await expect(
    page.locator('[data-testid="treatment-opt"][data-value="placeholder"]')
  ).toHaveAttribute('aria-checked', 'true');
  for (const value of ['mask', 'remove', 'keep']) {
    await expect(
      page.locator('[data-testid="treatment-opt"][data-value="' + value + '"]')
    ).toHaveAttribute('aria-checked', 'false');
  }
  await expect(page.locator('[data-testid="treatment-seg"][data-type="EMAIL"]')).toHaveAttribute(
    'role',
    'radiogroup'
  );
  await expect(page.locator('[data-testid="treatment-' + 'note"]')).toHaveCount(0);

  const overflow = await page.evaluate(() => {
    const rail = document.getElementById('rail');
    return rail.scrollWidth <= rail.clientWidth + 1;
  });
  expect(overflow).toBe(true);

  await page.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
  await page.evaluate(() => window.__pii.whenIdle());

  // Light merge-warning colors.
  const warning = page.locator('[data-testid="merge-warning"]');
  await expect(warning).toBeVisible();
  const colors = await warning.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return { color: style.color, backgroundColor: style.backgroundColor };
  });
  expect(colors).toEqual({
    color: 'rgb(180, 54, 26)',
    backgroundColor: 'rgb(253, 241, 236)',
  });

  mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E47-cards-light.png' });

  problems();
  await context.close();
});

test('Mask and Remove warn when different values merge', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');
  await openEmail(page);

  await page.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  const warning = page.locator('[data-testid="merge-warning"]');
  await expect(warning).toHaveText(
    '5 different values now look the same as another one, like j***@example.com (3 values). The AI will count them as one. Use Placeholder to keep them apart.'
  );

  const detections = await page.evaluate(() => window.__pii.detections());
  const n = new Set(
    detections
      .filter((d) => d.type === 'EMAIL' && d.status === 'applied')
      .map((d) => d.value.trim().toLowerCase())
  ).size;

  await page.locator('[data-testid="treatment-opt"][data-value="remove"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(warning).toHaveText(
    'All ' + n + " values now read [EMAIL REMOVED]. The AI can't tell them apart."
  );

  await page.locator('[data-testid="treatment-opt"][data-value="placeholder"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('[data-testid="merge-warning"]')).toHaveCount(0);

  problems();
  await context.close();
});

test('Single-treatment types get no panel and the caption says what is masked', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  await expect(page.locator('#rail-numbers .rail-caption')).toHaveText(CAPTION);

  await page.locator('[data-testid="rail-chip"][data-type="SECRET"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(
    page.locator('[data-testid="treatment-seg"][data-type="SECRET"]')
  ).toHaveCount(0);
  await expect(page.locator('[data-testid="treatment-panel"]')).toHaveCount(0);

  const clear = page.locator('[data-testid="type-filter-clear"]');
  if ((await clear.count()) > 0 && (await clear.first().isVisible())) {
    await clear.first().click();
    await page.evaluate(() => window.__pii.whenIdle());
  }

  problems();
  await context.close();
});

test('Card number offers only Mask and Remove', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  await page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]').click();
  await page.evaluate(() => window.__pii.whenIdle());

  const cards = page.locator('[data-testid="treatment-opt"]');
  await expect(cards).toHaveCount(2);
  expect(await cards.evaluateAll((els) => els.map((el) => el.getAttribute('data-value')))).toEqual([
    'mask',
    'remove',
  ]);
  await expect(cards.locator('[data-testid="treatment-name"]')).toHaveText(['Mask', 'Remove']);
  await expect(cards.locator('[data-testid="treatment-preview"]')).toHaveText([
    '**** **** **** 1111',
    '[CARD NUMBER REMOVED]',
  ]);
  await expect(
    page.locator('[data-testid="treatment-opt"][data-value="mask"]')
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.locator('[data-testid="treatment-opt"][data-value="remove"]')
  ).toHaveAttribute('aria-checked', 'false');

  problems();
  await context.close();
});

test('Changing a treatment with two files loaded names both files and the total', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');
  await loadSample(page, 'customers');
  await expect(page.locator('[data-testid="file-item"]')).toHaveCount(2);

  await page
    .locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-head"]')
    .click();
  await page.evaluate(() => window.__pii.whenIdle());

  await page.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
  await page.evaluate(() => window.__pii.whenIdle());

  await expect(page.locator('[data-testid="toast"] .toast-message')).toHaveText(
    'Person name now uses Mask in all 2 files (87 values).'
  );

  problems();
  await context.close();
});

test('Dark theme cards and warning use the dark tokens', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { colorScheme: 'dark' });
  await loadSample(page, 'tickets');
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await openEmail(page);

  const cards = page.locator('[data-testid="treatment-opt"]');
  await expect(cards).toHaveCount(4);
  await expect(cards.locator('[data-testid="treatment-name"]')).toHaveText([
    'Placeholder',
    'Mask',
    'Remove',
    'Keep',
  ]);
  await expect(cards.locator('[data-testid="treatment-preview"]')).toHaveText([
    '[EMAIL_1]',
    'm***@example.com',
    '[EMAIL REMOVED]',
    'maria.gonzalez@example.com',
  ]);
  await expect(cards.locator('[data-testid="treatment-effect"]')).toHaveText(EFFECTS);

  const checked = await page
    .locator('[data-testid="treatment-opt"][data-value="placeholder"]')
    .evaluate((el) => {
      const style = window.getComputedStyle(el);
      return { borderColor: style.borderColor, backgroundColor: style.backgroundColor };
    });
  expect(checked).toEqual({
    borderColor: 'rgb(195, 206, 255)',
    backgroundColor: 'rgb(31, 43, 85)',
  });

  await page.locator('[data-testid="treatment-opt"][data-value="mask"]').click();
  await page.evaluate(() => window.__pii.whenIdle());

  const warningColors = await page.locator('[data-testid="merge-warning"]').evaluate((el) => {
    const style = window.getComputedStyle(el);
    return { color: style.color, backgroundColor: style.backgroundColor };
  });
  expect(warningColors).toEqual({
    color: 'rgb(255, 138, 101)',
    backgroundColor: 'rgb(42, 26, 20)',
  });

  mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E47-cards-dark.png' });

  problems();
  await context.close();
});
