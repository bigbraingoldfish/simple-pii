import { test, expect } from '@playwright/test';
import { encodeText } from '../src/engine/text.js';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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

function expectClean({ consoleErrors, pageErrors, requests }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function downloadTo(page, testId) {
  const dlPromise = page.waitForEvent('download');
  await page.getByTestId(testId).click();
  await confirmKept(page);
  const dl = await dlPromise;
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { name: dl.suggestedFilename(), buffer: Buffer.concat(chunks) };
}

test('the needs-you card decides required and optional items and gates Download', async ({
  browser,
}) => {
  const session = await openTestPage(browser);
  const { page } = session;

  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  // One required card and two optional names are pending.
  await expect(page.getByTestId('needs-you')).toBeVisible();
  await expect(page.getByTestId('needs-you-question')).toHaveText('Is this a card number?');
  await expect(page.getByTestId('needs-you-progress')).toBeHidden();
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('download-clean')).toBeDisabled();
  await expect(page.getByTestId('copy-clean')).toBeDisabled();
  await expect(page.getByTestId('download-clean')).toHaveAttribute(
    'aria-describedby',
    'status-blocked'
  );
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
  ).toBeVisible();
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
  ).toContainText('Also: 2 more could be personal details, like Dallas. You can check them after this.');
  await expect(page.getByTestId('check-optional')).toHaveCount(0);
  await expect(
    page.locator('[data-testid="preview-note"] [data-testid="optional-note"]')
  ).toHaveCount(0);

  // Decide the required item: the card says done, the optional offer stays.
  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-done')).toBeVisible();
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expect(page.getByTestId('copy-clean')).toBeEnabled();
  await expect(
    page.getByTestId('download-clean')
  ).not.toHaveAttribute(
    'aria-describedby',
    'status-blocked'
  );
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
  ).toBeVisible();
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
  ).toContainText(
    "2 more could be personal details, like Dallas. They're left as they are unless you check them."
  );
  await expect(page.getByTestId('check-optional')).toBeVisible();
  await expect(page.getByTestId('check-optional')).toHaveText('Check 2 like this');

  // Walk the two optional names in the same card.
  await page.getByTestId('check-optional').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('decide-change');
  await page.keyboard.press('k');
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-context')).toContainText('Austin');
  // The card re-renders after each decision; wait for focus to land back on the
  // card's primary action so the next keypress can never fall through to <body>.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('decide-change');
  await page.keyboard.press('k');
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('optional-note')).toBeHidden();
  await expect(page.getByTestId('needs-you-done')).toBeVisible();

  // Download compares byte-for-byte with the engine output.
  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('support-tickets-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.toString('utf8')).toBe(output.text);
  expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);

  expectClean(session);
  await session.context.close();
});

test('a file with nothing to decide shows no card and downloads cleanly', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() =>
    window.__pii.loadText('plain.txt', 'No personal data in this sentence.')
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('needs-you')).toHaveCount(0);
  await expect(page.getByTestId('decide-change')).toHaveCount(0);
  await expect(page.getByTestId('status-ready')).toHaveText('Ready. 0 details changed.');
  await expect(page.getByTestId('download-clean')).toBeEnabled();

  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('plain-clean.txt');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.toString('utf8')).toBe(output.text);

  expectClean(session);
  await session.context.close();
});
