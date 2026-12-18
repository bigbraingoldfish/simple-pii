import { test, expect } from '@playwright/test';
import { chooseTreatment } from './helpers/rail.js';
import { goHome, setTheme } from './helpers/ui.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SHOTS = path.join(root, '.autodev/pipeline/visual-smoke');

async function openTestPage(browser) {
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
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  return page.screenshot({ path: path.join(SHOTS, name), fullPage: true });
}

test('Restore explains itself and the empty file list is honest', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  // ---------- empty Add screen ----------
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect(page.getByTestId('file-switcher')).toBeHidden();

  // ---------- fresh Restore ----------
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-heading')).toHaveText('Put real values back');
  await expect(page.locator('.restore-explainer')).toBeVisible();
  expect((await page.locator('.restore-explainer').innerText()).trim().length).toBeGreaterThan(0);

  await expect(page.getByTestId('restore-output')).toHaveText(
    'Nothing to put back yet. Clean a file in this tab, or use a saved restore key.'
  );
  await expect(page.getByTestId('restore-pick')).toBeDisabled();
  await expect(page.getByTestId('restore-pick-reason')).toHaveText(
    'Clean a file in this tab, or use a saved restore key.'
  );
  await expect(page.getByTestId('restore-source')).toBeHidden();
  await expect(page.getByTestId('restore-key-link')).toBeVisible();
  await expect(page.getByTestId('restore-pick')).toBeVisible();
  expect(await page.locator('#screen-restore .btn-primary:visible').count()).toBe(1);

  await shot(page, 'ui-e13-restore-fresh.png');

  // ---------- after cleaning a sample, Restore a file is enabled ----------
  await page.evaluate(async () => window.__pii.loadSample('email'));
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('restore-pick')).toBeEnabled();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('two files: Review names the active file', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  await ensureFileMenuOpen(page);
  await page.getByTestId('add-another').click();
  await page.getByTestId('sample-chats').click();
  await expect(page.getByTestId('review-step')).toBeVisible();

  const active = page.getByTestId('file-switcher');
  await expect(active).toBeVisible();
  await expect(active).toContainText('chat-transcripts.jsonl');
  await expect(page.locator('[data-testid="file-item"][aria-current="true"]')).toHaveCount(1);

  await shot(page, 'ui-e13-review-file-switcher.png');

  await ensureFileMenuOpen(page);
    if (await page.getByTestId('file-item').filter({ hasText: 'support-tickets.csv' }).count()) {
      await page.getByTestId('file-item').filter({ hasText: 'support-tickets.csv' }).click();
    }
  await expect(page.locator('#file-switcher-name')).toHaveText('support-tickets.csv');

  // ---------- dark theme keeps the same wayfinding ----------
  await setTheme(page, 'dark');
  expect(await page.evaluate(async () => document.documentElement.dataset.theme)).toBe('dark');

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('restore-heading')).toHaveText('Put real values back');
  await expect(page.getByTestId('restore-source')).toContainText('placeholders from');
  await expect(page.locator('#restore-source-bar #restore-key-link')).toBeVisible();

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('a broken file explains itself where it was dropped; pickers are styled', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  // ---------- broken JSON under the drop zone ----------
  await page.getByTestId('file-input').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{ "a": }'),
  });

  const error = page.getByTestId('load-error');
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toContainText('on line');
  await expect(error).not.toContainText('column');
  await expect(page.getByTestId('open-as-text')).toHaveClass(/btn-secondary/);

  const dzBox = await page.getByTestId('dropzone').boundingBox();
  const errBox = await error.boundingBox();
  expect(dzBox).not.toBeNull();
  expect(errBox).not.toBeNull();
  expect(errBox.y - (dzBox.y + dzBox.height)).toBeLessThan(120);

  await shot(page, 'ui-e13-add-load-error.png');

  // ---------- no visible native file inputs on Restore ----------
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.locator('#screen-restore input[type=file]:visible')).toHaveCount(0);
  await expect(page.getByTestId('restore-key-link')).toHaveCount(1);
  await expect(page.getByTestId('restore-pick')).toBeVisible();

  // ---------- rules export starts off ----------
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.locator('[data-testid="settings-dialog"] input[type=file]:visible')).toHaveCount(
    0
  );
  await expect(page.getByTestId('rules-pick')).toBeVisible();
  await expect(page.getByTestId('rules-export')).toBeEnabled();
  await expect(page.getByTestId('rules-export')).toHaveText('Export team rules');
  await page.getByTestId('settings-close').click();

  // ---------- rules can be exported at any time ----------
  await goHome(page);
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await chooseTreatment(page, 'EMAIL', 'mask');

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('rules-export')).toBeEnabled();
  await expect(page.getByTestId('rules-export')).toHaveText('Export team rules');

  // ---------- an empty rules file says so ----------
  await page.getByTestId('rules-import').setInputFiles({
    name: 'empty-rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ format: 'simple-pii-team-rules', version: 1, treatments: {}, columns: {} })
    ),
  });
  await expect(page.getByTestId('rules-status')).toHaveText(
    'Nothing to load: this rules file is empty.'
  );

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
