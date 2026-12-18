import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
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
  return { context, page, problems };
}

async function decideRequired(page) {
  const needs = page.getByTestId('needs-you');
  if (await needs.isVisible().catch(() => false)) {
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
}

function centre(box) {
  return box.y + box.height / 2;
}

test('Put values back reads top to bottom without repeated warnings or a broken source line', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser);

  // (1) a fresh tab shows the key link inside the source bar with no source sentence
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-key-link')).toBeVisible();
  await expect(page.getByTestId('restore-source')).toBeHidden();

  // (2) clean the tickets sample and open Restore
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();

  // (3) exactly one warning, with the rules-file text
  const warning = page.getByTestId('restore-warning');
  await expect(warning).toHaveCount(1);
  await expect(warning).toHaveText(rules.notices.restoreWarning);
  const visibleMatches = await page.evaluate((expected) => {
    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden';
    };
    return Array.from(document.querySelectorAll('*'))
      .filter((el) => isVisible(el) && el.textContent.trim() === expected)
      .map((el) => el.getAttribute('data-testid'));
  }, rules.notices.restoreWarning);
  expect(visibleMatches).toEqual(['restore-warning']);

  // (4) one warning beside Copy, vertically centred together
  const wBox = await warning.boundingBox();
  const cBox = await page.getByTestId('restore-copy').boundingBox();
  expect(wBox).not.toBeNull();
  expect(cBox).not.toBeNull();
  expect(Math.abs(centre(wBox) - centre(cBox))).toBeLessThanOrEqual(4);

  // (5) at 1280 px the icon, source sentence and key link share one line
  for (const testId of ['restore-source-icon', 'restore-source', 'restore-key-link']) {
    const inBar = await page
      .getByTestId(testId)
      .evaluate((el) => Boolean(el.closest('#restore-source-bar')));
    expect(inBar).toBe(true);
  }
  const iconBox = await page.getByTestId('restore-source-icon').boundingBox();
  const sourceBox = await page.getByTestId('restore-source').boundingBox();
  const linkBox = await page.getByTestId('restore-key-link').boundingBox();
  expect(iconBox).not.toBeNull();
  expect(sourceBox).not.toBeNull();
  expect(linkBox).not.toBeNull();
  expect(Math.abs(centre(sourceBox) - centre(iconBox))).toBeLessThanOrEqual(4);
  expect(Math.abs(centre(linkBox) - centre(iconBox))).toBeLessThanOrEqual(4);

  fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
  await page.screenshot({
    path: '.autodev/pipeline/visual-smoke/UI-E35-restore-1280.png',
    fullPage: true,
  });

  // (6) type an answer with a mismatch, an unknown and a normalised placeholder
  await page.getByTestId('restore-input').fill('Hi [Name_1] and [NAME_40]');
  await expect(page.getByTestId('restore-results')).toBeVisible();

  // (7) one results list with three unboxed li items, mismatch first
  const items = page.locator('[data-testid="restore-results"] > li');
  await expect(items).toHaveCount(3);
  await expect(items.first()).toHaveAttribute('data-testid', 'restore-mismatch');
  const testIds = await items.evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
  expect(new Set(testIds)).toEqual(
    new Set(['restore-mismatch', 'restore-unknown', 'restore-normalized'])
  );
  const borders = await items.evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      return [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth];
    })
  );
  for (const widths of borders) {
    expect(widths).toEqual(['0px', '0px', '0px', '0px']);
  }

  // (8) at 390 px the key link sits below the source sentence
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const source390 = await page.getByTestId('restore-source').boundingBox();
  const link390 = await page.getByTestId('restore-key-link').boundingBox();
  expect(source390).not.toBeNull();
  expect(link390).not.toBeNull();
  expect(link390.y).toBeGreaterThanOrEqual(source390.y + source390.height);

  await page.screenshot({
    path: '.autodev/pipeline/visual-smoke/UI-E35-restore-390.png',
    fullPage: true,
  });

  problems();
  await context.close();
});
