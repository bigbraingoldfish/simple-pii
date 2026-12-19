import { test, expect } from '@playwright/test';
import { openRailEntry, clearTypeFilter } from './helpers/rail.js';
import { setTheme, confirmKept } from './helpers/ui.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';



async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

async function ensureOriginal(page) {
  const btn = page.getByTestId('view-original');
  if ((await btn.count()) > 0 && (await btn.getAttribute('aria-pressed')) === 'false') {
    await btn.click();
    await page.evaluate(() => window.__pii && window.__pii.whenIdle && window.__pii.whenIdle());
  }
}

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const PLAIN_URL = 'http://localhost:4111/';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SHOTS = path.join(root, '.autodev/pipeline/visual-smoke');

function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  return page.screenshot({ path: path.join(SHOTS, name) });
}

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 800 }, ...options });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors };
}

async function openPlainPage(browser, viewport = { width: 1440, height: 800 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(PLAIN_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors };
}

test('the page uses plain language and no stale copy', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openTestPage(browser);

  await expect(page.getByTestId('trust-strip')).toHaveText(
    'Runs in this browser tab. Nothing is uploaded. You check every change before you download.'
  );

  await shot(page, 'ui-e14-add-light.png');

  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  // A pattern / name rule reason reads as a sentence.
  await ensureOriginal(page);
  const firstHl = page.getByTestId('hl').first();
  await firstHl.click();
  const reason = page.getByTestId('det-method');
  await expect(reason).toContainText('Found because');
  expect(await reason.innerText()).not.toContain('looks like:');
  await page.getByTestId('det-close').click();

  // A column rule reason names the column and the type.
  const columnDet = await page.evaluate(async () =>
    window.__pii.detections().find((d) => d.method === 'column')
  );
  expect(columnDet).toBeTruthy();
  await ensureOriginal(page);
  await page.locator(`[data-testid="hl"][data-id="${columnDet.id}"]`).click();
  await expect(reason).toHaveText(/^Found because the .+ column holds .+ values\.$/);
  expect(await reason.innerText()).not.toContain('looks like:');
  await page.getByTestId('det-close').click();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('the kept line and summary labels read as sentences', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openTestPage(browser);

  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  // Keep exactly one optional finding; apply every other undecided one.
  const kept = await page.evaluate(async () => {
    const pending = window.__pii.detections().filter((d) => d.status === 'pending');
    const optional = pending.find((d) => d.type !== 'CARD_NUMBER' && d.type !== 'BANK_ACCOUNT');
    if (!optional) return null;
    await window.__pii.decide(optional.id, 'ignore');
    for (const d of pending) {
      if (d.id === optional.id) continue;
      await window.__pii.decide(d.id, 'apply');
    }
    return optional;
  });
  expect(kept).toBeTruthy();
  expect(await page.evaluate(async () => window.__pii.canExport())).toEqual({ ok: true, mustDecide: 0 });

  const report = await page.evaluate(() => window.__pii.report());
  expect(report.summary.keptByYou).toBe(1);
  expect(report.types.length).toBeGreaterThan(0);

  const effective = {};
  for (const row of report.types) {
    await openRailEntry(page, row.type);
    await clearTypeFilter(page);
    const chip = page.locator('[data-testid="rail-chip"][data-type="' + row.type + '"]');
    if ((await chip.count()) > 0) {
      // Numbers and secrets: the treatment label carries the treatment word.
      const word = (
        await chip.locator('[data-testid="rail-treatment"]').textContent()
      ).trim();
      effective[row.type] =
        {
          Placeholder: 'placeholder',
          Masked: 'mask',
          Removed: 'remove',
          'Kept as written': 'keep',
        }[word] || word;
    } else {
      // People and contact details: open the row and read the pressed option.
      const head = page.locator(
        '[data-testid="rail-type-head"][data-type="' + row.type + '"]'
      );
      const seg = page.locator('[data-testid="treatment-seg"][data-type="' + row.type + '"]');
      if ((await head.count()) > 0 && !(await seg.first().isVisible().catch(() => false))) {
        await head.click();
      }
      effective[row.type] = await seg
        .locator('[data-testid="treatment-opt"][aria-checked="true"]')
        .getAttribute('data-value');
      await clearTypeFilter(page);
    }
  }
  for (const row of report.types) expect(effective[row.type]).toBe(row.treatment);
  await expect(page.getByTestId('type-filter')).toHaveCount(0);

  await shot(page, 'ui-e14-review-light.png');

  const dlPromise = page.waitForEvent('download');
  await page.getByTestId('download-clean').click();
  await confirmKept(page);
  const dl = await dlPromise;
  await expect(page.getByTestId('done-panel')).toBeVisible();
  const [mdDl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-report-md').click(),
  ]);
  const mdPath = await mdDl.path();
  const mdText = fs.readFileSync(mdPath, 'utf8');
  expect(mdText).not.toMatch(/\b0 items?\b/);
  expect(dl.suggestedFilename()).toBe('support-tickets-clean.csv');

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('header icons are labelled and visible in both themes', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openTestPage(browser, {
    colorScheme: 'light',
  });

  const settings = page.getByTestId('settings-open');
  await expect(settings).toHaveAttribute('title', 'Settings');
  await expect(settings).toHaveAttribute('aria-label', 'Settings');
  const gear = await settings.locator('svg').evaluate(async (svg) => ({
    w: svg.getAttribute('width'),
    h: svg.getAttribute('height'),
    href: svg.getAttribute('href'),
    xlink: svg.getAttribute('xlink:href'),
  }));
  expect(gear.w).toBe('20');
  expect(gear.h).toBe('20');
  expect(gear.href).toBeNull();
  expect(gear.xlink).toBeNull();

  await expect(page.getByTestId('theme-toggle')).toHaveCount(0);

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    const cog = await page.evaluate(() => {
      const svg = document.querySelector('#settings-open svg');
      const path = svg && svg.querySelector('path');
      const circle = svg && svg.querySelector('circle');
      const probe = document.createElement('div');
      probe.style.color = 'var(--ink)';
      document.body.appendChild(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return {
        paths: svg ? svg.querySelectorAll('path').length : 0,
        circles: svg ? svg.querySelectorAll('circle').length : 0,
        circleR: circle ? circle.getAttribute('r') : null,
        stroke: path ? getComputedStyle(path).stroke : null,
        ink,
      };
    });
    expect(cog.paths).toBe(1);
    expect(cog.circles).toBe(1);
    expect(cog.circleR).toBe('3');
    expect(cog.stroke).toBe(cog.ink);
  }

  await setTheme(page, 'dark');
  await shot(page, 'ui-e14-header-dark.png');

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

const CONTRAST_SCRIPT = `(() => {
  const parse = (c) => {
    const m = c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const parts = m[1].split(',').map((x) => parseFloat(x.trim()));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => {
    const la = lum(a), lb = lum(b);
    const hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  };
  const bgOf = (el) => {
    let node = el;
    while (node) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg && bg.a > 0.9) return bg;
      node = node.parentElement;
    }
    const body = parse(getComputedStyle(document.body).backgroundColor);
    return body && body.a > 0.9 ? body : { r: 255, g: 255, b: 255, a: 1 };
  };
  const measure = (el) => {
    if (!el) return null;
    const fg = parse(getComputedStyle(el).color);
    return ratio(fg, bgOf(el));
  };
  const out = {};
  const sel = {
    'nav-clean': '#nav-clean',
    'nav-restore': '#nav-restore',
    'privacy-badge': '#privacy-badge',
    'settings-open': '#settings-open',
    'view-original': '#view-original',
    'view-clean': '#view-clean',
    'kind-badge': '.kind-badge',
    'status-blocked': '#status-blocked',
  };
  for (const [k, s] of Object.entries(sel)) {
    const el = document.querySelector(s);
    out[k] = el ? measure(el) : null;
  }
  return out;
})()`;

test('contrast in both themes', async ({ browser }) => {
  // ---------- contrast in both themes ----------
  const session = await openTestPage(browser, { colorScheme: 'light' });
  const { page } = session;
  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  for (const theme of ['light', 'dark']) {
    await page.evaluate(async (t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    const values = await page.evaluate(CONTRAST_SCRIPT);
    for (const [name, value] of Object.entries(values)) {
      expect(value, `${name} contrast in ${theme}`).not.toBeNull();
      expect(value, `${name} contrast in ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  }
  expect(session.consoleErrors).toEqual([]);
  expect(session.pageErrors).toEqual([]);
  await session.context.close();

});

