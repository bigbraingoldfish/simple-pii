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

test('required and optional counts follow decisions and the action bar gates Download', async ({
  browser,
}) => {
  const session = await openTestPage(browser);
  const { page } = session;

  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  // One required card and two optional names are pending.
  await expect(page.getByTestId('check-count-required')).toHaveText('1');
  await expect(page.getByTestId('check-count-required')).toBeVisible();
  await expect(page.getByTestId('check-count-optional')).toHaveText('2 worth a look');
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('download-clean')).toBeDisabled();
  await expect(page.getByTestId('copy-clean')).toBeDisabled();
  await expect(page.getByTestId('download-clean')).toHaveAttribute(
    'aria-describedby',
    'status-blocked'
  );

  // Decide the required item: required count disappears, optional stays.
  await page.evaluate(async () => {
    const d = window.__pii
      .detections()
      .find((x) => x.status === 'pending' && x.type === 'CARD_NUMBER');
    await window.__pii.decide(d.id, 'apply');
  });
  await expect(page.getByTestId('check-count-required')).toBeHidden();
  await expect(page.getByTestId('check-count-optional')).toHaveText('2 worth a look');
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expect(page.getByTestId('copy-clean')).toBeEnabled();
  await expect(page.getByTestId('download-clean')).not.toHaveAttribute(
    'aria-describedby',
    'status-blocked'
  );

  // Ignoring the optional names clears the optional count as well.
  await page.evaluate(async () => {
    for (const d of window.__pii.detections().filter((x) => x.status === 'pending')) {
      await window.__pii.decide(d.id, 'ignore');
    }
  });
  await expect(page.getByTestId('check-count-optional')).toBeHidden();

  // Download compares byte-for-byte with the engine output.
  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('support-tickets-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.toString('utf8')).toBe(output.text);
  expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);

  expectClean(session);
  await session.context.close();
});

test('the check bar reports zero when there is nothing to decide', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() => window.__pii.loadText('plain.txt', 'No personal data in this sentence.'));
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('check-count-required')).toBeHidden();
  await expect(page.getByTestId('check-count-optional')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText('Ready. 0 details changed.');
  await expect(page.getByTestId('download-clean')).toBeEnabled();

  const dl = await downloadTo(page, 'download-clean');
  expect(dl.name).toBe('plain-clean.txt');
  const output = await page.evaluate(() => window.__pii.output());
  expect(dl.buffer.toString('utf8')).toBe(output.text);

  expectClean(session);
  await session.context.close();
});
