import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import {
  chooseTreatment,
  openColumnsSheet,
  setColumnMode,
  closeColumnsSheet,
} from './helpers/rail.js';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const CHOICES_KEY = 'simple-pii:choices:v1';
const NEW_TRUST =
  'Runs in this browser tab. Nothing is uploaded. You check every change before you download.';

async function openTestPage(browser, viewport = { width: 1440, height: 800 }) {
  const context = await browser.newContext({ viewport });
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
  const expectClean = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, consoleErrors, pageErrors, requests, expectClean };
}

async function loadTickets(page) {
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 20000 });
}

async function decideRequired(page) {
  for (let i = 0; i < 5; i += 1) {
    const change = page.getByTestId('decide-change');
    if (!(await change.isVisible().catch(() => false))) break;
    await change.click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
}

async function downloadClean(page, testInfo, name) {
  const dlPromise = page.waitForEvent('download');
  await page.getByTestId('download-clean').click();
  await confirmKept(page);
  const dl = await dlPromise;
  await dl.saveAs(testInfo.outputPath(name));
  await expect(page.getByTestId('done-panel')).toBeVisible();
}

async function exportRules(page, testInfo, name) {
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('rules-export').click(),
  ]);
  const target = testInfo.outputPath(name);
  await dl.saveAs(target);
  return { filename: dl.suggestedFilename(), payload: JSON.parse(fs.readFileSync(target, 'utf8')) };
}

async function focusInside(page, id) {
  return page.evaluate((dialogId) => {
    const d = document.getElementById(dialogId);
    return Boolean(d && d.contains(document.activeElement));
  }, id);
}

async function expectTrapped(page, id) {
  expect(await focusInside(page, id)).toBe(true);
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page, id), 'Tab press ' + i).toBe(true);
  }
}

async function activeId(page) {
  return page.evaluate(() => (document.activeElement && document.activeElement.id) || '');
}

test('remember off persists, blocks saving, and survives reload', async ({ browser }) => {
  const { context, page, expectClean } = await openTestPage(browser);

  await expect(page.getByTestId('trust-strip').locator('li')).toHaveCount(1);
  await expect(page.getByTestId('trust-strip')).toHaveText(NEW_TRUST);
  await loadTickets(page);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.getByTestId('settings-dialog')).toContainText(
    'Your settings are remembered on this computer. Your data never is.'
  );
  await expect(page.getByTestId('remember-toggle')).toBeChecked();
  await expect(page.locator('label[for="remember-toggle"]')).toHaveText(
    'Remember my settings on this computer'
  );
  await page.getByTestId('remember-toggle').uncheck();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), CHOICES_KEY)
  ).toBe('{"remember":false}');
  await page.getByTestId('settings-close').click();

  await chooseTreatment(page, 'EMAIL', 'mask');
  expect(
    await page.evaluate((key) => localStorage.getItem(key), CHOICES_KEY)
  ).toBe('{"remember":false}');

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('remember-toggle')).not.toBeChecked();
  await page.getByTestId('settings-close').click();
  expect(await page.evaluate(() => window.__pii.treatments().EMAIL)).toBe('placeholder');

  await page.getByTestId('settings-open').click();
  await page.getByTestId('remember-toggle').check();
  await page.getByTestId('settings-close').click();

  expectClean();
  await context.close();
});

test('team rules export any time and import with their name and terms', async ({
  browser,
}, testInfo) => {
  const { context, page, expectClean } = await openTestPage(browser);
  await loadTickets(page);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.getByTestId('rules-export')).toBeEnabled();
  await expect(page.getByTestId('rules-export')).toHaveText('Export team rules');
  await expect(page.getByTestId('rules-include-terms')).toBeChecked();
  await expect(page.getByTestId('rules-name')).toHaveValue('Team rules');

  const first = await exportRules(page, testInfo, 'rules-empty.json');
  expect(first.filename).toBe('simple-pii-rules-2026-03-02.json');
  expect(first.payload.format).toBe('simple-pii-team-rules');
  expect(first.payload.version).toBe(1);
  expect(first.payload.name).toBe('Team rules');
  expect(first.payload.terms).toEqual([]);
  await page.getByTestId('settings-close').click();

  await page.evaluate(() => window.__pii.addTerm('SPRING25'));
  await page.evaluate(() => window.__pii.whenIdle());
  await chooseTreatment(page, 'EMAIL', 'mask');
  await chooseTreatment(page, 'PHONE', 'remove');
  await chooseTreatment(page, 'NAME', 'keep');
  await setColumnMode(
    page,
    '#columns-sheet [data-testid="column-mode"][aria-label="How to handle Agent"]',
    'SKIP'
  );
  await setColumnMode(
    page,
    '#columns-sheet [data-testid="column-mode"][aria-label="How to handle Status"]',
    'SKIP'
  );
  await closeColumnsSheet(page);

  await page.getByTestId('settings-open').click();
  const second = await exportRules(page, testInfo, 'team-rules.json');
  expect(second.payload.name).toBe('Team rules');
  expect(second.payload.treatments).toEqual({ EMAIL: 'mask', PHONE: 'remove', NAME: 'keep' });
  expect(second.payload.columns).toEqual({ agent: 'SKIP', status: 'SKIP' });
  expect(second.payload.terms).toEqual([{ text: 'SPRING25', type: 'TERM' }]);
  const buffer = fs.readFileSync(testInfo.outputPath('team-rules.json'));

  const secondCtx = await openTestPage(browser);
  await secondCtx.page.getByTestId('settings-open').click();
  await secondCtx.page.getByTestId('rules-import').setInputFiles({
    name: 'team-rules.json',
    mimeType: 'application/json',
    buffer,
  });
  await expect(secondCtx.page.getByTestId('rules-status')).toHaveText(
    'Loaded "Team rules": 3 types, 2 columns, 1 word.'
  );
  expect(await secondCtx.page.evaluate(() => window.__pii.treatments().NAME)).toBe('keep');
  expect(await secondCtx.page.evaluate(() => window.__pii.treatments().EMAIL)).toBe('mask');
  expect(await secondCtx.page.evaluate(() => window.__pii.treatments().PHONE)).toBe('remove');
  secondCtx.expectClean();
  await secondCtx.context.close();

  expectClean();
  await context.close();
});

test('paste dialog resets each open and duplicate names are numbered', async ({ browser }) => {
  const { context, page, expectClean } = await openTestPage(browser);

  await page.getByTestId('paste-open').click();
  await expect(page.getByTestId('paste-dialog')).toBeVisible();
  await page.getByTestId('paste-text').fill('some pasted text');
  await expect(page.getByTestId('paste-submit')).toBeEnabled();
  await page.getByTestId('paste-cancel').click();
  await expect(page.getByTestId('paste-dialog')).toBeHidden();

  await page.getByTestId('paste-open').click();
  await expect(page.getByTestId('paste-text')).toHaveValue('');
  await expect(page.getByTestId('paste-name')).toHaveValue('pasted-text.txt');
  await expect(page.getByTestId('paste-submit')).toBeDisabled();

  await page.getByTestId('paste-text').fill('first pasted text 4111 1111 1111 1111');
  await page.getByTestId('paste-submit').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('file-switcher-name')).toHaveText('pasted-text.txt');
  await expect(page.getByTestId('file-item')).toHaveCount(1);

  await page.getByTestId('file-switcher').click();
  await page.getByTestId('add-another').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await expect(page.getByTestId('add-step')).toBeVisible();
  await page.getByTestId('paste-open').click();
  await page.getByTestId('paste-text').fill('second pasted text 4111 1111 1111 1111');
  await page.getByTestId('paste-submit').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('file-switcher-name')).toHaveText('pasted-text (2).txt');
  await expect(page.getByTestId('file-item')).toHaveCount(2);

  expectClean();
  await context.close();
});

test('a batch of files names every refused file and keeps the valid one', async ({
  browser,
}) => {
  const { context, page, expectClean } = await openTestPage(browser);
  const customers = fs.readFileSync('fixtures/samples/customer-list.csv');

  await page.getByTestId('file-input').setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10]) },
    { name: 'customers.csv', mimeType: 'text/csv', buffer: customers },
    { name: 'archive.zip', mimeType: 'application/zip', buffer: Buffer.from('PK\u0003\u0004') },
  ]);
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 20000 });
  await expect(page.getByTestId('file-switcher-name')).toHaveText('customers.csv');
  await expect(page.getByTestId('file-item')).toHaveCount(1);
  await expect(page.getByTestId('load-error')).toBeVisible();
  const lines = page.getByTestId('load-error-line');
  await expect(lines).toHaveCount(2);
  const texts = await lines.allTextContents();
  expect(texts.join('\n')).toContain('photo.png');
  expect(texts.join('\n')).toContain('archive.zip');

  await page.getByTestId('file-input').setInputFiles([
    { name: 'second.csv', mimeType: 'text/csv', buffer: customers },
  ]);
  await expect(page.getByTestId('file-switcher-name')).toHaveText('second.csv');
  await expect(page.getByTestId('load-error-line')).toHaveCount(0);
  await expect(page.getByTestId('load-error')).toBeHidden();

  expectClean();
  await context.close();
});

test('focus is trapped and returned in add and settings dialogs', async ({ browser }) => {
  const { context, page, expectClean } = await openTestPage(browser);

  await page.getByTestId('paste-open').click();
  await expectTrapped(page, 'paste-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('paste-dialog')).toBeHidden();
  expect(await activeId(page)).toBe('paste-open');

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expectTrapped(page, 'settings-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
  expect(await activeId(page)).toBe('settings-open');

  expectClean();
  await context.close();
});

test('focus is trapped and returned in review dialogs and sheets', async ({ browser }) => {
  const { context, page, expectClean } = await openTestPage(browser);
  await loadTickets(page);
  expect(await activeId(page)).toBe('file-switcher');

  await page.getByTestId('term-open').click();
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await expectTrapped(page, 'term-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('term-dialog')).toBeHidden();
  expect(await activeId(page)).toBe('term-open');

  const hl = page.getByTestId('hl').first();
  const hlId = await hl.getAttribute('data-id');
  await hl.click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await expectTrapped(page, 'det-popover');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('det-popover')).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const a = document.activeElement;
      return a && a.getAttribute ? a.getAttribute('data-id') : null;
    })
  ).toBe(hlId);

  await page.getByTestId('columns-open').click();
  await expect(page.getByTestId('columns-sheet')).toBeVisible();
  await expectTrapped(page, 'columns-sheet');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('columns-sheet')).toBeHidden();
  expect(await activeId(page)).toBe('columns-open');

  await page.locator('#grid').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('row-detail')).toBeVisible();
  await expectTrapped(page, 'row-detail');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('row-detail')).toHaveCount(0);
  expect(await activeId(page)).toBe('grid');

  await page.getByTestId('file-switcher').click();
  await expect(page.getByTestId('file-menu')).toBeVisible();
  await expectTrapped(page, 'file-menu');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('file-menu')).toBeHidden();
  expect(await activeId(page)).toBe('file-switcher');

  expectClean();
  await context.close();
});

test('focus is trapped in the key dialog and the rail sheet; the key panel closes on Escape', async ({
  browser,
}, testInfo) => {
  const main = await openTestPage(browser);
  const { page } = main;
  await loadTickets(page);
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  await downloadClean(page, testInfo, 'tickets-clean.csv');

  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await expectTrapped(page, 'key-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('key-dialog')).toBeHidden();
  expect(await activeId(page)).toBe('save-key-open');

  await page.evaluate(() => {
    location.hash = '#/restore';
  });
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.locator('#restore-input').fill('Hello [NAME_1]');
  await page.locator('#restore-key-link').focus();
  await page.locator('#restore-key-link').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();
  await expect(page.getByTestId('key-pass')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('key-unlock-dialog')).toHaveCount(0);
  expect(await activeId(page)).toBe('restore-key-link');
  main.expectClean();
  await main.context.close();

  const narrow = await openTestPage(browser, { width: 1024, height: 800 });
  const np = narrow.page;
  await loadTickets(np);
  await np.getByTestId('rail-summary').click();
  await expect(np.getByTestId('rail')).toHaveClass(/is-open/);
  await expectTrapped(np, 'rail');
  await np.keyboard.press('Escape');
  await expect(np.getByTestId('rail')).not.toHaveClass(/is-open/);
  expect(await activeId(np)).toBe('rail-summary');
  narrow.expectClean();
  await narrow.context.close();
});

test('settings dialog screenshots in light and dark themes', async ({ browser }) => {
  const { context, page, expectClean } = await openTestPage(browser);
  await loadTickets(page);
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  fs.mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E26-settings.png' });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E26-settings-dark.png' });
  expectClean();
  await context.close();
});
