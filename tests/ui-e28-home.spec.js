// UI-E28 — the logo goes home, Home lists the loaded files, the workspace moves
// to #/files, and Add a file sits in the action bar.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { goHome, loadSample } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

async function openTestPage(browser, viewport) {
  const context = await browser.newContext(
    viewport ? { viewport } : { viewport: { width: 1280, height: 800 } }
  );
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  };
  return { context, page, problems };
}

function smokePath(name) {
  const dir = path.resolve(process.cwd(), '.autodev/pipeline/visual-smoke');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

test('app-name is a link home on every route', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  for (const hash of ['#/', '#/restore', '#/about']) {
    if (hash !== '#/') {
      await page.evaluate((h) => {
        location.hash = h;
      }, hash);
      await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash);
    }
    const name = page.getByTestId('app-name');
    await expect(name).toBeVisible();
    const tag = await name.evaluate((el) => el.tagName);
    expect(tag).toBe('A');
    expect(await name.getAttribute('href')).toBe('#/');
    await expect(name).toContainText('Simple PII');
    const first = await page.evaluate(() => {
      const header = document.querySelector('.app-header');
      return header && header.firstElementChild && header.firstElementChild.id;
    });
    expect(first).toBe('app-name');
  }
  problems();
  await context.close();
});

test('loads land at the workspace and Home lists the files', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await goHome(page);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('action-bar')).toBeVisible();
  const activeId = await page.evaluate(() => window.__pii.active());

  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await expect(page.getByTestId('home-files')).toBeVisible();
  await expect(page.getByTestId('home-file')).toHaveCount(1);
  const card = page.getByTestId('home-file').first();
  await expect(card).toContainText('support-tickets.csv');
  await expect(card).toContainText('CSV \u00b7 24 rows \u00b7 11 columns');
  await expect(card).toContainText('1 item needs you');
  await expect(card.getByTestId('home-file-open')).toBeVisible();
  const removeBtn = card.getByTestId('home-file-remove');
  await expect(removeBtn).toBeVisible();
  expect(await removeBtn.getAttribute('aria-label')).toBe('Remove support-tickets.csv');

  await card.getByTestId('home-file-open').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  expect(await page.evaluate(() => window.__pii.active())).toBe(activeId);

  // Back home; the logo stays home; the email sample opens the workspace and
  // Add a file returns to Home.
  await goHome(page);
  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('add-step')).toBeVisible();
  await page.getByTestId('sample-email').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await page.getByTestId('add-file').click();
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('home-file')).toHaveCount(2);
  const names = await page
    .getByTestId('home-file')
    .locator('.home-file-name')
    .allTextContents();
  expect(names).toEqual(['support-tickets.csv', 'email-thread.txt']);
  problems();
  await context.close();
});

test('Back and Forward keep the workspace', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await goHome(page);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await page.getByTestId('view-clean').click();

  await page.goBack();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await expect(page.getByTestId('add-step')).toBeVisible();

  await page.goForward();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'true');

  await page.goBack();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  expect(await page.evaluate(() => location.hash)).not.toBe('');
  problems();
  await context.close();
});

test('API loads and reset follow the routes', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await goHome(page);
  await page.evaluate(() => window.__pii.loadSample('customers'));
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await page.evaluate(() => window.__pii.reset());
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await expect(page.getByTestId('add-step')).toBeVisible();
  problems();
  await context.close();
});

test('removing the last file and undo', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'tickets');
  await page.getByTestId('file-switcher').click();
  await expect(page.getByTestId('file-remove')).toBeVisible();
  const historyLength = await page.evaluate(() => history.length);
  await page.getByTestId('file-remove').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Removed support-tickets.csv.');
  await expect(page.getByTestId('home-files')).toBeHidden();
  await page.getByTestId('toast-undo').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(toast).toBeHidden();
  problems();
  await context.close();
});

test('workspace redirects when empty', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  expect(await page.evaluate(() => location.hash)).toBe('#/');
  await page.evaluate(() => {
    window.__replaceCalls = 0;
    const orig = history.replaceState.bind(history);
    history.replaceState = function (...args) {
      window.__replaceCalls += 1;
      return orig(...args);
    };
    location.hash = '#/files';
  });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  expect(await page.evaluate(() => window.__replaceCalls)).toBeGreaterThan(0);
  await expect(page.getByTestId('add-step')).toBeVisible();
  problems();
  await context.close();
});

test('nav-clean', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await goHome(page);
  const nav = page.getByTestId('nav-clean');
  await expect(nav).toHaveText('Your files');
  expect(await nav.getAttribute('href')).toBe('#/');
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  expect(await nav.getAttribute('href')).toBe('#/files');
  expect(await nav.getAttribute('aria-current')).toBe('page');
  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('add-step')).toBeVisible();
  expect(await nav.getAttribute('href')).toBe('#/files');
  expect(await nav.getAttribute('aria-current')).toBeNull();
  problems();
  await context.close();
});

test('phone action bar', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser, {
    width: 390,
    height: 844,
  });
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('review-step')).toBeVisible();
  const addFile = page.getByTestId('add-file');
  await expect(addFile).toBeVisible();
  expect(await addFile.getAttribute('aria-label')).toBe('Add a file');
  const inside = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="add-file"]');
    const bar = document.querySelector('[data-testid="action-bar"]');
    return Boolean(el && bar && bar.contains(el));
  });
  expect(inside).toBe(true);
  const textDisplay = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="add-file"] .add-file-text');
    return el ? getComputedStyle(el).display : null;
  });
  expect(textDisplay).toBe('none');
  const dims = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  expect(dims.sw).toBeLessThanOrEqual(dims.iw);
  await page.screenshot({ path: smokePath('UI-E28-home-390.png') });
  problems();
  await context.close();
});

test('screenshots of Home and the workspace', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadSample(page, 'tickets');
  await page.screenshot({ path: smokePath('UI-E28-workspace.png') });
  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('home-files')).toBeVisible();
  await page.getByTestId('sample-email').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await page.getByTestId('app-name').click();
  await expect(page.getByTestId('home-file')).toHaveCount(2);
  await page.screenshot({ path: smokePath('UI-E28-home.png') });
  problems();
  await context.close();
});
