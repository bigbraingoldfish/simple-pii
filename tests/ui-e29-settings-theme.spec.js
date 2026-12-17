// UI-E29 — header cog, appearance in Settings, one-grid settings dialog.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://localhost:4111/';
const TEST_URL = BASE + '?test=1&now=2026-03-02T09:00:00.000Z';

function smokePath(name) {
  const dir = path.resolve(process.cwd(), '.autodev/pipeline/visual-smoke');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

async function openPage(browser, { colorScheme = 'light', viewport = { width: 1280, height: 800 } } = {}) {
  const context = await browser.newContext({
    viewport,
    colorScheme,
    acceptDownloads: true,
  });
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

async function openSettings(page) {
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
}

test('header holds the privacy badge and the settings cog only', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);

  await expect(page.getByTestId('theme-toggle')).toHaveCount(0);
  await expect(page.locator('.icon-sun, .icon-moon')).toHaveCount(0);

  const lastTwo = await page.evaluate(() => {
    const header = document.querySelector('.app-header');
    const children = Array.from(header.children);
    return children.slice(-2).map((el) => el.id);
  });
  expect(lastTwo).toEqual(['privacy-badge', 'settings-open']);

  const svgInfo = await page.evaluate(() => {
    const svg = document.querySelector('#settings-open svg');
    if (!svg) return null;
    return {
      width: svg.getAttribute('width'),
      height: svg.getAttribute('height'),
      viewBox: svg.getAttribute('viewBox'),
      fill: svg.getAttribute('fill'),
      stroke: svg.getAttribute('stroke'),
      strokeWidth: svg.getAttribute('stroke-width'),
      paths: svg.querySelectorAll('path').length,
      circles: svg.querySelectorAll('circle').length,
      circleR: svg.querySelector('circle')?.getAttribute('r'),
    };
  });
  expect(svgInfo).toEqual({
    width: '20',
    height: '20',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.75',
    paths: 1,
    circles: 1,
    circleR: '3',
  });

  const teeth = await page.evaluate(() => {
    const path = document.querySelector('#settings-open svg path');
    const at = (angle) => {
      const rad = (angle * Math.PI) / 180;
      return path.isPointInFill(
        new DOMPoint(12 + 9 * Math.sin(rad), 12 - 9 * Math.cos(rad))
      );
    };
    const results = [];
    for (let k = 0; k < 8; k += 1) {
      results.push({ tooth: at(k * 45), gap: at(k * 45 + 22.5) });
    }
    return results;
  });
  for (const r of teeth) {
    expect(r.tooth).toBe(true);
    expect(r.gap).toBe(false);
  }

  problems();
  await context.close();
});

test('settings dialog is one grid and remembers the theme choice', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);

  await openSettings(page);

  const headings = await page.locator('[data-testid="settings-dialog"] h3').allTextContents();
  expect(headings.map((t) => t.trim())).toEqual([
    'Appearance',
    'Your settings',
    'Team rules',
    'Saved data',
  ]);

  await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('theme-light')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:theme'))).toBeNull();

  await expect(page.getByTestId('theme-light')).toHaveText('Light');
  await expect(page.getByTestId('theme-dark')).toHaveText('Dark');
  await expect(page.getByTestId('theme-system')).toHaveText('Match my computer');

  // label above its text field
  const labelBox = await page.locator('label[for="rules-name"]').boundingBox();
  const inputBox = await page.locator('#rules-name').boundingBox();
  expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(inputBox.y + 0.5);

  // checkbox rows: label vertically centred with the checkbox
  for (const [id, labelFor] of [
    ['remember-toggle', 'remember-toggle'],
    ['rules-include-terms', 'rules-include-terms'],
  ]) {
    const cb = await page.locator('#' + id).boundingBox();
    const lbl = await page.locator(`label[for="${labelFor}"]`).boundingBox();
    const cbCentre = cb.y + cb.height / 2;
    const lblCentre = lbl.y + lbl.height / 2;
    expect(Math.abs(cbCentre - lblCentre)).toBeLessThanOrEqual(4);
  }

  // rules buttons on one row
  const exportBox = await page.locator('#rules-export').boundingBox();
  const pickBox = await page.locator('#rules-pick').boundingBox();
  expect(Math.abs(exportBox.y - pickBox.y)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('rules-pick')).toHaveText('Import team rules');

  await page.screenshot({ path: smokePath('UI-E29-settings-light.png') });

  await page.getByTestId('theme-dark').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:theme'))).toBe('dark');
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: smokePath('UI-E29-settings-dark.png') });

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:theme'))).toBe('dark');

  await openSettings(page);
  await expect(page.getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('theme-system').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('light');

  await page.getByTestId('clear-saved').click();
  await page.getByTestId('confirm-ok').click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('simple-pii:theme')))
    .toBeNull();
  await expect(page.getByTestId('theme-system')).toHaveAttribute('aria-pressed', 'true');

  // saved data copy
  await expect(page.getByTestId('settings-section-yours')).toContainText(
    'Your settings are remembered on this computer. Your data never is.'
  );
  await expect(page.getByTestId('settings-section-saved')).toContainText(
    'Removes your remembered choices, your light or dark choice and the notice flag from this browser.'
  );

  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const id of ['nav-menu', 'app-name', 'privacy-badge', 'settings-open']) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  const noSideScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth
  );
  expect(noSideScroll).toBe(true);
  await page.screenshot({ path: smokePath('UI-E29-header-390.png') });

  problems();
  await context.close();
});
