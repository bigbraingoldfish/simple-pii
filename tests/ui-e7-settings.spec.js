import { test, expect } from '@playwright/test';
import {
  chooseTreatment,
  openRailEntry,
  clearTypeFilter,
  openColumnsSheet,
  setColumnMode,
  closeColumnsSheet,
} from './helpers/rail.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const CHOICES_KEY = 'simple-pii:choices:v1';

async function openTestPage(browser) {
  // 1440px wide: the Review panels are expanded by default, so the treatment
  // and column controls are directly usable.
  const context = await browser.newContext({ viewport: { width: 1440, height: 800 } });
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

async function readStoredChoices(page) {
  return page.evaluate(async (key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    try {
      return { raw, parsed: JSON.parse(raw) };
    } catch {
      return { raw, parsed: null };
    }
  }, CHOICES_KEY);
}

async function readRulesDownload(page, click, testInfo, name) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  expect(download.suggestedFilename()).toBe('simple-pii-rules-2026-03-02.json');
  const target = testInfo.outputPath(name);
  await download.saveAs(target);
  const fs = await import('node:fs');
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

test('settings dialog opens, remembers its default, and closes with Escape or the button', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.getByTestId('remember-toggle')).toBeChecked();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('treatments and column modes survive a reload without storing any values', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('screen-clean')).toBeVisible();

  await chooseTreatment(page, 'EMAIL', 'mask');
  await setColumnMode(
    page,
    '#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]',
    'SKIP'
  );
  await closeColumnsSheet(page);

  const stored = await readStoredChoices(page);
  expect(stored).not.toBeNull();
  expect(stored.parsed).toEqual({
    treatments: { EMAIL: 'mask' },
    columns: { agent: 'SKIP' },
  });
  expect(stored.raw).not.toContain('maria.gonzalez@example.com');
  expect(stored.raw).not.toContain('Sam Rivera');
  expect(stored.raw).not.toContain('4111 1111 1111 1111');

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(await page.evaluate(async () => window.__pii.treatments().EMAIL)).toBe('mask');

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('saved-choices-note')).toHaveText(
    'Used your saved choices for 1 column.'
  );
  await openColumnsSheet(page);
  await expect(
    page.locator('#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]')
  ).toHaveValue('SKIP');
  await closeColumnsSheet(page);
  await openRailEntry(page, 'EMAIL');
  await page.locator('[data-testid="rail-type-head"][data-type="EMAIL"]').click();
  await expect(
    page.locator(
      '[data-testid="treatment-seg"][data-type="EMAIL"] [data-testid="treatment-opt"][data-value="mask"][aria-pressed="true"]'
    )
  ).toHaveCount(1);
  await clearTypeFilter(page);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('remembering off does not keep new choices', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('remember-toggle')).toBeChecked();
  await page.getByTestId('remember-toggle').uncheck();
  await page.getByTestId('settings-close').click();

  await expect
    .poll(() => readStoredChoices(page))
    .toEqual({ raw: '{"remember":false}', parsed: { remember: false } });
  await chooseTreatment(page, 'PHONE', 'remove');

  const stored = await readStoredChoices(page);
  expect(stored.raw).toBe('{"remember":false}');

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('remember-toggle')).not.toBeChecked();
  await page.getByTestId('settings-close').click();
  expect(await page.evaluate(async () => window.__pii.treatments().PHONE)).toBe('placeholder');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('rules export writes treatments, columns, and optional terms', async ({
  browser,
}, testInfo) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await chooseTreatment(page, 'EMAIL', 'mask');
  await setColumnMode(
    page,
    '#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]',
    'SKIP'
  );
  await closeColumnsSheet(page);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await page.getByTestId('rules-include-terms').uncheck();

  const payload = await readRulesDownload(
    page,
    () => page.getByTestId('rules-export').click(),
    testInfo,
    'rules-plain.json'
  );
  expect(payload).toEqual({
    format: 'simple-pii-team-rules',
    version: 1,
    name: 'Team rules',
    treatments: { EMAIL: 'mask' },
    columns: { agent: 'SKIP' },
  });

  await page.getByTestId('rules-include-terms').check();
  await page.evaluate(async () => await window.__pii.addTerm('SPRING25'));

  const withTerms = await readRulesDownload(
    page,
    () => page.getByTestId('rules-export').click(),
    testInfo,
    'rules-terms.json'
  );
  expect(withTerms).toEqual({
    format: 'simple-pii-team-rules',
    version: 1,
    name: 'Team rules',
    treatments: { EMAIL: 'mask' },
    columns: { agent: 'SKIP' },
    terms: [{ text: 'SPRING25', type: 'TERM' }],
  });

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('rules import validates the file and applies allowed choices', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('settings-open').click();

  const rulesFile = {
    format: 'simple-pii-team-rules',
    version: 1,
    name: 'Team rules',
    treatments: { NAME: 'mask', CARD_NUMBER: 'placeholder' },
    columns: { phone: 'SKIP' },
    terms: [{ text: 'Acme', type: 'TERM' }],
  };
  await page.getByTestId('rules-import').setInputFiles({
    name: 'rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(rulesFile)),
  });

  await expect(page.getByTestId('rules-status')).toHaveText(
    'Loaded "Team rules": 1 type, 1 column, 1 word.'
  );
  expect(await page.evaluate(async () => window.__pii.treatments().NAME)).toBe('mask');
  expect(await page.evaluate(async () => window.__pii.treatments().CARD_NUMBER)).toBe('mask');
  await page.getByTestId('settings-close').click();
  await openColumnsSheet(page);
  await expect(
    page.locator('#columns-sheet [data-testid="column-mode"][aria-label="How to handle Phone"]')
  ).toHaveValue('SKIP');
  await closeColumnsSheet(page);
  await page.getByTestId('settings-open').click();

  await page.getByTestId('rules-import').setInputFiles({
    name: 'not-rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({})),
  });
  await expect(page.getByTestId('rules-status')).toHaveText(
    "That file isn't a Simple PII rules file."
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('clearing saved data removes every key and shows the first-visit notice again', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await chooseTreatment(page, 'EMAIL', 'mask');
  expect((await readStoredChoices(page)).parsed.treatments.EMAIL).toBe('mask');

  await page.getByTestId('settings-open').click();
  await page.getByTestId('clear-saved').click();
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('rules-status')).toHaveText('Saved choices cleared.');

  expect(
    await page.evaluate(async () =>
      Object.keys(localStorage).filter((key) => key.startsWith('simple-pii:'))
    )
  ).toEqual([]);
  expect(await page.evaluate(async () => window.__pii.treatments().EMAIL)).toBe('placeholder');
  await expect(page.getByTestId('remember-toggle')).not.toBeChecked();

  await page.goto(ORIGIN);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await expect(page.getByTestId('notice-card')).toBeVisible();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('reset() keeps the saved choices and the remember-off choice', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await chooseTreatment(page, 'EMAIL', 'mask');
  await setColumnMode(
    page,
    '#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]',
    'SKIP'
  );
  await closeColumnsSheet(page);

  const stored = await readStoredChoices(page);
  expect(stored.parsed).toEqual({ treatments: { EMAIL: 'mask' }, columns: { agent: 'SKIP' } });

  await page.evaluate(async () => window.__pii.reset());
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);

  // The saved choices survive the reset and are still in storage untouched.
  expect(await page.evaluate(async () => window.__pii.treatments().EMAIL)).toBe('mask');
  expect((await readStoredChoices(page)).parsed).toEqual({
    treatments: { EMAIL: 'mask' },
    columns: { agent: 'SKIP' },
  });

  // Load the sample again: the saved column mode still applies.
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('saved-choices-note')).toHaveText(
    'Used your saved choices for 1 column.'
  );
  await openColumnsSheet(page);
  await expect(
    page.locator('#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]')
  ).toHaveValue('SKIP');
  await closeColumnsSheet(page);

  // A remember-off choice is not silently re-enabled by reset().
  await page.getByTestId('settings-open').click();
  await page.getByTestId('remember-toggle').uncheck();
  await page.getByTestId('settings-close').click();
  await page.evaluate(async () => window.__pii.reset());
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('remember-toggle')).not.toBeChecked();
  await page.getByTestId('settings-close').click();

  // With remembering off, a new treatment change is not persisted.
  const before = (await readStoredChoices(page)).raw;
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await chooseTreatment(page, 'PHONE', 'remove');
  expect((await readStoredChoices(page)).raw).toBe(before);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
