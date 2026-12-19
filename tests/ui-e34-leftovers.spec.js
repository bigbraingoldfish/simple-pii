import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, { viewport = { width: 1280, height: 720 } } = {}) {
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
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function loadTickets(page) {
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('screen-clean')).toBeVisible();
}

function intersects(a, b) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

test('hidden skip link, coverage link, and the row switch', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  expect(
    await page.evaluate(
      () => document.querySelectorAll('#coverage-note, [data-testid="coverage-note"]').length
    )
  ).toBe(0);

  const link = page.getByTestId('coverage-link');
  await expect(link).toHaveText("What it doesn't check");
  await expect(link).toHaveAttribute('href', '#/about');
  expect(
    await page.evaluate(() => {
      const note = document.getElementById('preview-note');
      const left = document.getElementById('preview-note-left');
      const filters = document.getElementById('view-filters');
      return (
        note.firstElementChild === left &&
        note.lastElementChild === filters &&
        left.lastElementChild === document.getElementById('coverage-link') &&
        filters.contains(document.getElementById('filter-changed')) &&
        filters.contains(document.getElementById('column-filter'))
      );
    })
  ).toBe(true);

  const hiddenBox = await page.getByTestId('skip-to-table').boundingBox();
  expect(hiddenBox.width).toBeLessThan(2);
  expect(hiddenBox.height).toBeLessThan(2);

  await page.getByTestId('decide-keep').focus();
  await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => document.activeElement && document.activeElement.id)
  ).toBe('skip-to-table');
  const shownBox = await page.getByTestId('skip-to-table').boundingBox();
  expect(shownBox.width).toBeGreaterThan(2);
  expect(
    await page.evaluate(() => {
      const el = document.getElementById('skip-to-table');
      const preview = document.getElementById('preview');
      const a = el.getBoundingClientRect();
      const b = preview.getBoundingClientRect();
      return a.left >= b.left && a.top >= b.top && a.right <= b.right && a.bottom <= b.bottom;
    })
  ).toBe(true);

  await page.keyboard.press('Enter');
  expect(
    await page.evaluate(() => document.activeElement && document.activeElement.id)
  ).toBe('grid');

  await page.evaluate(() =>
    window.__pii.loadText(
      'mixed.csv',
      'n,note\n1,hello there\n2,write to maria@example.com\n3,nothing to see\n'
    )
  );
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#grid tbody tr')).toHaveCount(3);

  await page.getByTestId('rows-changed').click();
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#grid tbody tr')).toHaveCount(1);

  await page.getByTestId('rows-all').click();
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#grid tbody tr')).toHaveCount(3);

  await link.click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/about');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.getElementById('not-checked');
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.top < window.innerHeight && r.bottom > 0;
      })
    )
    .toBe(true);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('needs-you Undo only for card decisions', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);

  await expect(page.getByTestId('decide-undo')).toHaveCount(0);
  await page.getByTestId('decide-keep').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('decide-undo')).toBeVisible();

  await page.getByTestId('decide-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-context')).toBeVisible();
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 13');
  await expect(page.getByTestId('status-blocked')).toBeVisible();
  expect(await page.evaluate(() => window.__pii.canExport().mustDecide)).toBe(1);

  await page.getByTestId('decide-keep').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('decide-undo')).toBeVisible();

  await page.getByTestId('view-original').click();
  await page.locator('[data-testid="hl"][data-type="EMAIL"]').first().click();
  await page.getByTestId('det-ignore').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('decide-undo')).toHaveCount(0);
  await expect(page.getByTestId('toast-undo')).toBeVisible();
  await expect(page.getByTestId('toast')).toContainText('Marked as not sensitive.');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('toasts sit clear of controls', async ({ browser }) => {
  {
    const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('copy-clean').click();
    await confirmKept(page);
    await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
    mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
    await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E34-toast.png' });

    const toastBox = await page.getByTestId('toast').boundingBox();
    const barBox = await page.getByTestId('action-bar').boundingBox();
    expect(intersects(toastBox, barBox)).toBe(false);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(Math.abs(toastBox.x + toastBox.width - (clientWidth - 32))).toBeLessThanOrEqual(1);
    expect(toastBox.width).toBeLessThanOrEqual(360);

    await page.waitForTimeout(4500);
    await expect(page.getByTestId('toast')).toBeHidden();

    await page.getByTestId('nav-restore').click();
    await expect(page.getByTestId('screen-restore')).toBeVisible();
    const token = await page.evaluate(() => window.__pii.placeholders()[0][0]);
    await page.getByTestId('restore-input').fill(token);
    await page.evaluate(() =>
      document.getElementById('restore-copy').scrollIntoView({ block: 'center' })
    );
    await expect(page.getByTestId('restore-copy')).toBeEnabled();
    await page.getByTestId('restore-copy').click();
    await expect(page.getByTestId('toast')).toContainText('Copied. This text holds real personal details.');

    const restoreToast = await page.getByTestId('toast').boundingBox();
    const copyBox = await page.getByTestId('restore-copy').boundingBox();
    const pickBox = await page.getByTestId('restore-pick').boundingBox();
    expect(intersects(restoreToast, copyBox)).toBe(false);
    expect(intersects(restoreToast, pickBox)).toBe(false);

    expectClean(consoleErrors, pageErrors, requests);
    await context.close();
  }
  {
    const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser, {
      viewport: { width: 390, height: 844 },
    });
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('copy-clean').click();
    await confirmKept(page);
    await expect(page.getByTestId('toast')).toBeVisible();
    const toastBox = await page.getByTestId('toast').boundingBox();
    const mobileBox = await page.getByTestId('mobile-bar').boundingBox();
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(mobileBox.y + 1);
    expect(intersects(toastBox, mobileBox)).toBe(false);

    expectClean(consoleErrors, pageErrors, requests);
    await context.close();
  }
});

test('toast timing', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);
  await loadTickets(page);
  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await page.getByTestId('copy-clean').click();
  await confirmKept(page);
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.waitForTimeout(1600);
  await expect(page.getByTestId('toast')).toBeHidden();

  await page.getByTestId('view-original').click();
  await page.locator('[data-testid="hl"][data-type="EMAIL"]').first().click();
  await page.getByTestId('det-ignore').click();
  await expect(page.getByTestId('toast-undo')).toBeVisible();
  await page.waitForTimeout(5000);
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(page.getByTestId('toast')).toBeHidden();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
