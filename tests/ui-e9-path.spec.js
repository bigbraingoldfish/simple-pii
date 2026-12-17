import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ...options,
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
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean({ consoleErrors, pageErrors, requests }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function decideAll(page) {
  if (await page.getByTestId('check-panel').isVisible()) {
    for (let i = 0; i < 6; i += 1) {
      const must = await page.evaluate(async () => window.__pii.canExport().mustDecide);
      if (must === 0) break;
      await page.getByTestId('check-item').first().getByTestId('check-apply').click();
      await page.evaluate(() => window.__pii.whenIdle());
    }
  } else {
    await page.evaluate(async () => {
      for (let guard = 0; guard < 200; guard += 1) {
        if (window.__pii.canExport().ok) break;
        const pending = window.__pii.detections().filter((d) => d.status === 'pending');
        if (pending.length === 0) break;
        await window.__pii.decide(pending[0].id, 'apply');
      }
    });
  }
  await expect
    .poll(() => page.evaluate(async () => window.__pii.canExport().mustDecide))
    .toBe(0);
}

async function expectDownloadInViewport(page) {
  const inView = await page.evaluate(() => {
    const el = document.getElementById('download-clean');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
  });
  expect(inView).toBe(true);
}

test('one clear path: the action bar states a reason, and Download is always in view', async ({
  browser,
}) => {
  const session = await openTestPage(browser);
  const { page } = session;

  // Empty page shows the Add step, not the retired stepper.
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect(page.locator('#stepper')).toHaveCount(0);

  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();

  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('go-to-decision')).toHaveText('Go to it');
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  await decideAll(page);
  if (await page.getByTestId('check-close').isVisible()) {
    await page.getByTestId('check-close').click();
  }

  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  await expect(page.getByTestId('download-clean')).toBeEnabled();
  await expectDownloadInViewport(page);
  await expect(page.locator('#step-export')).toHaveCount(0);
  await expect(page.locator('#stepper')).toHaveCount(0);

  const report = await page.evaluate(() => window.__pii.report());
  expect(report.summary.changed).toBe(117);
  expect(report.types).toHaveLength(17);

  expectClean(session);
  await session.context.close();
});

test('the blocked reason sits beside the disabled Download', async ({ browser }) => {
  const session = await openTestPage(browser);
  const { page } = session;
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expect(page.getByTestId('download-clean')).toBeDisabled();
  await expect(page.getByTestId('status-blocked')).toBeVisible();
  await expect(page.getByTestId('status-blocked')).toContainText(
    '1 item needs you before you download'
  );
  expect(
    await page.evaluate(
      () => document.getElementById('download-clean').closest('[data-testid="action-bar"]') !== null
    )
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.getElementById('status-blocked').closest('[data-testid="status-line"]') !== null
    )
  ).toBe(true);
  await page.getByTestId('go-to-decision').click();
  await expect(page.getByTestId('check-panel')).toBeVisible();
  expectClean(session);
  await session.context.close();
});

test('Download stays in view at three widths and in both themes', async ({ browser }) => {
  for (const width of [900, 1280, 1440]) {
    const session = await openTestPage(browser, { viewport: { width, height: 800 } });
    const { page } = session;
    await page.evaluate(() => window.__pii.loadSample('tickets'));
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.getByTestId('go-to-decision')).toBeVisible();
    await decideAll(page);
    if (await page.getByTestId('check-close').isVisible()) {
      await page.getByTestId('check-close').click();
    }
    await expect(page.getByTestId('status-ready')).toBeVisible();
    await expect(page.getByTestId('download-clean')).toBeEnabled();
    await expectDownloadInViewport(page);
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectDownloadInViewport(page);
    expectClean(session);
    await session.context.close();
  }
});
