import { test, expect } from '@playwright/test';
import { encodeText } from '../src/engine/text.js';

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
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(testId).click(),
  ]);
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { name: dl.suggestedFilename(), buffer: Buffer.concat(chunks) };
}

test('go-to-decision focuses the card and deciding unblocks Download', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('go-to-decision')).toHaveText('Go to it');

  await page.getByTestId('go-to-decision').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('needs-you');
  await expect(page.getByTestId('needs-you-question')).toHaveText('Is this a card number?');
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 13, Description');

  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );

  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('support-tickets-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);

  expectClean(session);
  await session.context.close();
});

test('the card keeps its item and Escape returns focus to the document', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() =>
    window.__pii.loadText(
      'two-cards.txt',
      'Card 4111 1111 1111 1112\nCard 4111 1111 1111 1113'
    )
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '2 items need you before you download'
  );
  await expect(page.getByTestId('needs-you-progress')).toHaveText('1 of 2');
  await page.getByTestId('go-to-decision').click();
  await page.keyboard.press('Escape');
  await expect
    .poll(() => page.evaluate(() => document.activeElement && document.activeElement.id))
    .toBe('doc');
  await expect(page.getByTestId('needs-you')).toBeVisible();

  expectClean(session);
  await session.context.close();
});
