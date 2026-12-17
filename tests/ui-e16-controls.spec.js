// UI-E16 — one button system, segmented controls, styled fields, redrawn icons
// and a header that fits a phone.
import { test, expect } from '@playwright/test';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const BASE = 'http://localhost:4111/';
const TEST_URL = BASE + '?test=1&now=2026-03-02T09:00:00.000Z';

const THEMES = ['light', 'dark'];
const WIDTHS = [390, 1024, 1280, 1440];

async function openContext(browser, width = 1280) {
  const context = await browser.newContext({
    viewport: { width, height: 800 },
    acceptDownloads: true,
    baseURL: BASE,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors };
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem('simple-pii:theme', t);
    } catch {
      /* ignore */
    }
  }, theme);
}

async function auditControls(page, label) {
  const result = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.color = 'var(--edge)';
    document.body.appendChild(probe);
    const edge = getComputedStyle(probe).color;
    probe.remove();

    const items = [];
    const nodes = document.querySelectorAll('button, select, textarea, input');
    for (const el of nodes) {
      const style = getComputedStyle(el);
      if (el.offsetParent === null) continue;
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const tag = el.tagName.toLowerCase();
      if (
        tag === 'input' &&
        ['checkbox', 'radio', 'file', 'hidden'].includes((el.getAttribute('type') || 'text').toLowerCase())
      ) {
        continue;
      }
      const cs = getComputedStyle(el);
      items.push({
        id: el.id || '',
        testid: el.getAttribute('data-testid') || '',
        tag,
        className: String(el.className || ''),
        fontFamily: cs.fontFamily,
        borderTopColor: cs.borderTopColor,
        hasSegAncestor: Boolean(el.closest('.seg')),
        edge,
        action: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40),
      });
    }
    return {
      items,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    };
  });

  const problems = [];
  for (const item of result.items) {
    if (!/^"?IBM Plex/.test(item.fontFamily)) {
      problems.push(`${item.tag}#${item.id}[${item.testid}] font ${item.fontFamily}`);
    }
    const classes = item.className.split(/\s+/);
    if (!classes.includes('btn') && !classes.includes('field') && !item.hasSegAncestor) {
      problems.push(`${item.tag}#${item.id}[${item.testid}] missing btn/field/seg`);
    }
    if (!classes.includes('btn-primary') && !classes.includes('btn-quiet')) {
      if (item.borderTopColor !== item.edge) {
        problems.push(
          `${item.tag}#${item.id}[${item.testid}] border ${item.borderTopColor} != edge ${item.edge}`
        );
      }
    }
  }
  expect(problems, `${label}: control audit problems`).toEqual([]);
  expect(
    result.scrollWidth,
    `${label}: sideways scroll (${result.scrollWidth} vs ${result.innerWidth})`
  ).toBe(result.innerWidth);
  return result.items.length;
}

async function gotoRoute(page, hash) {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await page.waitForTimeout(50);
}

async function returnToReview(page) {
  const review = page.getByTestId('review-step');
  if (!(await review.isVisible())) {
    const open = page.getByTestId('home-file-open').first();
    if ((await open.count()) > 0) await open.click();
    else {
      const nav = page.getByTestId('nav-clean');
      if ((await nav.count()) > 0) await nav.click();
    }
  }
  await expect(review).toBeVisible();
}

async function loadTickets(page) {
  await page.evaluate(async () => {
    if (window.__pii.datasets().length === 0) await window.__pii.loadSample('tickets');
  });
  await page.evaluate(() => window.__pii.whenIdle());
  await page.evaluate(() => {
    if (location.hash !== '#/files') location.hash = '#/files';
  });
  await expect(page.getByTestId('review-step')).toBeVisible();
  // Make sure the review step (with the table preview) is showing.
  await ensureFileMenuOpen(page);
  await page.locator('[data-testid="file-item"][aria-current="true"]').click();
}

test('every control on every route and dialog uses the shared control system', async ({ browser }) => {
  test.setTimeout(300000);
  const errors = [];
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      const { context, page, consoleErrors } = await openContext(browser, width);
      try {
        await setTheme(page, theme);
        await loadTickets(page);

        // Routes: clean, restore, about.
        for (const route of ['#/', '#/files', '#/restore', '#/about']) {
          await gotoRoute(page, route);
          await auditControls(page, `${theme}@${width} route ${route}`);
        }
        await gotoRoute(page, '#/files');

        // Paste dialog.
        await ensureFileMenuOpen(page);
        await page.getByTestId('add-another').click();
        await page.getByTestId('paste-open').click();
        await auditControls(page, `${theme}@${width} paste-dialog`);
        await page.getByTestId('paste-cancel').click();

        // Terms dialog.
        await page.evaluate(() => window.__pii.openTerms());
        await page.getByTestId('term-dialog').waitFor({ state: 'visible' });
        await auditControls(page, `${theme}@${width} term-dialog`);
        await page.getByTestId('term-close').click();


        // Settings dialog plus its confirm dialog.
        await page.getByTestId('settings-open').click();
        await auditControls(page, `${theme}@${width} settings-dialog`);
        await page.getByTestId('clear-saved').click();
        await page.getByTestId('confirm-dialog').waitFor({ state: 'visible' });
        await auditControls(page, `${theme}@${width} confirm-dialog`);
        await page.getByTestId('confirm-cancel').click();
        await page.getByTestId('settings-close').click();

        // Restore-key dialog (needs a placeholder from the tickets sample).
        await returnToReview(page);
        await ensureFileMenuOpen(page);
        await page.locator('[data-testid="file-item"][aria-current="true"]').click();
        await page.evaluate(async () => {
          for (let guard = 0; guard < 200; guard += 1) {
            if (window.__pii.canExport().ok) break;
            const pending = window.__pii
              .detections()
              .filter((d) => d.status === 'pending');
            if (pending.length === 0) break;
            await window.__pii.decide(pending[0].id, 'apply');
          }
        });
        await Promise.all([
          page.waitForEvent('download'),
          page.getByTestId('download-clean').click(),
        ]);
        await expect(page.getByTestId('done-panel')).toBeVisible();
        await page.getByTestId('save-key-open').click();
        await auditControls(page, `${theme}@${width} key-dialog`);
        await page.getByTestId('key-dialog').getByTestId('key-cancel').click();
        await page.getByTestId('done-back').click();

        // Detection popover.
        await returnToReview(page);
        await ensureFileMenuOpen(page);
        await page.locator('[data-testid="file-item"][aria-current="true"]').click();
        const det = page.locator('[data-detection]').first();
        await det.click();
        await page.getByTestId('det-popover').waitFor({ state: 'visible' });
        await auditControls(page, `${theme}@${width} det-popover`);
        await page.keyboard.press('Escape');

        // Header at phone width and desktop width.
        await gotoRoute(page, '#/');
        if (width === 390) {
          await expect(page.getByTestId('nav-menu')).toBeVisible();
          await page.getByTestId('nav-menu').click();
          await expect(page.getByTestId('nav-clean')).toBeVisible();
          await expect(page.getByTestId('nav-restore')).toBeVisible();
          await expect(page.getByTestId('nav-about')).toBeVisible();
          await auditControls(page, `${theme}@${width} nav-open`);
          await page.keyboard.press('Escape');
        }
        if (width === 1280) {
          await expect(page.getByTestId('nav-menu')).toBeHidden();
          await expect(page.getByTestId('nav-clean')).toBeVisible();
          await expect(page.getByTestId('nav-restore')).toBeVisible();
          await expect(page.getByTestId('nav-about')).toBeVisible();
        }
        const privacyName = await page
          .getByTestId('privacy-badge')
          .evaluate((el) => el.getAttribute('aria-label'));
        expect(privacyName).toBe('Works offline. Nothing leaves this tab.');

        expect(consoleErrors, `${theme}@${width} console errors`).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }
  expect(errors).toEqual([]);
});

test('theme icons differ between themes and use the right shapes', async ({ browser }) => {
  const { context, page, consoleErrors } = await openContext(browser, 1280);
  try {
    await setTheme(page, 'light');
    const lightSvg = await page.evaluate(() => {
      const svg = Array.from(document.querySelectorAll('#theme-toggle svg')).find(
        (s) => getComputedStyle(s).display !== 'none'
      );
      return svg
        ? {
            className: svg.getAttribute('class'),
            shapes: svg.querySelectorAll('circle, path, line').length,
            width: svg.getAttribute('width'),
            height: svg.getAttribute('height'),
          }
        : null;
    });
    expect(lightSvg).not.toBeNull();
    expect(lightSvg.className).toContain('icon-moon');
    expect(lightSvg.shapes).toBe(1);

    await setTheme(page, 'dark');
    const darkSvg = await page.evaluate(() => {
      const svg = Array.from(document.querySelectorAll('#theme-toggle svg')).find(
        (s) => getComputedStyle(s).display !== 'none'
      );
      return svg
        ? {
            className: svg.getAttribute('class'),
            shapes: svg.querySelectorAll('circle, path, line').length,
            width: svg.getAttribute('width'),
            height: svg.getAttribute('height'),
          }
        : null;
    });
    expect(darkSvg).not.toBeNull();
    expect(darkSvg.className).toContain('icon-sun');
    expect(darkSvg.shapes).toBeGreaterThan(1);
    expect(lightSvg.className).not.toBe(darkSvg.className);
    expect(darkSvg.width).toBe('20');
    expect(darkSvg.height).toBe('20');

    const gear = await page.evaluate(() => {
      const svg = document.querySelector('#settings-open svg');
      return svg
        ? { width: svg.getAttribute('width'), height: svg.getAttribute('height') }
        : null;
    });
    expect(gear).not.toBeNull();
    expect(gear.width).toBe('20');
    expect(gear.height).toBe('20');

    await expect(page.getByTestId('theme-toggle')).toHaveAttribute('aria-label', /Dark theme|Light theme/);
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('no sideways scroll on any route from 320 to 1440', async ({ browser }) => {
  const { context, page, consoleErrors } = await openContext(browser, 320);
  try {
    for (const width of [320, 390, 760, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const route of ['#/', '#/files', '#/restore', '#/about']) {
        await gotoRoute(page, route);
        const dims = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(
          dims.scrollWidth,
          `route ${route} at ${width} (${dims.scrollWidth} vs ${dims.innerWidth})`
        ).toBe(dims.innerWidth);
      }
    }
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('keyboard focus ring is a 2px solid --tok outline at 2px offset', async ({ browser }) => {
  const { context, page, consoleErrors } = await openContext(browser, 1280);
  try {
    const result = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.color = 'var(--tok)';
      document.body.appendChild(probe);
      const tok = getComputedStyle(probe).color;
      probe.remove();

      const btn = document.getElementById('settings-open');
      btn.focus();
      return { tok };
    });
    // Recreate keyboard modality so :focus-visible applies.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const outline = await page.evaluate(() => {
      const btn = document.getElementById('settings-open');
      const cs = getComputedStyle(btn);
      return {
        width: cs.outlineWidth,
        style: cs.outlineStyle,
        color: cs.outlineColor,
        offset: cs.outlineOffset,
        active: document.activeElement === btn,
      };
    });
    expect(outline.active).toBe(true);
    expect(outline.width).toBe('2px');
    expect(outline.style).toBe('solid');
    expect(outline.color).toBe(result.tok);
    expect(outline.offset).toBe('2px');
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
