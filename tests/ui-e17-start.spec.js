import { test, expect } from '@playwright/test';


async function ensureFileMenuOpen(page) {
  const menu = page.getByTestId('file-menu');
  if ((await menu.count()) > 0 && !(await menu.isVisible())) {
    await page.getByTestId('file-switcher').click();
  }
}

const FIRST_URL = 'http://localhost:4111/?now=2026-03-02T09:00:00.000Z';
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

async function openFirstVisit(browser, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...options });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(FIRST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors };
}

async function boxOf(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
  }, selector);
}

async function noSidewaysScroll(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
}

const CHIPS = ['sample-tickets', 'sample-customers', 'sample-email', 'sample-chats'];

test('start screen layout on first visit at 1280x720', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser);

  expect(await page.locator('[role="dialog"]:visible').count()).toBe(0);
  await expect(page.getByTestId('notice-card')).toBeVisible();
  await expect(page.getByTestId('start-headline')).toHaveText('Make a file safe to give to AI.');
  await expect(page.getByTestId('start-sub')).toBeVisible();
  await expect(page.getByTestId('dropzone')).toBeVisible();
  await expect(page.getByTestId('samples-label')).toHaveText('No file handy? Try one of ours:');

  const choose = page.getByTestId('choose-file');
  await expect(choose).toHaveClass(/btn-primary/);
  await expect(choose).toHaveClass(/btn-lg/);
  await expect(page.getByTestId('paste-open')).toHaveText('Paste text instead');

  const trust = page.getByTestId('trust-strip').locator('li');
  expect(await trust.allTextContents()).toEqual([
    'Runs in this browser tab. Nothing is uploaded.',
    "Your settings (never your data) are remembered on this computer. You can turn that off in Settings.",
    'You review every change before you export.',
  ]);

  for (const sel of ['#start-headline', '#dropzone', ...CHIPS.map((c) => `[data-testid="${c}"]`)]) {
    const box = await boxOf(page, sel);
    expect(box, sel).not.toBeNull();
    expect(box.top, `${sel} top`).toBeGreaterThanOrEqual(0);
    expect(box.bottom, `${sel} bottom`).toBeLessThanOrEqual(720);
    expect(box.left, `${sel} left`).toBeGreaterThanOrEqual(0);
    expect(box.right, `${sel} right`).toBeLessThanOrEqual(1280);
  }

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('sample loads before acknowledging and no tour appears', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser);

  await page.getByTestId('sample-email').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('file-switcher')).toContainText('email-thread.txt', { timeout: 15000 });

  await expect(page.locator('#tour, [data-testid="tour"]')).toHaveCount(0);
  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toContain('1 of 5');

  const tourKeys = await page.evaluate(() =>
    Object.keys(localStorage).filter((k) => k.includes('tour'))
  );
  expect(tourKeys).toEqual([]);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('notice acknowledgement persists and the tour key is never written', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser);

  await page.getByTestId('sample-email').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await page.evaluate(async () => window.__pii.reset());
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect(page.getByTestId('notice-card')).toBeVisible();

  await page.getByTestId('notice-ack').click();
  await expect(page.getByTestId('notice-card')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:notice:v1'))).toBe('1');
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:tour:v1'))).toBeNull();

  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await expect(page.getByTestId('notice-card')).toHaveCount(0);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => k.includes('tour'))).toEqual([]);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('wide and phone widths', async ({ browser }) => {
  // 1440 wide: demo card visible.
  {
    const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser, {
      viewport: { width: 1440, height: 900 },
    });
    await expect(page.getByTestId('demo-card')).toBeVisible();
    await expect(page.getByTestId('start-headline')).toBeVisible();
    const scroll = await noSidewaysScroll(page);
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    await context.close();
  }
  // 390 phone: demo card hidden, everything usable, no sideways scroll.
  {
    const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser, {
      viewport: { width: 390, height: 844 },
    });
    await expect(page.getByTestId('demo-card')).toBeHidden();
    await expect(page.getByTestId('start-headline')).toBeVisible();
    await expect(page.getByTestId('dropzone')).toBeVisible();
    for (const id of CHIPS) await expect(page.getByTestId(id)).toBeVisible();
    const scroll = await noSidewaysScroll(page);
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    await context.close();
  }
});

test('dark theme keeps the layout', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser, {
    viewport: { width: 1280, height: 720 },
  });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(page.getByTestId('notice-card')).toBeVisible();
  await expect(page.getByTestId('start-headline')).toBeVisible();
  await expect(page.getByTestId('dropzone')).toBeVisible();
  for (const id of CHIPS) await expect(page.getByTestId(id)).toBeVisible();
  let scroll = await noSidewaysScroll(page);
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(page.getByTestId('notice-card')).toBeVisible();
  await expect(page.getByTestId('start-headline')).toBeVisible();
  for (const id of CHIPS) await expect(page.getByTestId(id)).toBeVisible();
  scroll = await noSidewaysScroll(page);
  expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('test mode hides the notice card', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await expect(page.getByTestId('notice-card')).toBeHidden();
  expect(await page.locator('[role="dialog"]:visible').count()).toBe(0);
  await context.close();
});

test('the notice link reaches the not-checked section', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors } = await openFirstVisit(browser);
  await page.getByTestId('notice-what-link').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/about');
  await expect(page.getByTestId('screen-about')).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const el = document.getElementById('not-checked');
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.top < window.innerHeight && r.bottom > 0;
        }),
      { message: 'the notice link scrolls the not-checked section into view' }
    )
    .toBe(true);
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await context.close();
});
