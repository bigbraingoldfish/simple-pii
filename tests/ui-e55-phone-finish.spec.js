// UI-E55 — phones and finishing touches: wrapping action bar, readable file
// switcher, file menu inside the viewport, Saved panel truncation, stacked
// kept-confirm, focus rings inside segmented controls, and spacing.
import { test, expect } from '@playwright/test';
import { confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, { width = 1280, height = 800 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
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
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
  }, key);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function loadText(page, name, text) {
  await page.evaluate(
    async ({ n, t }) => {
      await window.__pii.loadText(n, t);
    },
    { n: name, t: text }
  );
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function noSidewaysScroll(page) {
  const dims = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  expect(dims.sw, `scrollWidth ${dims.sw} vs innerWidth ${dims.iw}`).toBe(dims.iw);
}

async function decideRequired(page) {
  for (let guard = 0; guard < 50; guard += 1) {
    const remaining = await page.evaluate(() => window.__pii.canExport().mustDecide || 0);
    if (remaining === 0) break;
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);
}

test.describe('UI-E55 phones and finishing touches', () => {
  test('phone action bar keeps the file name readable for csv, text and jsonl', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
    try {
      for (const [key, name] of [
        ['tickets', 'support-tickets.csv'],
        ['email', 'email-thread.txt'],
        ['chats', 'chat-transcripts.jsonl'],
      ]) {
        await loadSample(page, key);
        const info = await page.evaluate(() => {
          const rect = (id) => {
            const el = document.getElementById(id);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
          };
          const sw = document.getElementById('file-switcher');
          const nameEl = document.getElementById('file-switcher-name');
          const metaEl = document.getElementById('file-switcher-meta');
          return {
            switcher: rect('file-switcher'),
            addFile: rect('add-file'),
            viewSwitch: rect('view-switch'),
            nameTitle: nameEl ? nameEl.getAttribute('title') : null,
            nameText: nameEl ? nameEl.textContent : null,
            metaTitle: metaEl ? metaEl.getAttribute('title') : null,
            metaText: metaEl ? metaEl.textContent : null,
            iw: window.innerWidth,
            sw: document.documentElement.scrollWidth,
          };
        });
        expect(info.switcher, `${key} switcher`).not.toBeNull();
        expect(info.switcher.width, `${key} switcher width`).toBeGreaterThanOrEqual(119.5);
        expect(info.switcher.right, `${key} switcher vs add-file`).toBeLessThanOrEqual(
          info.addFile.left + 0.5
        );
        expect(info.nameText).toBe(name);
        expect(info.nameTitle, `${key} name title`).toBe(name);
        expect(info.metaTitle, `${key} meta title`).toBe(info.metaText);
        expect(info.metaTitle.length).toBeGreaterThan(0);
        expect(info.addFile.right).toBeLessThanOrEqual(info.iw + 0.5);
        expect(info.viewSwitch.top, `${key} view switch row`).toBeGreaterThanOrEqual(
          info.switcher.bottom - 0.5
        );
        expect(info.sw).toBe(info.iw);
      }
      problems();
    } finally {
      await context.close();
    }
  });

  test('phone action bar handles a long file name without sideways scroll', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
    const longName =
      'annual-customer-support-ticket-export-for-the-north-america-region-2026-final.csv';
    try {
      await loadText(page, longName, 'email,name\njane.doe@example.com,Jane Doe\n');
      const info = await page.evaluate(() => {
        const sw = document.getElementById('file-switcher').getBoundingClientRect();
        const add = document.getElementById('add-file').getBoundingClientRect();
        const nameEl = document.getElementById('file-switcher-name');
        return {
          switcherWidth: sw.width,
          switcherRight: sw.right,
          addLeft: add.left,
          nameScroll: nameEl.scrollWidth,
          nameClient: nameEl.clientWidth,
          nameTitle: nameEl.getAttribute('title'),
          iw: window.innerWidth,
          sw: document.documentElement.scrollWidth,
        };
      });
      expect(info.switcherWidth).toBeGreaterThanOrEqual(119.5);
      expect(info.switcherRight).toBeLessThanOrEqual(info.addLeft + 0.5);
      expect(info.nameScroll).toBeGreaterThan(info.nameClient);
      expect(info.nameTitle).toBe(longName);
      expect(info.sw).toBe(info.iw);
      problems();
    } finally {
      await context.close();
    }
  });

  test('file menu stays inside the viewport on phones', async ({ browser }) => {
    for (const width of [320, 390]) {
      const { context, page, problems } = await openPage(browser, { width, height: 844 });
      try {
        await loadSample(page, 'tickets');
        await page.getByTestId('file-switcher').click();
        const menu = page.getByTestId('file-menu');
        await expect(menu).toBeVisible();
        const box = await menu.boundingBox();
        expect(box, `menu box at ${width}`).not.toBeNull();
        expect(box.x, `menu left at ${width}`).toBeGreaterThanOrEqual(-0.5);
        expect(box.x + box.width, `menu right at ${width}`).toBeLessThanOrEqual(width + 0.5);
        expect(box.y, `menu top at ${width}`).toBeGreaterThanOrEqual(0);
        problems();
      } finally {
        await context.close();
      }
    }
  });

  test('Saved panel wraps a long name and done-back reads Back to file', async ({
    browser,
  }) => {
    const longName =
      'annual-customer-support-ticket-export-for-the-north-america-region-2026-final.csv';
    const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
    try {
      await loadText(page, longName, 'email,name\njane.doe@example.com,Jane Doe\n');
      const dl = page.waitForEvent('download');
      await page.locator('#mobile-bar [data-testid="download-clean"]').click();
      await confirmKept(page);
      await dl;
      await expect(page.getByTestId('done-panel')).toBeVisible();
      await expect(page.getByTestId('done-back')).toHaveText('Back to file');
      await expect(page.getByTestId('done-title')).toHaveAttribute(
        'title',
        'Saved annual-customer-support-ticket-export-for-the-north-america-region-2026-final-clean.csv'
      );
      await expect(page.getByTestId('done-title')).toHaveText(
        'Saved annual-customer-support-ticket-export-for-the-north-america-region-2026-final-clean.csv'
      );
      const info = await page.evaluate(() => {
        const title = document.getElementById('done-title');
        const cs = getComputedStyle(title);
        return {
          overflow: cs.textOverflow,
          whiteSpace: cs.whiteSpace,
          scrollWidth: title.scrollWidth,
          clientWidth: title.clientWidth,
          sw: document.documentElement.scrollWidth,
          iw: window.innerWidth,
        };
      });
      expect(info.overflow).toBe('clip');
      expect(info.whiteSpace).toBe('normal');
      expect(info.scrollWidth).toBeLessThanOrEqual(info.clientWidth + 1);
      expect(info.sw).toBe(info.iw);
      problems();
    } finally {
      await context.close();
    }

    const wide = await openPage(browser, { width: 1280, height: 800 });
    try {
      await loadSample(wide.page, 'tickets');
      await decideRequired(wide.page);
      const dl = wide.page.waitForEvent('download');
      await wide.page.getByTestId('download-clean').click();
      await confirmKept(wide.page);
      await dl;
      await expect(wide.page.getByTestId('done-back')).toHaveText('Back to file');
      wide.problems();
    } finally {
      await wide.context.close();
    }
  });

  test('kept-confirm stacks items and buttons on a phone', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
    try {
      await loadSample(page, 'customers');
      await page.evaluate(async () => {
        await window.__pii.setTreatment('ADDRESS', 'keep');
        await window.__pii.whenIdle();
      });
      await page.locator('#mobile-bar [data-testid="download-clean"]').click();
      const dialog = page.getByTestId('kept-confirm');
      await expect(dialog).toBeVisible();
      const layout = await page.evaluate(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, width: r.width, left: r.left };
        };
        const dlg = document.querySelector('#kept-confirm .dialog');
        const cs = getComputedStyle(dlg);
        const contentWidth =
          dlg.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const item = document.querySelector('[data-testid="kept-confirm-item"]');
        const type = item.querySelector('.kept-confirm-type');
        const values = item.querySelector('.kept-confirm-values');
        const go = document.getElementById('kept-confirm-go');
        const review = document.getElementById('kept-confirm-review');
        const cancel = document.getElementById('kept-confirm-cancel');
        return {
          contentWidth,
          type: rect(type),
          values: rect(values),
          go: rect(go),
          review: rect(review),
          cancel: rect(cancel),
        };
      });
      expect(layout.type.bottom).toBeLessThanOrEqual(layout.values.top + 0.5);
      for (const [name, r] of [
        ['go', layout.go],
        ['review', layout.review],
        ['cancel', layout.cancel],
      ]) {
        expect(r.width, `${name} width`).toBeGreaterThanOrEqual(layout.contentWidth - 2);
      }
      expect(layout.go.top).toBeLessThan(layout.review.top);
      expect(layout.review.top).toBeLessThan(layout.cancel.top);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      problems();
    } finally {
      await context.close();
    }
  });

  test('segmented controls draw their focus ring inside the switch', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1280, height: 800 });
    try {
      await loadSample(page, 'tickets');
      await page.keyboard.press('Tab');
      const seg = await page.evaluate(() => {
        const el = document.getElementById('view-clean');
        el.focus();
        const cs = getComputedStyle(el);
        return {
          active: document.activeElement === el,
          focusVisible: el.matches(':focus-visible'),
          outlineStyle: cs.outlineStyle,
          outlineWidth: parseFloat(cs.outlineWidth),
          outlineOffset: parseFloat(cs.outlineOffset),
          boxShadow: cs.boxShadow,
        };
      });
      expect(seg.active).toBe(true);
      expect(seg.focusVisible).toBe(true);
      expect(seg.outlineStyle).not.toBe('none');
      expect(seg.outlineWidth).toBe(2);
      const insetOrInside =
        seg.outlineWidth + seg.outlineOffset <= 0 || seg.boxShadow.includes('inset');
      expect(insetOrInside).toBe(true);

      const other = await page.evaluate(() => {
        const el = document.getElementById('file-switcher');
        el.focus();
        const cs = getComputedStyle(el);
        return {
          outlineWidth: parseFloat(cs.outlineWidth),
          outlineOffset: parseFloat(cs.outlineOffset),
        };
      });
      expect(other.outlineWidth).toBe(2);
      expect(other.outlineOffset).toBe(2);
      problems();
    } finally {
      await context.close();
    }
  });

  test('spacing between the action bar, Saved panel and field hints', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1280, height: 800 });
    try {
      await loadSample(page, 'tickets');
      await decideRequired(page);
      const dl = page.waitForEvent('download');
      await page.getByTestId('download-clean').click();
      await confirmKept(page);
      await dl;
      await expect(page.getByTestId('done-panel')).toBeVisible();
      const gap = await page.evaluate(() => {
        const bar = document.getElementById('action-bar').getBoundingClientRect();
        const panel = document.getElementById('done-panel').getBoundingClientRect();
        return { diff: panel.top - bar.bottom };
      });
      expect(Math.abs(gap.diff - 16)).toBeLessThanOrEqual(1);
      await page.getByTestId('save-key-open').click();
      await expect(page.getByTestId('key-pass-1')).toBeVisible();
      const hint = await page.evaluate(() => {
        const input = document.getElementById('key-pass-1').getBoundingClientRect();
        const hintEl = document.getElementById('key-pass-1-hint').getBoundingClientRect();
        return { diff: hintEl.top - input.bottom };
      });
      expect(Math.abs(hint.diff - 6)).toBeLessThanOrEqual(1);
      problems();
    } finally {
      await context.close();
    }
  });
});
