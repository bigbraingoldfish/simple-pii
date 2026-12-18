import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const chatsFileText = readFileSync(
  resolve(here, '../fixtures/samples/chat-transcripts.jsonl'),
  'utf8'
);
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser) {
  const context = await browser.newContext();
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

async function loadJson(page, name, text) {
  await page.evaluate(
    ([n, t]) => window.__pii.loadText(n, t),
    [name, text]
  );
  await page.evaluate(() => window.__pii.whenIdle());
}

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
}

test('a JSON Cleaned view matches the download and a changed field name opens the popover', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  const jsonText = JSON.stringify({
    'jane@example.com': 'bob@example.com',
    note: 'call 312-555-0148',
  });
  await loadJson(page, 'record.json', jsonText);

  await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('review-step')).toBeVisible();

  const output = await page.evaluate(() => window.__pii.output().text);
  expect(await page.evaluate(() => window.__pii.output().ok)).toBe(true);
  expect(await page.getByTestId('doc').textContent()).toBe(output);

  const firstChip = page.locator('[data-testid="doc"] [data-testid="out"]').first();
  await firstChip.click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await expect(page.getByTestId('det-type')).toHaveText('Email address');
  await page.getByTestId('det-close').click();

  await page.getByTestId('view-split').click();
  await expect(page.getByTestId('doc-clean')).toHaveText(output);
  expect(await page.getByTestId('doc-clean').textContent()).toBe(output);
  expect(await page.getByTestId('doc-original').textContent()).toBe(jsonText);

  await page.getByTestId('view-clean').click();
  await page.locator('[data-testid="doc"] [data-testid="out"]').first().click();
  await page.getByTestId('det-ignore').click();
  await page.evaluate(() => window.__pii.whenIdle());
  const after = await page.evaluate(() => window.__pii.output().text);
  expect(after).toContain('"jane@example.com"');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('chat logs show one indented block per record that parses like the output', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await loadSample(page, 'chats');
  await expect(page.getByTestId('doc-block')).toHaveCount(5);

  const output = await page.evaluate(() => window.__pii.output().text);
  const outputLines = output
    .split('\n')
    .filter((line) => line.replace(/[\r \t]/g, '').length > 0);
  const blocks = page.getByTestId('doc-block');
  for (let i = 0; i < 5; i += 1) {
    const blockText = await blocks.nth(i).textContent();
    expect(blockText).toBe(JSON.stringify(JSON.parse(outputLines[i]), null, 2));
    expect(JSON.parse(blockText)).toEqual(JSON.parse(outputLines[i]));
  }

  await page.getByTestId('view-original').click();
  await expect(page.getByTestId('doc-block')).toHaveCount(5);
  await expect(page.locator('[data-testid="doc"] [data-testid="hl"]')).toHaveCount(37);
  const block0 = await page.getByTestId('doc-block').nth(0).textContent();
  expect(JSON.parse(block0)).toEqual(JSON.parse(chatsFileText.split('\n')[0]));
  const laura = page
    .locator('[data-testid="doc"] [data-testid="hl"]')
    .filter({ hasText: 'Laura Chen' });
  await expect(laura).toHaveCount(1);
  expect(await laura.textContent()).toBe('Laura Chen');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('chips stay on one line for short values and long highlights wrap inside the pane', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await loadSample(page, 'chats');
  const chipInfo = await page.evaluate(() => {
    const chips = Array.from(
      document.querySelectorAll('[data-testid="doc"] [data-testid="out"]')
    );
    return {
      shortCount: chips.filter((el) => el.textContent.length < 30).length,
      bad: chips
        .filter((el) => el.textContent.length < 30)
        .map((el) => ({
          rects: el.getClientRects().length,
          ws: getComputedStyle(el).whiteSpace,
        }))
        .filter((x) => x.rects !== 1 || x.ws !== 'nowrap'),
    };
  });
  expect(chipInfo.shortCount).toBeGreaterThan(0);
  expect(chipInfo.bad).toEqual([]);

  await loadJson(
    page,
    'address.txt',
    'Ship to 1234 North Longnamed Streetname Avenue, Springfield, IL 62704 today'
  );
  await page.getByTestId('view-original').click();
  const longMarks = page.locator('[data-testid="doc"] [data-testid="hl"]');
  const total = await longMarks.count();
  let found = 0;
  for (let i = 0; i < total; i += 1) {
    const len = await longMarks.nth(i).evaluate((el) => el.textContent.length);
    if (len > 30) found += 1;
  }
  expect(found).toBe(1);
  const longInfo = await page.evaluate(() => {
    const marks = Array.from(
      document.querySelectorAll('[data-testid="doc"] [data-testid="hl"]')
    ).filter((el) => el.textContent.length > 30);
    const el = marks[0];
    const doc = document.querySelector('[data-testid="doc"]');
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      ws: cs.whiteSpace,
      height: rect.height,
      lineHeight: parseFloat(cs.lineHeight),
      right: rect.right,
      docRight: doc.getBoundingClientRect().right,
    };
  });
  expect(longInfo.ws).toBe('normal');
  expect(longInfo.height).toBeGreaterThan(1.5 * longInfo.lineHeight);
  expect(longInfo.right).toBeLessThanOrEqual(longInfo.docRight + 1);

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});

test('the document is one Tab stop with arrows, Enter and Escape', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openTestPage(browser);

  await loadSample(page, 'chats');
  await page.evaluate(() => document.querySelector('[data-testid="coverage-link"]').focus());
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id)).toBe(
    'doc'
  );
  expect(await page.getByTestId('doc').getAttribute('tabindex')).toBe('0');
  expect(
    await page.evaluate(
      () => document.querySelectorAll('[data-testid="doc"] [tabindex="0"]').length
    )
  ).toBe(0);

  const activeTestId = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a ? a.getAttribute('data-testid') : null;
    });
  const activeId = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a ? a.id : null;
    });

  await page.keyboard.press('ArrowLeft');
  expect(['hl', 'out']).toContain(await activeTestId());
  const lastChipIndex = await page.evaluate(() => {
    const chips = Array.from(
      document.querySelectorAll('[data-testid="doc"] [data-testid="hl"], [data-testid="doc"] [data-testid="out"]')
    );
    return chips.indexOf(document.activeElement) === chips.length - 1;
  });
  expect(lastChipIndex).toBe(true);

  await page.keyboard.press('Escape');
  expect(await activeId()).toBe('doc');

  await page.keyboard.press('ArrowRight');
  const firstChipId = await page.evaluate(() =>
    document.activeElement.getAttribute('data-id')
  );
  const chipAt = () =>
    page.evaluate(() => {
      const chips = Array.from(
        document.querySelectorAll(
          '[data-testid="doc"] [data-testid="hl"], [data-testid="doc"] [data-testid="out"]'
        )
      );
      return chips.indexOf(document.activeElement);
    });
  expect(await chipAt()).toBe(0);

  await page.keyboard.press('ArrowRight');
  expect(await chipAt()).toBe(1);
  await page.keyboard.press('ArrowLeft');
  expect(await chipAt()).toBe(0);

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('det-popover')).toHaveCount(0);
  expect(
    await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-id'))
  ).toBe(firstChipId);

  await page.keyboard.press('Escape');
  expect(await activeId()).toBe('doc');

  await page.keyboard.press('Tab');
  const leftDoc = await page.evaluate(() => {
    const a = document.activeElement;
    const doc = document.getElementById('doc');
    return {
      inside: doc ? doc.contains(a) : false,
      tag: a ? a.getAttribute('data-testid') : null,
      id: a ? a.id : null,
    };
  });
  expect(leftDoc.inside).toBe(false);
  expect(['hl', 'out']).not.toContain(leftDoc.tag);
  expect(leftDoc.id).not.toBe('doc');

  expectClean(consoleErrors, pageErrors, requests);
  await context.close();
});
