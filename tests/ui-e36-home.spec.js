import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SMOKE_DIR = path.join(root, '.autodev/pipeline/visual-smoke');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

const HL_TEXTS = ['Maria Gonzalez', '(312) 555-0148', '4111 1111 1111 1111'];
const OUT_TEXTS = ['[NAME_1]', '[PHONE_1]', '**** 1111'];
const TRUST = 'Runs in this browser tab. Nothing is uploaded. You check every change before you download.';

async function openTestPage(browser, viewport) {
  const context = await browser.newContext({ viewport });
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

async function tokens(page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.background = 'var(--tok-bg)';
    probe.style.color = 'var(--tok)';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const out = { bg: cs.backgroundColor, color: cs.color };
    probe.remove();
    return out;
  });
}

async function demoSnapshot(page) {
  return page.evaluate(() => {
    const info = (el) => {
      const cs = getComputedStyle(el);
      const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0);
      const box = el.getBoundingClientRect();
      return {
        text: el.textContent,
        hasTestId: el.hasAttribute('data-testid'),
        background: cs.backgroundColor,
        color: cs.color,
        decoLine: cs.textDecorationLine,
        decoStyle: cs.textDecorationStyle,
        decoThickness: cs.textDecorationThickness,
        decoColor: cs.textDecorationColor,
        borderBottomStyle: cs.borderBottomStyle,
        borderRadius: cs.borderRadius,
        whiteSpace: cs.whiteSpace,
        rectCount: rects.length,
        width: box.width,
        height: box.height,
      };
    };
    const hls = Array.from(document.querySelectorAll('#demo-card .hl'));
    const outs = Array.from(document.querySelectorAll('#demo-card .out'));
    const hlsInfo = hls.map(info);
    const outsInfo = outs.map(info);
    const gaps = [];
    for (const el of [...hls, ...outs]) {
      let node = el.nextSibling;
      let gap = null;
      let punct = null;
      if (node && node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        let idx = 0;
        while (idx < text.length && /\s/.test(text[idx])) idx += 1;
        punct = text[idx] || null;
        if (punct === '.' || punct === ',') {
          const range = document.createRange();
          range.setStart(node, idx);
          range.setEnd(node, idx + 1);
          const rects = range.getClientRects();
          if (rects.length > 0) {
            const pr = rects[0];
            gap = Math.abs(pr.left - el.getBoundingClientRect().right);
          } else {
            const rr = range.getBoundingClientRect();
            gap = Math.abs(rr.left - el.getBoundingClientRect().right);
          }
        }
      }
      gaps.push({ text: el.textContent, punct, gap });
    }
    return { hlsInfo, outsInfo, gaps };
  });
}

async function assertDemoCard(page, tok) {
  const snap = await demoSnapshot(page);

  expect(snap.hlsInfo.map((x) => x.text)).toEqual(HL_TEXTS);
  expect(snap.outsInfo.map((x) => x.text)).toEqual(OUT_TEXTS);

  for (const item of [...snap.hlsInfo, ...snap.outsInfo]) {
    expect(item.hasTestId, `${item.text} data-testid`).toBe(false);
    expect(item.background, `${item.text} background`).toBe(tok.bg);
    expect(item.color, `${item.text} colour`).toBe(tok.color);
    expect(item.whiteSpace, `${item.text} white-space`).toBe('nowrap');
    expect(item.rectCount, `${item.text} client rect count`).toBe(1);
    expect(item.width, `${item.text} width`).toBeGreaterThan(0);
    expect(item.height, `${item.text} height`).toBeGreaterThan(0);
  }

  for (const item of snap.hlsInfo) {
    expect(item.decoLine, item.text + ' underline').toBe('none');
    expect(item.borderBottomStyle, item.text + ' bottom border').toBe('none');
  }

  for (const g of snap.gaps) {
    expect(['.', ','], `punctuation after ${g.text}`).toContain(g.punct);
    expect(g.gap, `gap before punctuation after ${g.text}`).not.toBeNull();
    expect(g.gap, `gap before punctuation after ${g.text}`).toBeLessThanOrEqual(3);
  }
}

async function assertNoSidewaysScroll(page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
  );
  expect(overflow).toBe(true);
}

test('demo card uses the applied styles with clean spacing at 1440 and 1180', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser, { width: 1440, height: 900 });
  await expect(page.getByTestId('demo-card')).toBeVisible();

  const tok = await tokens(page);
  await assertDemoCard(page, tok);
  await assertNoSidewaysScroll(page);

  fs.mkdirSync(SMOKE_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SMOKE_DIR, 'UI-E36-home-light.png'),
    fullPage: true,
  });

  await page.setViewportSize({ width: 1180, height: 800 });
  await expect(page.getByTestId('demo-card')).toBeVisible();
  await assertDemoCard(page, await tokens(page));
  await assertNoSidewaysScroll(page);

  problems();
  await context.close();
});

test('demo card keeps the applied colours in dark theme', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser, { width: 1440, height: 900 });
  const lightTok = await tokens(page);
  await setTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const tok = await tokens(page);
  expect(tok.bg).toBe('rgb(31, 43, 85)');
  expect(tok.bg).not.toBe(lightTok.bg);
  await assertDemoCard(page, tok);

  fs.mkdirSync(SMOKE_DIR, { recursive: true });
  await page.screenshot({
    path: path.join(SMOKE_DIR, 'UI-E36-home-dark.png'),
    fullPage: true,
  });

  problems();
  await context.close();
});

test('trust strip is one line and the remember sentence lives in Settings', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser, { width: 1280, height: 800 });

  const trustItems = page.getByTestId('trust-strip').locator('li');
  await expect(trustItems).toHaveCount(1);
  await expect(trustItems).toHaveText(TRUST);

  const trustText = await page.getByTestId('trust-strip').textContent();
  expect(trustText).not.toContain('remember');
  expect(trustText).not.toContain('Settings');

  const lineInfo = async () =>
    page.evaluate(() => {
      const li = document.querySelector('#trust-strip li');
      const range = document.createRange();
      range.selectNodeContents(li);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      return {
        count: rects.length,
        topDiff: Math.max(...rects.map((r) => r.top)) - Math.min(...rects.map((r) => r.top)),
        scrollOk: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      };
    });

  let line = await lineInfo();
  expect(line.count).toBeGreaterThanOrEqual(1);
  expect(line.topDiff).toBeLessThanOrEqual(2);
  expect(line.scrollOk).toBe(true);
  await assertNoSidewaysScroll(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(trustItems).toBeVisible();
  line = await lineInfo();
  expect(line.count).toBeGreaterThanOrEqual(1);
  expect(line.topDiff).toBeLessThanOrEqual(2);

  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await expect(page.getByTestId('settings-dialog')).toContainText(
    'Your settings are remembered on this computer. Your data never is.'
  );
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  problems();
  await context.close();
});
