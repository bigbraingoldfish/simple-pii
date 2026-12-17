import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

  await expect(page.getByTestId('trust-strip')).toContainText(
    'Your files never leave this computer and are gone when you close the tab. Only your settings are remembered if you turn that on.'
  );
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toContain('Nothing is saved');

  await shot(page, 'ui-e14-add-light.png');

  await page.evaluate(async () => window.__pii.loadSample('tickets'));

  // A pattern / name rule reason reads as a sentence.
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
  await page.locator(`[data-testid="hl"][data-id="${columnDet.id}"]`).click();
  await expect(reason).toHaveText(/^Found because the .+ column holds .+ values\.$/);
  expect(await reason.innerText()).not.toContain('looks like:');
  await page.getByTestId('det-close').click();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('the Export kept line and summary labels read as sentences', async ({ browser }) => {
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

  await page.getByTestId('step-export').click();
  await page.getByTestId('export-details-toggle').click();

  await expect(page.getByTestId('export-kept')).toHaveText(
    '1 item left unchanged because you chose to keep it.'
  );
  const summaryText = await page.getByTestId('export-summary').innerText();
  expect(summaryText).not.toContain('0 not sure');
  expect(summaryText).not.toMatch(/\b0 items?\b/);

  const options = await page.evaluate(async () => {
    const set = new Set();
    for (const sel of document.querySelectorAll('[data-testid="treatment-select"]')) {
      for (const opt of sel.options) set.add(opt.textContent.trim());
    }
    return Array.from(set);
  });
  const rowTreatments = await page
    .locator('[data-testid="export-type"] .export-type-treatment')
    .allTextContents();
  expect(rowTreatments.length).toBeGreaterThan(0);
  for (const label of rowTreatments) expect(options).toContain(label.trim());

  await shot(page, 'ui-e14-export-light.png');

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

  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toHaveAttribute('title', 'Dark theme');
  await expect(toggle).toHaveAttribute('aria-label', 'Dark theme');
  await toggle.click();
  await expect(toggle).toHaveAttribute('title', 'Light theme');
  await expect(toggle).toHaveAttribute('aria-label', 'Light theme');

  await shot(page, 'ui-e14-header-dark.png');

  await toggle.click();
  await expect(toggle).toHaveAttribute('title', 'Dark theme');
  await expect(toggle).toHaveAttribute('aria-label', 'Dark theme');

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
    'theme-toggle': '#theme-toggle',
    'view-original': '#view-original',
    'view-clean': '#view-clean',
    'kind-badge': '.kind-badge',
    'check-badge': '#check-badge',
  };
  for (const [k, s] of Object.entries(sel)) {
    const el = document.querySelector(s);
    out[k] = el ? measure(el) : null;
  }
  return out;
})()`;

test('contrast, tour anchoring and skip', async ({ browser }) => {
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

  // ---------- tour anchoring at both the spec viewport and the wide viewport ----------
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1440, height: 800 },
  ]) {
    await runTour(browser, viewport);
  }
});

async function runTour(browser, viewport) {
  const label = `${viewport.width}x${viewport.height}`;
  const plain = await openPlainPage(browser, viewport);
  const tour = plain.page;
  await expect(tour.getByTestId('notice-modal')).toBeVisible();
  await tour.getByTestId('notice-ack').click();
  await tour.getByTestId('sample-tickets').click();
  await expect(tour.getByTestId('tour')).toBeVisible();

  const seen = [];
  for (let i = 0; i < 5; i += 1) {
    const card = tour.getByTestId('tour-card');
    await expect(card).toBeVisible();
    const dataTarget = await card.getAttribute('data-target');
    expect(dataTarget, `${label} step ${i + 1} has a target`).toBeTruthy();
    expect(seen, `${label} step ${i + 1} target is new`).not.toContain(dataTarget);
    seen.push(dataTarget);

    // Step 1 must describe the findings list, so that list has to be on screen
    // at every viewport (including the 1280px spec default where it starts closed).
    if (i === 0) {
      expect(dataTarget, `${label} step 1 points at the findings list`).toBe('findings-panel');
      const panel = await tour.evaluate(async () => {
        const el = document.querySelector('[data-testid="findings-panel"]');
        const r = el.getBoundingClientRect();
        return { hidden: el.hidden, width: r.width, height: r.height };
      });
      expect(panel.hidden, `${label} findings panel is open`).toBe(false);
      expect(panel.width, `${label} findings panel has a box`).toBeGreaterThan(0);
      expect(panel.height, `${label} findings panel has a box`).toBeGreaterThan(0);
    }

    const geometry = await tour.evaluate(async (name) => {
      const cardEl = document.querySelector('[data-testid="tour-card"]');
      const control =
        name === 'hl'
          ? document.querySelector('[data-testid="hl"]')
          : document.querySelector(`[data-testid="${name}"]`) || document.getElementById(name);
      if (!control) return null;
      const outlined = control.classList.contains('tour-target');
      const a = cardEl.getBoundingClientRect();
      const b = control.getBoundingClientRect();
      const overlaps = !(
        a.right <= b.left ||
        a.left >= b.right ||
        a.bottom <= b.top ||
        a.top >= b.bottom
      );
      const gapX = Math.max(0, b.left - a.right, a.left - b.right);
      const gapY = Math.max(0, b.top - a.bottom, a.top - b.bottom);
      return { outlined, overlaps, gapX, gapY };
    }, dataTarget);
    expect(geometry).not.toBeNull();
    expect(geometry.outlined, `${label} ${dataTarget} outlined at step ${i + 1}`).toBe(true);
    expect(geometry.overlaps, `${label} ${dataTarget} card must not overlap its control`).toBe(false);
    expect(geometry.gapX, `${label} ${dataTarget} x gap at step ${i + 1}`).toBeLessThanOrEqual(40);
    expect(geometry.gapY, `${label} ${dataTarget} y gap at step ${i + 1}`).toBeLessThanOrEqual(40);

    if (i === 0) await shot(tour, `ui-e14-tour-${viewport.width}.png`);
    if (i < 4) await tour.getByTestId('tour-next').click();
  }

  await tour.getByTestId('tour-skip').click();
  await expect(tour.getByTestId('tour')).toHaveCount(0);
  expect(await tour.evaluate(async () => localStorage.getItem('simple-pii:tour:v1'))).toBe('done');

  expect(plain.consoleErrors).toEqual([]);
  expect(plain.pageErrors).toEqual([]);
  await plain.context.close();
}
