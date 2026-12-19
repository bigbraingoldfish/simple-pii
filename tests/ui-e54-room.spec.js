import { test, expect } from '@playwright/test';
import { confirmKept, setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

function gutterFor(innerWidth) {
  if (innerWidth >= 1680) return 48;
  if (innerWidth >= 1280) return 32;
  if (innerWidth >= 760) return 24;
  return 16;
}

async function openPage(browser, { width, height = 900, dark = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: dark ? 'dark' : 'light',
    acceptDownloads: true,
  });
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

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
}

async function loadTickets(page) {
  await loadSample(page, 'tickets');
  await expect(page.getByTestId('screen-clean')).toBeVisible();
}

async function goHash(page, hash) {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
}

async function horizontalScroll(page) {
  return page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
}

function parseRgb(text) {
  const m = text.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error('not an rgb colour: ' + text);
  const parts = m[1].split(',').map((p) => parseFloat(p.trim()));
  return parts.slice(0, 3);
}

function luminance([r, g, b]) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

test.describe('UI-E54 room to work', () => {
  test('every screen starts at the same x as the logo and uses the breakpoint gutter', async ({
    browser,
  }) => {
    for (const width of [390, 760, 1280, 1680, 1920]) {
      const { context, page, problems } = await openPage(browser, { width, height: 900 });
      const gutter = gutterFor(width);

      // Home screen
      await expect(page.getByTestId('start-headline')).toBeVisible();
      const home = await page.evaluate(() => {
        const logo = document.querySelector('#app-name svg').getBoundingClientRect();
        const head = document.getElementById('start-headline').getBoundingClientRect();
        const footer = getComputedStyle(document.getElementById('app-footer'));
        return {
          gutterVar: getComputedStyle(document.documentElement).getPropertyValue('--gutter').trim(),
          logoLeft: logo.left,
          headLeft: head.left,
          footerPadLeft: parseFloat(footer.paddingLeft),
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        };
      });
      expect(home.gutterVar, `--gutter at ${width}`).toBe(gutter + 'px');
      expect(Math.abs(home.logoLeft - gutter), `logo left at ${width}`).toBeLessThanOrEqual(1);
      expect(Math.abs(home.headLeft - gutter), `headline left at ${width}`).toBeLessThanOrEqual(1);
      expect(Math.abs(home.footerPadLeft - gutter), `footer padding at ${width}`).toBeLessThanOrEqual(1);
      expect(home.sw, `home horizontal scroll at ${width}`).toBeLessThanOrEqual(home.cw);

      // Workspace screen
      await loadSample(page, 'customers');
      await expect(page.getByTestId('action-bar')).toBeVisible();
      const work = await page.evaluate(() => {
        const bar = document.getElementById('action-bar').getBoundingClientRect();
        const preview = document.getElementById('preview').getBoundingClientRect();
        const railEl = document.getElementById('rail');
        const rail = railEl ? railEl.getBoundingClientRect() : null;
        const railHidden =
          !railEl || getComputedStyle(railEl).visibility === 'hidden' || railEl.offsetParent === null;
        return {
          barLeft: bar.left,
          previewLeft: preview.left,
          railHidden,
          railRight: rail && !railHidden ? rail.right : null,
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        };
      });
      expect(Math.abs(work.barLeft - gutter), `action bar left at ${width}`).toBeLessThanOrEqual(1);
      if (work.railHidden) {
        expect(Math.abs(work.previewLeft - gutter), `preview left at ${width}`).toBeLessThanOrEqual(1);
      } else {
        expect(work.previewLeft).toBeGreaterThan(gutter);
        expect(Math.abs(work.previewLeft - (work.railRight + 12))).toBeLessThanOrEqual(2);
      }
      expect(work.sw, `workspace horizontal scroll at ${width}`).toBeLessThanOrEqual(work.cw);

      // Restore screen
      await goHash(page, '#/restore');
      await expect(page.getByTestId('restore-heading')).toBeVisible();
      const restore = await page.evaluate(() => ({
        left: document.getElementById('restore-heading').getBoundingClientRect().left,
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(Math.abs(restore.left - gutter), `restore heading left at ${width}`).toBeLessThanOrEqual(1);
      expect(restore.sw, `restore horizontal scroll at ${width}`).toBeLessThanOrEqual(restore.cw);

      // About screen
      await goHash(page, '#/about');
      await expect(page.locator('.about h1')).toBeVisible();
      const about = await page.evaluate(() => ({
        left: document.querySelector('.about h1').getBoundingClientRect().left,
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(Math.abs(about.left - gutter), `about h1 left at ${width}`).toBeLessThanOrEqual(1);
      expect(about.sw, `about horizontal scroll at ${width}`).toBeLessThanOrEqual(about.cw);

      problems();
      await context.close();
    }
  });

  test('customers at 1920 fill the workspace with only the gutter at the sides', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser, { width: 1920, height: 1080 });
    await loadSample(page, 'customers');
    await expect(page.getByTestId('review-step')).toBeVisible();

    const m = await page.evaluate(() => {
      const preview = document.getElementById('preview').getBoundingClientRect();
      const rail = document.getElementById('rail').getBoundingClientRect();
      const wrapEl = document.querySelector('.grid-wrap--table');
      return {
        previewRight: preview.right,
        previewWidth: preview.width,
        railWidth: rail.width,
        wrapWidth: wrapEl ? wrapEl.clientWidth : null,
        clientWidth: document.documentElement.clientWidth,
        sw: document.documentElement.scrollWidth,
      };
    });
    expect(Math.abs(m.previewRight - (m.clientWidth - 48))).toBeLessThanOrEqual(1);
    expect(m.previewWidth).toBeGreaterThanOrEqual(1400);
    expect(Math.abs(m.railWidth - 380)).toBeLessThanOrEqual(1);
    expect(m.wrapWidth).not.toBeNull();
    expect(Math.abs(m.wrapWidth - m.previewWidth)).toBeLessThanOrEqual(2);
    expect(m.sw).toBeLessThanOrEqual(m.clientWidth);
    problems();
    await context.close();
  });

  test('the rail follows clamp(300px, 20vw, 380px)', async ({ browser }) => {
    const expected = [
      [1280, 300],
      [1440, 300],
      [1920, 380],
    ];
    for (const [width, railWidth] of expected) {
      const { context, page, problems } = await openPage(browser, { width, height: 900 });
      await loadSample(page, 'customers');
      await expect(page.getByTestId('rail')).toBeVisible();
      const railRect = await page.evaluate(() => {
        const r = document.getElementById('rail').getBoundingClientRect();
        const p = document.getElementById('preview').getBoundingClientRect();
        return { width: r.width, right: r.right, previewLeft: p.left };
      });
      expect(Math.abs(railRect.width - railWidth), `rail width at ${width}`).toBeLessThanOrEqual(1);
      expect(railRect.right).toBeLessThanOrEqual(railRect.previewLeft + 1);
      problems();
      await context.close();
    }
  });

  test('a long file name truncates without pushing Copy or Download', async ({ browser }) => {
    const longName =
      'annual-customer-support-ticket-export-for-the-north-america-region-2026-final.csv';
    for (const width of [1280, 1920]) {
      const { context, page, problems } = await openPage(browser, { width, height: 900 });
      // Height baseline with the short-named sample.
      await loadTickets(page);
      const shortHeight = await page
        .getByTestId('action-bar')
        .evaluate((el) => el.getBoundingClientRect().height);

      await page.evaluate(
        ({ name, text }) => window.__pii.loadText(name, text),
        { name: longName, text: 'email,name\njane.doe@example.com,Jane Doe\n' }
      );
      await page.evaluate(() => window.__pii.whenIdle());
      await expect(page.getByTestId('file-switcher-name')).toHaveText(longName);

      const switcher = page.getByTestId('file-switcher');
      expect(await switcher.getAttribute('title')).toBe(longName);

      const m = await page.evaluate(() => {
        const sw = document.getElementById('file-switcher').getBoundingClientRect();
        const nameEl = document.getElementById('file-switcher-name');
        const copy = document.getElementById('copy-clean').getBoundingClientRect();
        const dl = document.getElementById('download-clean').getBoundingClientRect();
        const bar = document.getElementById('action-bar').getBoundingClientRect();
        return {
          switcherWidth: sw.width,
          nameScrollWidth: nameEl.scrollWidth,
          nameClientWidth: nameEl.clientWidth,
          copyTop: copy.top,
          dlTop: dl.top,
          dlRight: dl.right,
          barRight: bar.right,
          barHeight: bar.height,
          innerWidth: window.innerWidth,
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        };
      });
      const maxSwitcher = Math.min(420, Math.max(200, 0.28 * m.innerWidth));
      expect(m.switcherWidth, `switcher width at ${width}`).toBeLessThanOrEqual(maxSwitcher + 1);
      expect(m.nameScrollWidth).toBeGreaterThan(m.nameClientWidth);
      expect(Math.abs(m.copyTop - m.dlTop)).toBeLessThanOrEqual(2);
      expect(Math.abs(m.dlRight - (m.barRight - 12))).toBeLessThanOrEqual(2);
      // The bar's intrinsic height with the two-line switcher is the same whether the
      // name is long or short: the long name must not change it or wrap the controls.
      expect(Math.abs(m.barHeight - shortHeight)).toBeLessThanOrEqual(1);
      expect(m.barHeight).toBeLessThanOrEqual(shortHeight + 1);
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      problems();
      await context.close();
    }
  });

  test('toasts sit at the bottom right and clear of the rail', async ({ browser }) => {
    for (const width of [760, 1280, 1920]) {
      const { context, page, problems } = await openPage(browser, { width, height: 900 });
      await loadTickets(page);
      await page.getByTestId('decide-change').click();
      await page.evaluate(() => window.__pii.whenIdle());
      await page.getByTestId('copy-clean').click();
      await confirmKept(page);
      await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
      await expect(page.getByTestId('toast')).toBeVisible();

      const m = await page.evaluate(() => {
        const t = document.getElementById('toast').getBoundingClientRect();
        const railEl = document.getElementById('rail');
        const rail = railEl ? railEl.getBoundingClientRect() : null;
        const railHidden =
          !railEl || getComputedStyle(railEl).visibility === 'hidden' || railEl.offsetParent === null;
        return {
          right: t.right,
          left: t.left,
          width: t.width,
          bottom: t.bottom,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          clientWidth: document.documentElement.clientWidth,
          railRight: rail && !railHidden ? rail.right : null,
        };
      });
      const gutter = gutterFor(width);
      expect(
        Math.abs(m.right - (m.innerWidth - gutter)),
        `toast right edge at ${width}`
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(m.innerHeight - m.bottom - 16), `toast bottom gap at ${width}`).toBeLessThanOrEqual(1);
      expect(m.width).toBeLessThanOrEqual(360);
      if (width >= 1180) {
        expect(m.railRight).not.toBeNull();
        expect(m.left).toBeGreaterThanOrEqual(m.railRight);
      }
      problems();
      await context.close();
    }
  });

  test('the toast Undo has at least 4.5:1 contrast in both themes', async ({ browser }) => {
    for (const theme of ['light', 'dark']) {
      const { context, page, problems } = await openPage(browser, { width: 1280, height: 800 });
      await setTheme(page, theme);
      await loadTickets(page);
      await page.getByTestId('view-original').click();
      await page.locator('[data-testid="hl"][data-type="EMAIL"]').first().click();
      await page.getByTestId('det-ignore').click();
      await expect(page.getByTestId('toast-undo')).toBeVisible();

      const c = await page.evaluate(() => {
        const undo = document.querySelector('#toast .toast-undo');
        const toast = document.getElementById('toast');
        const us = getComputedStyle(undo);
        const ts = getComputedStyle(toast);
        return {
          undoColor: us.color,
          toastBg: ts.backgroundColor,
          borderTopWidth: us.borderTopWidth,
          borderTopStyle: us.borderTopStyle,
        };
      });
      const ratio = contrastRatio(parseRgb(c.undoColor), parseRgb(c.toastBg));
      expect(ratio, `contrast in ${theme}`).toBeGreaterThanOrEqual(4.5);
      expect(c.borderTopWidth).toBe('1px');
      expect(c.borderTopStyle).toBe('solid');
      problems();
      await context.close();
    }
  });

  test('the Downloaded toast is skipped when the Saved panel opens', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1280, height: 900 });
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('copy-clean').click();
    await confirmKept(page);
    await expect(page.getByTestId('toast')).toContainText('Cleaned text copied.');
    await expect(page.getByTestId('toast')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    await confirmKept(page);
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('support-tickets-clean.csv');

    await expect(page.getByTestId('done-panel')).toBeVisible();
    await expect(page.getByTestId('toast')).toBeHidden();
    const titleLeft = await page
      .getByTestId('done-title')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(Math.abs(titleLeft - 32)).toBeLessThanOrEqual(1);
    problems();
    await context.close();
  });

  test('the footer sits at the bottom of short pages and headings balance', async ({ browser }) => {
    {
      const { context, page, problems } = await openPage(browser, { width: 1440, height: 1200 });
      await expect(page.getByTestId('start-headline')).toBeVisible();
      const home = await page.evaluate(() => {
        const footer = document.getElementById('app-footer').getBoundingClientRect();
        return {
          footerBottom: footer.bottom,
          innerHeight: window.innerHeight,
          wrap: getComputedStyle(document.getElementById('start-headline')).textWrap,
        };
      });
      expect(Math.abs(home.footerBottom - home.innerHeight)).toBeLessThanOrEqual(1);
      expect(home.wrap).toBe('balance');
      problems();
      await context.close();
    }
    {
      const { context, page, problems } = await openPage(browser, { width: 1440, height: 1400 });
      await goHash(page, '#/restore');
      await expect(page.getByTestId('restore-heading')).toBeVisible();
      const restore = await page.evaluate(() => {
        const footer = document.getElementById('app-footer').getBoundingClientRect();
        return { footerBottom: footer.bottom, innerHeight: window.innerHeight };
      });
      expect(Math.abs(restore.footerBottom - restore.innerHeight)).toBeLessThanOrEqual(1);

      await goHash(page, '#/about');
      await expect(page.locator('.about h1')).toBeVisible();
      const about = await page.evaluate(() => ({
        h1: getComputedStyle(document.querySelector('.about h1')).textWrap,
        h2: getComputedStyle(document.querySelector('.about h2')).textWrap,
      }));
      expect(about.h1).toBe('balance');
      expect(about.h2).toBe('balance');
      problems();
      await context.close();
    }
  });
});
