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

test('go-to-decision opens Check these and Back returns to your data', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('go-to-decision')).toHaveText('Go to it');
  await expect(page.getByTestId('check-panel')).toBeHidden();

  // Go to it opens the Check these panel with the required item.
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await expect(page.getByTestId('check-count-required')).toHaveText('1');
  await expect(page.getByTestId('check-count-optional')).toHaveText('2 worth a look');
  await page.getByTestId('check-close').click();
  await expect(page.getByTestId('check-panel')).toBeHidden();

  // Decide the required item and reopen through the check bar.
  await page.evaluate(async () => {
    const d = window.__pii
      .detections()
      .find((x) => x.status === 'pending' && x.type === 'CARD_NUMBER');
    await window.__pii.decide(d.id, 'apply');
  });
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );

  await page.getByTestId('check-open').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await expect(page.getByTestId('check-done-export')).toHaveCount(0);
  await expect(page.getByTestId('check-done-back')).toHaveText('Back to your data');
  await page.getByTestId('check-done-back').click();
  await expect(page.getByTestId('check-panel')).toBeHidden();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('download-clean')).toBeEnabled();

  // The cleaned download still matches the engine output.
  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('support-tickets-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);

  expectClean(session);
  await session.context.close();
});

test('the check panel lists required items first and can be closed with Escape', async ({
  browser,
}) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() =>
    window.__pii.loadText('two-cards.txt', 'Card 4111 1111 1111 1112\nCard 4111 1111 1111 1113')
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '2 items need you before you download'
  );
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await expect(page.getByTestId('check-count-required')).toHaveText('2');
  await expect(page.getByTestId('check-item')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('check-panel')).toBeHidden();

  expectClean(session);
  await session.context.close();
});
