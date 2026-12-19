import { test, expect } from '@playwright/test';
import {
  chooseTreatment,
  openRailEntry,
  clearTypeFilter,
  openColumnsSheet,
  setColumnMode,
  closeColumnsSheet,
} from './helpers/rail.js';
import { mkdirSync } from 'node:fs';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, url = TEST_URL) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 800 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('request', (req) => requests.push(req.url()));
  await page.goto(url);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

test('feedback: confirm before clearing, undo, match counts, prefill, and the leave warning', async ({
  browser,
}) => {
  const main = await openTestPage(browser);
  let { page } = main;

  // ---------- (a) Clear saved data: ask first, then say what happened ----------
  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('remember-toggle')).toBeChecked();

  await page.getByTestId('settings-close').click();
  await chooseTreatment(page, 'EMAIL', 'mask');
  expect(
    await page.evaluate(async () => JSON.parse(localStorage.getItem('simple-pii:choices:v1')).treatments.EMAIL)
  ).toBe('mask');

  await page.getByTestId('settings-open').click();
  await page.getByTestId('clear-saved').click();
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await expect(page.getByTestId('confirm-question')).toHaveText(
    'Forget your saved choices and terms on this computer?'
  );

  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toBeHidden();
  expect(
    await page.evaluate(async () => JSON.parse(localStorage.getItem('simple-pii:choices:v1')).treatments.EMAIL)
  ).toBe('mask');

  await page.getByTestId('clear-saved').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('rules-status')).toHaveText('Saved choices cleared.');
  expect(
    await page.evaluate(async () =>
      Object.keys(localStorage).filter((key) => key.startsWith('simple-pii:'))
    )
  ).toEqual([]);
  await expect(page.getByTestId('remember-toggle')).not.toBeChecked();
  expect(await page.evaluate(async () => window.__pii.treatments().EMAIL)).toBe('placeholder');
  await page.getByTestId('settings-close').click();

  // ---------- (b) Undo a removed file and restore its decisions ----------
  const summaryBefore = await page.evaluate(async () => {
    window.__pii.reset();
    await window.__pii.loadSample('tickets');
    const d = window.__pii.detections().find((x) => x.type === 'NAME');
    await window.__pii.ignoreEverywhere(d.id);
    return window.__pii.summary();
  });

  await expect(page.getByTestId('file-item')).toHaveCount(1);
  await ensureFileMenuOpen(page);
  await page.getByTestId('file-remove').first().click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
  await expect(page.getByTestId('file-item')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('Removed support-tickets.csv.');
  await page.getByTestId('toast-undo').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
  await expect(page.getByTestId('file-item')).toHaveCount(1);
  await expect(page.getByTestId('toast')).toBeHidden();
  expect(await page.evaluate(async () => window.__pii.summary())).toEqual(summaryBefore);

  // ---------- (c) Treatment change: toast with count, Undo restores ----------
  await chooseTreatment(page, 'NAME', 'mask');
  await expect(page.getByTestId('toast')).toHaveText(/\d+ .+ items will now use .+\./);
  mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E12-toast.png' });
  await page.getByTestId('toast-undo').click();
  await openRailEntry(page, 'NAME');
  await page.locator('[data-testid="rail-type-head"][data-type="NAME"]').click();
  await expect(
    page.locator('[data-testid="treatment-seg"][data-type="NAME"] [data-testid="treatment-opt"][data-value="placeholder"][aria-checked="true"]')
  ).toHaveCount(1);
  await clearTypeFilter(page);

  // ---------- (d) Skip a column: toast and Undo ----------
  await openColumnsSheet(page);
  const firstRow = page.locator('[data-testid="column-row"]').first();
  await firstRow.locator('[data-testid="column-mode"]').selectOption('SKIP');
  await expect(page.getByTestId('toast')).toContainText('will be left as is.');
  await page.getByTestId('toast-undo').click();
  await expect(
    page.locator('[data-testid="column-row"]').first().locator('[data-testid="column-mode"]')
  ).toHaveValue('auto');
  await expect(
    page.locator('[data-testid="column-row"]').first().locator('[data-testid="column-chip"]')
  ).toHaveText('Scanned as text');
  await closeColumnsSheet(page);

  // ---------- (e) Term match counts and the prefilled Mark as personal ----------
  await page.evaluate(async () => window.__pii.openTerms());
  await page.getByTestId('term-text').fill('Northwind');
  await page.getByTestId('term-add').click();
  const northwind = page.locator('[data-testid="term-item"][data-term="northwind"]');
  await expect(northwind).toContainText('Found 0 times in this file');
  await expect(northwind.getByTestId('term-count')).toHaveClass(/is-zero/);

  const selectedText = await page.evaluate(async () => {
    const cells = Array.from(document.querySelectorAll('td[data-row]'));
    for (const cell of cells) {
      const nodes = [];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if ((node.textContent || '').trim()) nodes.push(node);
      }
      if (nodes.length !== 1) continue;
      const text = nodes[0].textContent;
      const trimmed = text.trim();
      if (trimmed.length < 6) continue;
      const start = text.indexOf(trimmed);
      const range = document.createRange();
      range.setStart(nodes[0], start);
      range.setEnd(nodes[0], start + trimmed.length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      return trimmed;
    }
    return null;
  });
  expect(selectedText).toBeTruthy();

  await page.evaluate(async () => document.getElementById('mark-selection').click());
  await expect(page.getByTestId('term-dialog')).toBeVisible();
  await expect(page.getByTestId('term-text')).toHaveValue(selectedText);
  expect(
    await page.evaluate(async () => document.activeElement && document.activeElement.getAttribute('data-testid'))
  ).toBe('term-text');
  await expect(page.getByTestId('term-list')).not.toContainText(selectedText);

  await page.getByTestId('term-add').click();
  const added = page.locator(
    '[data-testid="term-item"][data-term="' + selectedText.toLowerCase() + '"]'
  );
  await expect(added.getByTestId('term-count')).toHaveText(/Found [1-9]\d* times in this file/);
  await page.getByTestId('term-close').click();

  // ---------- (f) A dialog hides a showing toast ----------
  await page.evaluate(async () => window.__pii.reset());
  await page.evaluate(async () => window.__pii.loadSample('customers'));
  await page.getByTestId('copy-clean').click();
  await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
  await expect(page.getByTestId('toast')).toBeVisible();
  await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await expect(page.getByTestId('toast')).toBeHidden();
  await page.getByTestId('key-dialog').getByTestId('key-cancel').click();

  await page.getByTestId('copy-clean').click();
  await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
  await page.getByTestId('nav-about').click();
  await expect(page.getByTestId('toast')).toBeHidden();
  await page.getByTestId('nav-clean').click();
  await expect(page.getByTestId('toast')).toBeHidden();

  // Confirmation screenshot in the dark theme, above the settings dialog.
  await page.evaluate(async () => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.getByTestId('settings-open').click();
  await page.getByTestId('clear-saved').click();
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.screenshot({ path: '.autodev/pipeline/visual-smoke/UI-E12-confirm.png' });
  await page.getByTestId('confirm-cancel').click();
  await page.getByTestId('settings-close').click();

  expectClean(main.consoleErrors, main.pageErrors, main.requests);
  await main.context.close();

  // ---------- (g) Leave warning only when armed ----------
  const armed = await openTestPage(browser, TEST_URL + '&unload=1');
  await armed.page.evaluate(async () => window.__pii.loadSample('tickets'));
  const armedDialogs = [];
  armed.page.on('dialog', async (dialog) => {
    armedDialogs.push(dialog.type());
    await dialog.accept();
  });
  await armed.page.reload();
  await armed.page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(armedDialogs).toContain('beforeunload');
  expectClean(armed.consoleErrors, armed.pageErrors, armed.requests);
  await armed.context.close();

  const plain = await openTestPage(browser);
  await plain.page.evaluate(async () => window.__pii.loadSample('tickets'));
  const plainDialogs = [];
  plain.page.on('dialog', async (dialog) => {
    plainDialogs.push(dialog.type());
    await dialog.accept();
  });
  await plain.page.reload();
  await plain.page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(plainDialogs).toEqual([]);
  expectClean(plain.consoleErrors, plain.pageErrors, plain.requests);
  await plain.context.close();
});
