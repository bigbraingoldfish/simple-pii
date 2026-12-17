import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const rules = JSON.parse(readFileSync(resolve(here, '../fixtures/rules-v1.json'), 'utf8'));
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

function sampleBuffer(name) {
  return readFileSync(resolve(here, '../fixtures/samples/' + name));
}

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

async function upload(page, name, buffer) {
  await page.getByTestId('file-input').setInputFiles({
    name,
    mimeType: 'application/octet-stream',
    buffer,
  });
}

test('first-visit notice shows inline and remembers acknowledgement', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://localhost:4111/');

  const card = page.getByTestId('notice-card');
  await expect(card).toBeVisible();
  await expect(page.locator('#notice-card h2')).toHaveText(rules.notices.notice.title);
  const paragraphs = page.locator('#notice-card p');
  await expect(paragraphs).toHaveCount(3);
  expect(await paragraphs.allTextContents()).toEqual(rules.notices.notice.paragraphs);
  await expect(page.getByTestId('notice-ack')).toHaveText('I understand');
  expect(await page.locator('[role="dialog"]:visible').count()).toBe(0);

  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await page.evaluate(async () => window.__pii.reset());
  await expect(page.getByTestId('notice-card')).toBeVisible();

  await page.getByTestId('notice-ack').click();
  await expect(page.getByTestId('notice-card')).toHaveCount(0);
  expect(await page.evaluate(async () => localStorage.getItem('simple-pii:notice:v1'))).toBe('1');

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await expect(page.getByTestId('notice-card')).toHaveCount(0);
  await context.close();
});

test('Add step shows the drop zone, samples, and trust strip without network use', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  expect(await page.evaluate(async () => window.__pii.ready)).toBe(true);
  await expect(page.getByTestId('dropzone')).toBeVisible();
  await expect(page.getByTestId('choose-file')).toBeVisible();
  await expect(page.getByTestId('paste-open')).toBeVisible();

  const expected = [
    ['sample-tickets', 'Support tickets', 'CSV'],
    ['sample-customers', 'Customer list', 'CSV'],
    ['sample-email', 'Email thread', 'Text'],
    ['sample-chats', 'Chat log', 'JSON Lines'],
  ];
  for (const [id, title, kind] of expected) {
    const card = page.getByTestId(id);
    await expect(card).toContainText(title);
    await expect(card).toContainText(kind);
    await expect(card.locator('.sample-desc')).toHaveCount(0);
  }

  const trust = page.getByTestId('trust-strip').locator('li');
  await expect(trust).toHaveCount(3);
  expect(await trust.allTextContents()).toEqual([
    'Runs in this browser tab. Nothing is uploaded.',
    "Your settings (never your data) are remembered on this computer. You can turn that off in Settings.",
    'You review every change before you export.',
  ]);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith('http://localhost:4111/?test=1'))).toEqual([]);
  await context.close();
});

test('the Support tickets sample loads and opens Review', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await page.getByTestId('sample-tickets').click();

  const first = page.getByTestId('file-item').first();
  await expect(first).toContainText('support-tickets.csv', { timeout: 15000 });
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('add-step')).toBeHidden();
  await expect(page.getByTestId('stepper')).toHaveCount(0);
  await expect(page.getByTestId('file-switcher')).toContainText('support-tickets.csv');
  await expect(page.getByTestId('file-switcher')).toContainText('24 rows \u00b7 11 columns');

  expect(await page.evaluate(async () => window.__pii.datasets())).toEqual([
    { id: 'f1', name: 'support-tickets.csv', kind: 'csv', rows: 24, columns: 11 },
  ]);
  const summary = await page.evaluate(async () => window.__pii.summary());
  expect(summary.detected).toBe(119);
  expect(summary.byType.EMAIL).toBe(26);
  await context.close();
});

test('a second file is added and stays selectable', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('file-item')).toHaveCount(1);

  await upload(page, 'customer-list.csv', sampleBuffer('customer-list.csv'));
  await expect(page.getByTestId('file-item')).toHaveCount(2);
  await ensureFileMenuOpen(page);
  await expect(page.getByTestId('file-item').nth(1)).toContainText('customer-list.csv');
  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(102);
  expect(await page.evaluate(async () => window.__pii.active())).toBe('f2');

  await ensureFileMenuOpen(page);
  await page.getByTestId('file-item').first().click();
  expect(await page.evaluate(async () => window.__pii.summary().detected)).toBe(119);
  await context.close();
});

test('pasting text loads a text file with the expected findings', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await page.getByTestId('paste-open').click();
  await expect(page.getByTestId('paste-dialog')).toBeVisible();
  await expect(page.getByTestId('paste-submit')).toBeDisabled();

  await page.getByTestId('paste-text').fill('Hi Jane, call me at 312-555-0148.');
  await expect(page.getByTestId('paste-submit')).toBeEnabled();
  await page.getByTestId('paste-submit').click();

  await expect(page.getByTestId('file-item').first()).toContainText('pasted-text.txt', {
    timeout: 15000,
  });
  const found = await page.evaluate(async () =>
    window.__pii.detections().map((d) => ({ type: d.type, value: d.value }))
  );
  expect(found).toContainEqual({ type: 'NAME', value: 'Jane' });
  expect(found).toContainEqual({ type: 'PHONE', value: '312-555-0148' });
  await context.close();
});

test('files that cannot be read show the exact message and add no file', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  const bytes = Buffer.from('abc');

  const cases = [
    ['budget.xlsx', bytes, "Simple PII can't read spreadsheet files yet. In Excel or Google Sheets, save the sheet as CSV (UTF-8), then add the CSV here."],
    ['scan.pdf', bytes, "Simple PII can't read PDFs or documents yet. Copy the text and use Paste text instead."],
    ['photo.png', bytes, "Simple PII only reads text. Images aren't checked for personal information."],
    ['clip.mp4', bytes, "Simple PII only reads text. Audio and video files aren't checked."],
    ['files.zip', bytes, "Simple PII can't open compressed files. Unzip it and add the files inside."],
    ['empty.csv', Buffer.alloc(0), 'This file is empty.'],
    ['big.csv', Buffer.alloc(26214401, 0x61), 'This file is 25.0 MB. Simple PII handles files up to 25 MB. Split it into smaller files and add them one at a time.'],
  ];

  for (const [name, buffer, message] of cases) {
    await upload(page, name, buffer);
    await expect(page.getByTestId('load-error')).toHaveText(message);
    await expect(page.getByTestId('load-error')).toBeVisible();
    await expect(page.getByTestId('file-item')).toHaveCount(0);
  }
  await context.close();
});

test('an unclosed quote is reported with its line and opens as plain text', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await upload(page, 'broken.csv', Buffer.from('a,b\n"open,1\n'));

  await expect(page.getByTestId('load-error')).toHaveText(
    'This CSV has a quote mark that never closes (it starts on line 2). Fix the file, or open it as plain text instead.'
  );
  await expect(page.getByTestId('open-as-text')).toBeVisible();
  await expect(page.getByTestId('file-item')).toHaveCount(0);

  await page.getByTestId('open-as-text').click();
  await expect(page.getByTestId('file-item')).toHaveCount(1);
  await expect(page.getByTestId('file-item').first()).toContainText('broken.csv');
  const datasets = await page.evaluate(async () => window.__pii.datasets());
  expect(datasets[0].kind).toBe('text');
  await context.close();
});

test('bad JSON is reported in plain words', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await upload(page, 'broken.json', Buffer.from('{"a": }'));
  await expect(page.getByTestId('load-error')).toContainText(
    "This file has a mistake on line 1, so we can't read it as JSON. Open it as plain text instead?"
  );
  await expect(page.getByTestId('open-as-text')).toBeVisible();
  await expect(page.getByTestId('file-item')).toHaveCount(0);
  await context.close();
});

test('a Windows-1252 file loads with the UTF-8 warning', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await upload(
    page,
    'latin.csv',
    Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x0a, 0x63, 0x61, 0x66, 0xe9, 0x0a])
  );
  await expect(page.getByTestId('file-item')).toHaveCount(1);
  await expect(page.getByTestId('file-warnings')).toContainText(
    "This file isn't UTF-8, so a few characters may look wrong. The cleaned file is saved as UTF-8."
  );
  await context.close();
});

test('removing a file and resetting the tab both work', async ({ browser }) => {
  const { context, page } = await openTestPage(browser);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('file-item')).toHaveCount(1);

  await ensureFileMenuOpen(page);
  await page.getByTestId('file-remove').click();
  await expect(page.getByTestId('file-item')).toHaveCount(0);

  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('file-item')).toHaveCount(1);

  await page.evaluate(async () => window.__pii.reset());
  await expect(page.getByTestId('file-item')).toHaveCount(0);
  await expect(page.getByTestId('add-step')).toBeVisible();

  const loaded = await page.evaluate(async () => window.__pii.loadText('x.csv', 'a,b\n1,2\n'));
  expect(loaded).toEqual({ id: 'f1', kind: 'csv', rows: 1, columns: 2 });
  await context.close();
});

test('the Add step does not scroll sideways or react to stray keys', async ({ browser }) => {
  const { context, page } = await openTestPage(browser, { viewport: { width: 900, height: 800 } });

  const scroll = await page.evaluate(async () => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);

  const before = await page.evaluate(async () => ({
    active: window.__pii.active(),
    files: document.querySelectorAll('[data-testid="file-item"]').length,
    reviewHidden: document.getElementById('review-step').hidden,
  }));

  await page.keyboard.press('x');
  await page.keyboard.press('F2');
  await page.keyboard.press('Escape');

  const after = await page.evaluate(async () => ({
    active: window.__pii.active(),
    files: document.querySelectorAll('[data-testid="file-item"]').length,
    reviewHidden: document.getElementById('review-step').hidden,
  }));
  expect(after).toEqual(before);
  await expect(page.getByTestId('add-step')).toBeVisible();
  await context.close();
});
