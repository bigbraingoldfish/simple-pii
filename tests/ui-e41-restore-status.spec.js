// UI-E41 — Put values back always says what happened: a status line for no
// source, an empty box, text with no placeholders, and how many were put back.
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const NO_SOURCE =
  "Clean a file in this tab or use a saved restore key first. Then paste the AI's answer.";
const EMPTY_BOX =
  "Paste the AI's answer. Placeholders like [NAME_1] turn back into real values.";
const NO_PLACEHOLDERS =
  "No placeholders found in this text. Paste the AI's answer that still has [NAME_1]-style placeholders.";
const COPY_TOAST = 'Copied. This text holds real personal details.';

async function openPage(browser, viewport = { width: 1280, height: 800 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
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

async function setRoute(page, hash) {
  if (hash === '#/restore') {
    const link = page.getByTestId('nav-restore');
    if (await link.isVisible()) {
      await link.click();
    } else {
      await page.evaluate(() => {
        location.hash = '#/restore';
      });
    }
  } else {
    await page.evaluate((h) => {
      location.hash = h;
    }, hash);
  }
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash);
}

async function loadTickets(page) {
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
    await window.__pii.whenIdle();
  });
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function decideRestricted(page) {
  await page.evaluate(async () => {
    const RESTRICTED = [
      'SECRET',
      'GIFT_CARD',
      'CARD_NUMBER',
      'CARD_CVV',
      'PIN',
      'IBAN',
      'BANK_ACCOUNT',
      'SSN',
      'NINO',
    ];
    for (let guard = 0; guard < 200; guard += 1) {
      if (window.__pii.canExport().ok) break;
      const d = window.__pii
        .detections()
        .find((x) => x.status === 'pending' && RESTRICTED.includes(x.type));
      if (!d) break;
      await window.__pii.decide(d.id, 'apply');
    }
    await window.__pii.whenIdle();
  });
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
}

function colorProbe(page, token) {
  return page.evaluate((t) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + t + ')';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

test('Put values back always says what happened', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);

  // (a) Fresh tab, no source.
  await setRoute(page, '#/restore');
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  const stats = page.getByTestId('restore-stats');
  await expect(stats).toBeVisible();
  await expect(stats).toHaveText(NO_SOURCE);
  await expect(stats).not.toHaveAttribute('hidden', '');

  // (b) Cleans tickets, source ready, empty answer box.
  await loadTickets(page);
  await decideRestricted(page);
  await setRoute(page, '#/restore');
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-input')).toHaveValue('');
  await expect(stats).toBeVisible();
  await expect(stats).toHaveText(EMPTY_BOX);
  const attnColor = await colorProbe(page, '--attn');

  // (c) Text pasted with no placeholders.
  await page.getByTestId('restore-input').fill('Thanks, all sorted.');
  await expect(stats).toHaveText(NO_PLACEHOLDERS);
  await expect(stats).toHaveClass(/\bis-attn\b/);
  expect(await stats.evaluate((el) => getComputedStyle(el).color)).toBe(attnColor);
  expect(await stats.boundingBox()).not.toBeNull();

  // (d) Full restore.
  await page.getByTestId('restore-input').fill('Hi [NAME_1] and [NAME_2]');
  await expect(stats).toHaveText('2 of 2 placeholders put back.');
  await expect(stats.locator('.restore-stats-attn')).toHaveCount(0);
  await expect(stats).not.toHaveClass(/\bis-attn\b/);

  // (e) Partial restore.
  await page.getByTestId('restore-input').fill('Hi [NAME_1] and [NAME_40]');
  await expect(stats).toHaveText('1 of 2 placeholders put back. 1 not recognised.');
  const attnSpan = stats.locator('.restore-stats-attn');
  await expect(attnSpan).toHaveText('1 not recognised.');
  expect(await attnSpan.evaluate((el) => getComputedStyle(el).color)).toBe(attnColor);

  // (f) Geometry: stats sits below the panes and above restore-results.
  const panesBox = await page.locator('#restore-panes').boundingBox();
  const statsBox = await stats.boundingBox();
  const resultsBox = await page.getByTestId('restore-results').boundingBox();
  expect(panesBox).not.toBeNull();
  expect(statsBox).not.toBeNull();
  expect(resultsBox).not.toBeNull();
  expect(statsBox.y).toBeGreaterThanOrEqual(panesBox.y + panesBox.height - 1);
  expect(resultsBox.y).toBeGreaterThanOrEqual(statsBox.y + statsBox.height - 1);

  // (g) Copy toast names the risk.
  await page.getByTestId('restore-copy').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText(COPY_TOAST);

  problems();
  await context.close();
});

test('no placeholders message holds at 390 px in dark', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
  await setTheme(page, 'dark');
  await loadTickets(page);
  await decideRestricted(page);
  await setRoute(page, '#/restore');
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-input').fill('Thanks, all sorted.');
  const stats = page.getByTestId('restore-stats');
  await expect(stats).toHaveText(NO_PLACEHOLDERS);
  await expect(stats).toHaveClass(/\bis-attn\b/);
  const attnColor = await colorProbe(page, '--attn');
  expect(await stats.evaluate((el) => getComputedStyle(el).color)).toBe(attnColor);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({
    path: path.join(root, '.autodev/pipeline/visual-smoke/UI-E41-restore-status-390-dark.png'),
    fullPage: true,
  });
  problems();
  await context.close();
});
