import { test, expect } from '@playwright/test';
import { setTheme } from './helpers/ui.js';
import { mkdirSync } from 'node:fs';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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

function expectClean(session) {
  expect(session.consoleErrors).toEqual([]);
  expect(session.pageErrors).toEqual([]);
  expect(session.requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function loadTickets(page) {
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await expect(page.getByTestId('review-step')).toBeVisible();
  await page.evaluate(() => window.__pii.whenIdle());
}

test('tickets: the card asks, shows row 13 in context, Mask it completes, Undo returns', async ({
  browser,
}) => {
  const session = await openPage(browser);
  const { page } = session;
  await loadTickets(page);

  await expect(page.getByTestId('needs-you-question')).toHaveText('Is this a card number?');
  const context = page.getByTestId('needs-you-context');
  await expect(context).toContainText('Row 13, Description');
  await expect(context.locator('mark')).toHaveText('4111 1111 1111 1112');
  await expect(page.getByTestId('needs-you-reason')).toBeVisible();
  expect((await page.getByTestId('needs-you-reason').innerText()).length).toBeGreaterThan(0);
  await expect(page.getByTestId('decide-change')).toHaveText('Mask it');
  await expect(page.getByTestId('decide-keep')).toHaveText('Keep it');
  await expect(page.getByTestId('status-blocked')).toHaveText(
    '1 item needs you before you download'
  );
  await expect(page.getByTestId('needs-you-progress')).toBeHidden();
  const removedDrawer = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid]')).filter((el) => {
      const id = el.getAttribute('data-testid');
      return (
        id.startsWith('check-') &&
        id !== 'check-optional'
      );
    }).length
  );
  expect(removedDrawer).toBe(0);

  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-done')).toHaveText(
    'All decided. Your file is ready.'
  );
  await expect(page.getByTestId('status-blocked')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toHaveText(
    /^Ready\. \d+ details changed\.$/
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('download-clean');

  await page.getByTestId('decide-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-context')).toBeVisible();
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 13, Description');
  await expect(page.getByTestId('needs-you-done')).toHaveCount(0);
  await expect(page.getByTestId('status-blocked')).toBeVisible();

  expectClean(session);
  await session.context.close();
});

test('two cards: keyboard c then k, extra keys do nothing, counts agree', async ({ browser }) => {
  const session = await openPage(browser);
  const { page } = session;
  const csv = Buffer.from(
    'Note\n' +
      'My card number 4111 1111 1111 1112 was declined.\n' +
      'Card number 5500 0000 0000 0005 failed again.\n' +
      'The parcel went to Dallas on Monday.\n' +
      'The parcel went to Austin on Monday.\n' +
      'The parcel went to Paris on Monday.\n'
  );
  await page.setInputFiles('[data-testid="file-input"]', {
    name: 'two-cards.csv',
    mimeType: 'text/csv',
    buffer: csv,
  });
  await expect(page.getByTestId('review-step')).toBeVisible();
  await page.evaluate(() => window.__pii.whenIdle());

  const expectCounts = async (n) => {
    if (n === 0) {
      await expect(page.getByTestId('status-blocked')).toBeHidden();
    } else {
      await expect(page.getByTestId('status-blocked')).toHaveText(
        n + ' item' + (n === 1 ? '' : 's') + ' ' + (n === 1 ? 'needs' : 'need') + ' you before you download'
      );
    }
    if (n < 2) {
      await expect(page.getByTestId('needs-you-progress')).toBeHidden();
    } else {
      await expect(page.getByTestId('needs-you-progress')).toHaveText('1 of ' + n);
    }
    await expect
      .poll(() => page.evaluate(() => window.__pii.canExport().mustDecide))
      .toBe(n);
  };

  const contextsSeen = [];
  const noteContext = async () => {
    const count = await page.getByTestId('needs-you-context').count();
    if (count > 0 && (await page.getByTestId('needs-you-context').isVisible())) {
      contextsSeen.push(await page.getByTestId('needs-you-context').innerText());
    }
  };

  await expect(page.getByTestId('status-blocked')).toHaveText(
    '2 items need you before you download'
  );
  await expect(page.getByTestId('needs-you-progress')).toHaveText('1 of 2');
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 1');
  await expect(page.getByTestId('needs-you-context').locator('mark')).toHaveText(
    '4111 1111 1111 1112'
  );
  await noteContext();
  await expectCounts(2);

  await page.getByTestId('go-to-decision').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('needs-you');

  await page.keyboard.press('c');
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 2');
  await expect(page.getByTestId('needs-you-context').locator('mark')).toHaveText(
    '5500 0000 0000 0005'
  );
  await page.evaluate(() => window.__pii.whenIdle());
  await noteContext();
  await expectCounts(1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('decide-change');

  await page.keyboard.press('k');
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-done')).toBeVisible();
  await expectCounts(0);
  expect(await page.evaluate(() => window.__pii.canExport().ok)).toBe(true);

  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('k');
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('needs-you-done')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.__pii.canExport().mustDecide))
      .toBe(0);
  }

  const output = await page.evaluate(() => window.__pii.output().text);
  expect(output).toContain('5500 0000 0000 0005');
  expect(output).not.toContain('4111 1111 1111 1112');

  expect(contextsSeen.filter((t) => t.includes('4111 1111 1111 1112')).length).toBe(1);
  expect(contextsSeen.filter((t) => t.includes('5500 0000 0000 0005')).length).toBe(1);

  expectClean(session);
  await session.context.close();
});

test('only the most recent change is undoable', async ({ browser }) => {
  const session = await openPage(browser);
  const { page } = session;
  await loadTickets(page);

  await page
    .locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-type-head"]')
    .click();
  await page
    .locator(
      '[data-testid="rail-type"][data-type="NAME"] [data-testid="treatment-opt"][data-value="mask"]'
    )
    .click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('toast-undo')).toBeVisible();

  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('toast-undo')).toBeHidden();
  await expect(page.getByTestId('decide-undo')).toBeVisible();
  const visibleUndos = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('[data-testid="decide-undo"], [data-testid="toast-undo"]')
    ).filter((el) => !el.hidden && el.offsetParent !== null).length
  );
  expect(visibleUndos).toBe(1);
  await expect(page.getByTestId('status-blocked')).toBeHidden();

  await page.getByTestId('decide-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-context')).toContainText('Row 13');
  await expect(page.getByTestId('status-blocked')).toBeVisible();
  expect(await page.evaluate(() => window.__pii.treatments().NAME)).toBe('mask');

  await page.getByTestId('decide-keep').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('decide-undo')).toBeVisible();
  await page.locator('[data-testid="hl"]').first().click();
  await page.getByTestId('det-ignore').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('decide-undo')).toHaveCount(0);
  await expect(page.getByTestId('toast-undo')).toBeVisible();

  expectClean(session);
  await session.context.close();
});

test('optional items walk in the same card and Leave the rest exits', async ({ browser }) => {
  const session = await openPage(browser);
  const { page } = session;
  await loadTickets(page);
  await page.getByTestId('decide-change').click();
  await page.evaluate(() => window.__pii.whenIdle());

  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"]')
  ).toContainText(
    "2 more could be personal details, like Dallas. They're left as they are unless you check them."
  );
  await expect(
    page.locator('[data-testid="needs-you"] [data-testid="optional-note"] .optional-value')
  ).toHaveText('Dallas');
  await expect(
    page.locator('[data-testid="preview-note"] [data-testid="optional-note"]')
  ).toHaveCount(0);
  await expect(page.getByTestId('check-optional')).toHaveText('Review these 2');
  await expect(page.getByTestId('check-optional')).toHaveClass(/btn-secondary/);

  await page.getByTestId('check-optional').click();
  await expect(page.getByTestId('needs-you-question')).toHaveText(
    "Optional: Is this a person's name?"
  );
  await expect(page.getByTestId('needs-you-context')).toContainText('Dallas');
  await expect(page.getByTestId('needs-you-skip')).toHaveText('Leave the rest');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        return el ? el.getAttribute('data-testid') : null;
      })
    )
    .toBe('decide-change');

  await page.keyboard.press('k');
  await expect(page.getByTestId('needs-you-context')).toContainText('Austin');
  await page.evaluate(() => window.__pii.whenIdle());

  await page.getByTestId('needs-you-skip').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('needs-you-done')).toBeVisible();
  await expect(page.getByTestId('optional-note')).toBeHidden();
  await expect(page.getByTestId('status-ready')).toBeVisible();
  await expect(page.getByTestId('download-clean')).toBeEnabled();

  expectClean(session);
  await session.context.close();
});

test('the card renders in light and dark themes', async ({ browser }) => {
  mkdirSync('.autodev/pipeline/visual-smoke', { recursive: true });
  for (const theme of ['light', 'dark']) {
    const session = await openPage(browser);
    const { page } = session;
    await loadTickets(page);
    if (theme === 'dark') {
      await setTheme(page, 'dark');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    }
    await expect(page.getByTestId('needs-you')).toBeVisible();
    await page.screenshot({
      path: `.autodev/pipeline/visual-smoke/UI-E21-card-${theme}.png`,
      fullPage: false,
    });
    expectClean(session);
    await session.context.close();
  }
});
