// UI-E27 — the phone layout and the About page in the new design.
import { test, expect, devices } from '@playwright/test';
import fs from 'node:fs';
import { setTheme, confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8')
);

async function openPhone(browser, options = {}) {
  const context = await browser.newContext({ ...devices['iPhone 13'], ...options });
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

function expectClean(consoleErrors, pageErrors, requests = null) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  if (requests) {
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  }
}

async function loadTickets(page) {
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
  });
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible();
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

async function expectNoSideways(page) {
  const dims = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  expect(dims.sw, `scrollWidth ${dims.sw} vs innerWidth ${dims.iw}`).toBe(dims.iw);
}

test('phone review renders row cards, fits the needs-you card, and gates and downloads from the bottom bar', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPhone(browser);
  try {
    await loadTickets(page);

    await expect(page.locator('#grid')).toHaveCount(0);
    const cards = page.getByTestId('row-card');
    expect(await cards.count()).toBeGreaterThan(0);
    const first = cards.first();
    await expect(first).toHaveAttribute('data-row', '1');
    const firstText = await first.innerText();
    expect(firstText).toContain('T-48201');
    expect(firstText).toContain('Charged twice');
    expect(await first.locator('[data-testid="out"]').count()).toBeGreaterThan(0);
    const longText = first.getByTestId('row-card-text');
    await expect(longText).toBeVisible();
    expect((await longText.innerText()).length).toBeGreaterThan(30);
    expect(await longText.locator('[data-testid="out"]').count()).toBeGreaterThan(0);
    await expect(page.locator('.pager')).toBeVisible();

    // Needs-you card fits and stacks its buttons.
    const layout = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
      };
      const card = document.getElementById('needs-you');
      const actions = card.querySelector('.needs-you-actions');
      const change = card.querySelector('[data-testid="decide-change"]');
      const keep = card.querySelector('[data-testid="decide-keep"]');
      const cs = getComputedStyle(card);
      const contentWidth =
        card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return {
        card: rect(card),
        actionsDirection: getComputedStyle(actions).flexDirection,
        change: rect(change),
        keep: rect(keep),
        contentWidth,
        iw: window.innerWidth,
      };
    });
    expect(layout.card.left).toBeGreaterThanOrEqual(-0.5);
    expect(layout.card.right).toBeLessThanOrEqual(layout.iw + 0.5);
    expect(layout.actionsDirection).toBe('column');
    expect(layout.change.width).toBeGreaterThanOrEqual(layout.contentWidth - 2);
    expect(layout.keep.width).toBeGreaterThanOrEqual(layout.contentWidth - 2);
    expect(layout.keep.top).toBeGreaterThanOrEqual(layout.change.bottom - 0.5);

    // Bottom bar in the blocked state.
    const blocked = await page.evaluate(() => {
      const bar = document.getElementById('mobile-bar');
      const r = bar.getBoundingClientRect();
      const dl = document.getElementById('download-clean');
      const dr = dl.getBoundingClientRect();
      const status = document.getElementById('status-blocked');
      const sr = status.getBoundingClientRect();
      const copy = document.getElementById('copy-clean');
      const ab = document.getElementById('action-bar');
      const details = document.getElementById('file-details');
      return {
        position: getComputedStyle(bar).position,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        iw: window.innerWidth,
        ih: window.innerHeight,
        hasControls: Boolean(bar.querySelector('#action-controls')),
        dlDisabled: dl.disabled,
        dlLeft: dr.left,
        dlRight: dr.right,
        barInnerLeft: r.left + parseFloat(getComputedStyle(bar).paddingLeft),
        barInnerRight: r.right - parseFloat(getComputedStyle(bar).paddingRight),
        statusText: status.textContent.trim(),
        statusTop: sr.top,
        dlBottom: dr.bottom,
        copyHidden: getComputedStyle(copy).display === 'none' || copy.hidden,
        actionBarHasSwitcher: Boolean(ab.querySelector('#file-switcher')),
        actionBarHasViewSwitch: Boolean(ab.querySelector('#view-switch')),
        actionBarHasDownload: Boolean(ab.querySelector('#download-clean')),
        actionBarHasCopy: Boolean(ab.querySelector('#copy-clean')),
        actionBarHasStatus: Boolean(ab.querySelector('#status-line')),
        detailsInMenu: Boolean(document.querySelector('#file-menu #file-details')),
      };
    });
    expect(blocked.position).toBe('fixed');
    expect(blocked.left).toBe(0);
    expect(Math.abs(blocked.right - blocked.iw)).toBeLessThanOrEqual(1);
    expect(Math.abs(blocked.bottom - blocked.ih)).toBeLessThanOrEqual(1);
    expect(blocked.hasControls).toBe(true);
    expect(blocked.dlDisabled).toBe(true);
    expect(blocked.dlLeft).toBeGreaterThanOrEqual(blocked.barInnerLeft - 2);
    expect(blocked.dlRight).toBeLessThanOrEqual(blocked.barInnerRight + 2);
    expect(blocked.statusText).toBe('1 item needs you before you download');
    expect(blocked.statusTop).toBeGreaterThanOrEqual(blocked.dlBottom - 1);
    expect(blocked.copyHidden).toBe(true);
    expect(blocked.actionBarHasSwitcher).toBe(true);
    expect(blocked.actionBarHasViewSwitch).toBe(true);
    expect(blocked.actionBarHasDownload).toBe(false);
    expect(blocked.actionBarHasCopy).toBe(false);
    expect(blocked.actionBarHasStatus).toBe(false);
    expect(blocked.detailsInMenu).toBe(true);

    const vp = page.viewportSize();
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: tall });
    await page.screenshot({ path: 'test-results/ui-e27-phone-390-blocked.png' });
    await page.setViewportSize(vp);

    // After deciding, the bar becomes ready.
    await decideRequired(page);
    const ready = await page.evaluate(() => {
      const dl = document.getElementById('download-clean');
      const copy = document.getElementById('copy-clean');
      const dr = dl.getBoundingClientRect();
      const cr = copy.getBoundingClientRect();
      const status = document.getElementById('status-ready');
      return {
        dlDisabled: dl.disabled,
        copyHidden: getComputedStyle(copy).display === 'none' || copy.hidden,
        dlTop: dr.top,
        copyTop: cr.top,
        statusVisible: status.offsetParent !== null,
      };
    });
    expect(ready.dlDisabled).toBe(false);
    expect(ready.copyHidden).toBe(false);
    expect(Math.abs(ready.copyTop - ready.dlTop)).toBeLessThanOrEqual(4);
    expect(ready.statusVisible).toBe(true);

    const vp2 = page.viewportSize();
    const tall2 = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp2.width, height: tall2 });
    await page.screenshot({ path: 'test-results/ui-e27-phone-390-ready.png' });
    await page.setViewportSize(vp2);

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    await confirmKept(page);
    const download = await downloadPromise;
    const filePath = await download.path();
    const fileText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const outputText = await page.evaluate(() => window.__pii.output().text);
    expect(fileText).toBe(outputText);

    expectClean(consoleErrors, pageErrors, requests);
  } finally {
    await context.close();
  }
});

test('rail opens as a full-screen sheet and closes on Escape', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPhone(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('rail-summary').click();
    const rail = page.locator('#rail');
    await expect(rail).toBeVisible();
    await expect(rail).toHaveClass(/is-open/);

    const sheet = await page.evaluate(() => {
      const el = document.getElementById('rail');
      const r = el.getBoundingClientRect();
      return {
        position: getComputedStyle(el).position,
        left: r.left,
        right: r.right,
        top: r.top,
        height: r.height,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        iw: window.innerWidth,
        ih: window.innerHeight,
      };
    });
    expect(sheet.position).toBe('fixed');
    expect(sheet.left).toBeLessThanOrEqual(1);
    expect(sheet.right).toBeGreaterThanOrEqual(sheet.iw - 1);
    expect(sheet.top).toBeLessThanOrEqual(1);
    expect(sheet.height).toBeGreaterThanOrEqual(sheet.ih - 1);
    expect(sheet.scrollWidth).toBeLessThanOrEqual(sheet.clientWidth);
    await expect(page.getByTestId('rail-backdrop')).toBeVisible();

    await page.screenshot({ path: 'test-results/ui-e27-rail-390.png' });

    await page.keyboard.press('Escape');
    await expect(rail).toBeHidden();
    await expect(page.getByTestId('rail-summary')).toHaveAttribute('aria-expanded', 'false');
    expect(
      await page.evaluate(() => document.activeElement === document.getElementById('rail-summary'))
    ).toBe(true);

    expectClean(consoleErrors, pageErrors, requests);
  } finally {
    await context.close();
  }
});

test('no route scrolls sideways at 320, 360, 390 and 430 in both themes', async ({ browser }) => {
  test.setTimeout(300000);
  for (const width of [320, 360, 390, 430]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      try {
        await page.goto(TEST_URL);
        await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
        if (theme === 'dark') {
          await setTheme(page, 'dark');
          await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        }
        for (const route of ['#/', '#/files', '#/restore', '#/about']) {
          await page.evaluate((h) => {
            location.hash = h;
          }, route);
          const screen =
            route === '#/restore'
              ? 'screen-restore'
              : route === '#/about'
                ? 'screen-about'
                : 'screen-clean';
          await expect(page.locator('#' + screen)).toBeVisible();
          await expectNoSideways(page);
        }
        await page.evaluate(() => {
          location.hash = '#/';
        });
        await loadTickets(page);
        await expectNoSideways(page);
        const ny = await page.evaluate(() => {
          const r = document.getElementById('needs-you').getBoundingClientRect();
          return { left: r.left, right: r.right, iw: window.innerWidth };
        });
        expect(ny.left).toBeGreaterThanOrEqual(-0.5);
        expect(ny.right).toBeLessThanOrEqual(ny.iw + 0.5);
        if (theme === 'dark' && width === 390) {
          await page.screenshot({ path: 'test-results/ui-e27-phone-390-dark.png' });
        }
        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }
});

test('text and JSON keep their document view on a phone', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPhone(browser);
  try {
    await page.evaluate(async () => {
      await window.__pii.loadSample('email');
    });
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.getByTestId('row-card')).toHaveCount(0);
    await expect(page.locator('#grid')).toHaveCount(0);
    await expect(page.locator('.doc')).toBeVisible();
    await expectNoSideways(page);

    await page.evaluate(async () => {
      await window.__pii.loadSample('chats');
    });
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible();
    expect(await page.locator('.doc-block').count()).toBeGreaterThan(0);
    await expect(page.locator('.doc-block').first()).toBeVisible();
    await expect(page.getByTestId('row-card')).toHaveCount(0);
    await expect(page.locator('#grid')).toHaveCount(0);
    await expectNoSideways(page);

    expectClean(consoleErrors, pageErrors, requests);
  } finally {
    await context.close();
  }
});

test('About uses the reading column, keeps the sections, and shows the not-checked list once', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPhone(browser);
  try {
    await page.evaluate(() => {
      location.hash = '#/about';
    });
    await expect(page.locator('#screen-about')).toBeVisible();

    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#screen-about .about-section')).map((el) => el.id)
    );
    expect(ids).toEqual([
      'how',
      'choices',
      'checks',
      'not-checked',
      'work',
      'storage',
      'security',
      'version',
    ]);

    await expect(page.locator('#not-checked-list')).toHaveCount(1);
    const items = await page.locator('#not-checked-list li').allTextContents();
    expect(items).toEqual(rules.notices.notChecked);
    await expect(page.locator('#not-checked')).toContainText(rules.notices.noFindingsWarning);

    const outside = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll('#not-checked-list'));
      const aboutScreen = document.getElementById('screen-about');
      return all.filter((el) => !aboutScreen.contains(el)).length;
    });
    expect(outside).toBe(0);

    const styles = await page.evaluate(() => {
      const cs = (sel) => getComputedStyle(document.querySelector(sel));
      const body = document.querySelector('.about-body');
      const probe = document.createElement('span');
      probe.style.cssText = 'width: 68ch; position: absolute; visibility: hidden;';
      body.appendChild(probe);
      const bodyWidth = body.getBoundingClientRect().width;
      const probeWidth = probe.getBoundingClientRect().width;
      probe.remove();
      return {
        bodyWidth,
        probeWidth,
        aboutFontSize: cs('.about').fontSize,
        h1FontSize: cs('.about h1').fontSize,
        h2FontSize: cs('.about-section h2').fontSize,
        h3FontSize: cs('.about-section h3').fontSize,
        noteFontSize: cs('.about-note').fontSize,
      };
    });
    expect(styles.bodyWidth).toBeLessThanOrEqual(styles.probeWidth + 1);
    expect(styles.aboutFontSize).toBe('16px');
    expect(styles.h1FontSize).toBe('34px');
    expect(styles.h2FontSize).toBe('18px');
    expect(styles.h3FontSize).toBe('15px');
    expect(styles.noteFontSize).toBe('13px');

    await page.screenshot({ path: 'test-results/ui-e27-about-390.png', fullPage: true });

    expectClean(consoleErrors, pageErrors, requests);
  } finally {
    await context.close();
  }
});
