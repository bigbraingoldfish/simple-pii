import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { encodeText } from '../src/engine/text.js';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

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
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, consoleErrors, pageErrors, requests, problems };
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

test('the action bar gates, downloads, and the Saved panel returns to the workspace', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);

  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });

  // Action bar is the first element child of the Review step and sticks.
  const firstChild = await page.evaluate(
    () => document.getElementById('review-step').firstElementChild.id
  );
  expect(firstChild).toBe('action-bar');
  const position = await page.evaluate(
    () => getComputedStyle(document.getElementById('action-bar')).position
  );
  expect(position).toBe('sticky');

  // The old stepper and Export step are gone.
  for (const id of [
    'stepper',
    'step-add',
    'step-review',
    'step-export',
    'check-badge',
    'stepper-hint',
    'go-export',
    'export-step',
  ]) {
    await expect(page.locator('#' + id)).toHaveCount(0);
  }
  expect(await page.locator('[data-testid^="export-"]').count()).toBe(0);

  // Blocked state.
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('download-clean')).toBeDisabled();
  expect(
    await page.getByTestId('download-clean').getAttribute('aria-describedby')
  ).toBe('status-blocked');
  await expect(page.getByTestId('copy-clean')).toBeDisabled();
  await expect(page.getByTestId('go-to-decision')).toHaveText('Go to it');

  // Go to it opens the existing Check these panel.
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await page.getByTestId('check-item').first().getByTestId('check-apply').click();
  if (await page.getByTestId('check-close').isVisible()) {
    await page.getByTestId('check-close').click();
  }

  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  const readyText = await page.getByTestId('status-ready').innerText();

  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expect(page.getByTestId('download-clean')).toHaveClass(/btn-primary/);
  await expect(page.getByTestId('copy-clean')).toBeEnabled();
  await expect(page.getByTestId('copy-clean')).toHaveText('Copy text');

  const statusesBefore = await page.evaluate(() =>
    window.__pii.detections().map((d) => [d.id, d.status])
  );

  // Download the cleaned file.
  const cleaned = await downloadTo(page, 'download-clean');
  expect(cleaned.name).toBe('support-tickets-clean.csv');
  const output = await page.evaluate(() => window.__pii.output());
  expect(cleaned.buffer.toString('utf8')).toBe(output.text);
  expect(cleaned.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);
  const report = await page.evaluate(() => window.__pii.report());
  expect(crypto.createHash('sha256').update(cleaned.buffer).digest('hex')).toBe(
    report.output.sha256
  );

  // Saved panel replaces the preview.
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await expect(page.getByTestId('done-title')).toHaveText('Saved support-tickets-clean.csv');
  await expect(page.getByTestId('done-back')).toHaveText('Back to support-tickets.csv');
  await expect(page.getByTestId('download-report-md')).toHaveText('Download report');
  await expect(page.getByTestId('download-report-json')).toHaveText('JSON');
  await expect(page.getByTestId('save-key-open')).toHaveText('Save a restore key');
  await expect(page.getByTestId('findings-panel')).toBeHidden();
  await expect(page.locator('#grid')).toBeHidden();

  // Download both reports.
  const reportJson = await downloadTo(page, 'download-report-json');
  expect(reportJson.name).toBe('support-tickets-report.json');
  expect(JSON.parse(reportJson.buffer.toString('utf8'))).toEqual(report);
  const reportMd = await downloadTo(page, 'download-report-md');
  expect(reportMd.name).toBe('support-tickets-report.md');
  const mdText = reportMd.buffer.toString('utf8');
  for (const heading of [
    '## Files',
    '## Summary',
    '## By type',
    '## Not checked',
    '## Before you share',
  ]) {
    expect(mdText).toContain(heading);
  }
  const jsonText = reportJson.buffer.toString('utf8');
  const values = await page.evaluate(() =>
    window.__pii.detections().map((d) => d.value).filter((v) => v && v.length > 3)
  );
  expect(values.length).toBeGreaterThan(0);
  for (const value of values) {
    expect(jsonText.includes(value)).toBe(false);
    expect(mdText.includes(value)).toBe(false);
  }

  // Save a restore key opens the key dialog.
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await page.getByTestId('key-cancel').click();

  // Back to the workspace restores the same decisions.
  await page.getByTestId('done-back').click();
  await expect(page.getByTestId('done-panel')).toBeHidden();
  if (!(await page.getByTestId('findings-summary').isVisible())) {
    await expect(page.getByTestId('rail')).toBeVisible();
  }
  await expect(page.getByTestId('findings-summary')).toBeVisible();
  await expect(page.getByTestId('status-ready')).toHaveText(readyText);
  const statusesAfter = await page.evaluate(() =>
    window.__pii.detections().map((d) => [d.id, d.status])
  );
  expect(statusesAfter).toEqual(statusesBefore);

  problems();
  await context.close();
});

test('two required items use the plural wording', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);

  await page.evaluate(() =>
    window.__pii.loadText('two-cards.txt', 'Card 4111 1111 1111 1112\nCard 4111 1111 1111 1113')
  );
  await expect(page.getByTestId('review-step')).toBeVisible();
  const pending = await page.evaluate(
    () =>
      window.__pii
        .detections()
        .filter((d) => d.status === 'pending' && d.type === 'CARD_NUMBER').length
  );
  expect(pending).toBe(2);
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '2 items need you before you download'
  );

  problems();
  await context.close();
});

test('every sample downloads from the action bar and back', async ({ browser }) => {
  const cases = [
    ['sample-tickets', 'support-tickets.csv', 'support-tickets-clean.csv', true],
    ['sample-customers', 'customer-list.csv', 'customer-list-clean.csv', true],
    ['sample-email', 'email-thread.txt', 'email-thread-clean.txt', false],
    ['sample-chats', 'chat-transcripts.jsonl', 'chat-transcripts-clean.jsonl', false],
  ];
  for (const [button, original, clean, table] of cases) {
    const { context, page, problems } = await openTestPage(browser);
    await page.getByTestId(button).click();
    await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });

    await page.evaluate(async () => {
      for (let guard = 0; guard < 200; guard += 1) {
        const gate = window.__pii.canExport();
        if (gate.ok) break;
        const pending = window.__pii
          .detections()
          .filter((d) => d.status === 'pending');
        if (pending.length === 0) break;
        await window.__pii.decide(pending[0].id, 'apply');
      }
    });
    await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
    await expect(page.getByTestId('status-ready')).toHaveText(
      /^Ready\. \d+ details changed\.$/
    );

    const dl = await downloadTo(page, 'download-clean');
    expect(dl.name).toBe(clean);
    const output = await page.evaluate(() => window.__pii.output());
    expect(dl.buffer.equals(Buffer.from(encodeText(output.text, false)))).toBe(true);

    await expect(page.getByTestId('done-title')).toHaveText('Saved ' + clean);
    await expect(page.getByTestId('done-back')).toBeVisible();
    await page.getByTestId('done-back').click();
    await expect(page.getByTestId('done-panel')).toBeHidden();
    if (table) {
      await expect(page.locator('#grid')).toBeVisible();
    } else {
      await expect(page.locator('[data-testid="doc"]')).toBeVisible();
    }
    expect(original).toBeTruthy();
    problems();
    await context.close();
  }
});

test('screenshots', async ({ browser }, testInfo) => {
  const { context, page, problems } = await openTestPage(browser);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await page.screenshot({ path: testInfo.outputPath('ui-e18-action-bar.png') });

  await page.getByTestId('go-to-decision').click();
  await page.getByTestId('check-item').first().getByTestId('check-apply').click();
  if (await page.getByTestId('check-close').isVisible()) {
    await page.getByTestId('check-close').click();
  }
  await expect(page.getByTestId('status-ready')).toBeVisible();

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: testInfo.outputPath('ui-e18-action-bar-dark.png') });
  await page.getByTestId('theme-toggle').click();

  await downloadTo(page, 'download-clean');
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ui-e18-done-panel.png') });

  problems();
  await context.close();
});
