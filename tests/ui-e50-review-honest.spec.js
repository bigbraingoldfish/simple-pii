// UI-E50 — honest optional review: the optional walk looks optional and asks
// yes or no, No answers aren't kept risk, the popover shows the value, and the
// context quote shows other values cleaned.
import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport });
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

async function loadTickets(page) {
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
  });
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function resolveTokens(page, names) {
  return page.evaluate((list) => {
    const out = {};
    for (const name of list) {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      probe.style.color = 'var(' + name + ')';
      out[name] = getComputedStyle(probe).color;
      probe.remove();
    }
    return out;
  }, names);
}

test('the required card keeps its labels and the optional walk looks optional', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await expect(page.getByTestId('decide-change')).toHaveText('Mask it');
    await expect(page.getByTestId('decide-keep')).toHaveText('Keep it');
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('check-optional')).toHaveText('Review these 2');

    await page.getByTestId('check-optional').click();
    const card = page.getByTestId('needs-you');
    await expect(card).toContainText('Optional: ');
    expect(await card.getAttribute('class')).toContain('is-optional');
    await expect(page.getByTestId('needs-you-question')).toHaveText(
      "Optional: Is this a person's name?"
    );
    await expect(page.getByTestId('needs-you-progress')).toHaveText('1 of 2');
    await expect(page.getByTestId('decide-change')).toHaveText('Yes, replace it');
    await expect(page.getByTestId('decide-keep')).toHaveText('No, leave it');
    await expect(page.getByTestId('decide-undo')).toHaveText('Undo last answer');

    const tokens = await resolveTokens(page, ['--surface', '--edge', '--ink']);
    const style = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="needs-you"]');
      const cs = getComputedStyle(el);
      return {
        bg: cs.backgroundColor,
        border: cs.borderTopColor,
        heading: getComputedStyle(
          document.querySelector('[data-testid="needs-you-question"]')
        ).color,
      };
    });
    expect(style.bg).toBe(tokens['--surface']);
    expect(style.border).toBe(tokens['--edge']);
    expect(style.heading).toBe(tokens['--ink']);
    problems();
  } finally {
    await context.close();
  }
});

test('the context quote shows other values cleaned', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('check-optional').click();
    const contextEl = page.getByTestId('needs-you-context');
    await expect(contextEl).toContainText('Dallas');
    await expect(contextEl).toContainText('[PIN REMOVED]');
    await expect(contextEl).toContainText('**** **** **** 4455');
    expect(await contextEl.textContent()).not.toContain('8812');
    await expect(contextEl.locator('mark')).toHaveText('Dallas');
    problems();
  } finally {
    await context.close();
  }
});

test('optional No answers are not counted as kept risk', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('check-optional').click();
    await expect(page.getByTestId('needs-you-context')).toContainText('Dallas');

    await page.getByTestId('decide-keep').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('needs-you-progress')).toHaveText('2 of 2');
    await expect(page.getByTestId('needs-you-context')).toContainText('Austin');

    await page.getByTestId('decide-keep').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('needs-you-done')).toBeVisible();

    await expect(page.getByTestId('kept-summary')).toHaveCount(0);
    await expect(page.getByTestId('rail-kept')).toHaveCount(0);
    const nameRow = page.locator('[data-testid="rail-type"][data-type="NAME"]');
    const nameCount = nameRow.locator('[data-testid="rail-count"]');
    await expect(nameCount).toHaveText('62 found');
    await expect(nameCount.locator('.rail-count-kept')).toHaveCount(0);
    expect(
      await page.evaluate(async () => (await window.__pii.summary()).keptByYou)
    ).toBe(2);

    const dl = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    await expect(page.getByTestId('kept-confirm')).toHaveCount(0);
    await dl;
    problems();
  } finally {
    await context.close();
  }
});

test('the popover shows the value and clearer buttons', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('view-original').click();
    await page
      .locator('#grid [data-testid="hl"]')
      .filter({ hasText: /^Sam Rivera$/ })
      .first()
      .click();
    await expect(page.getByTestId('det-popover')).toBeVisible();
    await expect(page.getByTestId('det-original')).toHaveText('Sam Rivera → [NAME_3]');
    await expect(page.getByTestId('det-ignore')).toHaveText('Leave just this one');
    await expect(page.getByTestId('det-ignore-all')).toHaveText('Leave all 12 in this tab');
    await page.getByTestId('det-close').click();
    await expect(page.getByTestId('det-popover')).toHaveCount(0);

    const nearMiss = page.locator(
      '[data-testid="hl"][data-type="CARD_NUMBER"][data-status="pending"]'
    );
    await expect(nearMiss).toHaveCount(1);
    await nearMiss.click();
    await expect(page.getByTestId('det-popover')).toBeVisible();
    await expect(page.getByTestId('det-ignore')).toHaveText('Not a real card or bank number');
    await page.getByTestId('det-close').click();
    problems();
  } finally {
    await context.close();
  }
});

test('the optional note is one block at phone width', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
  try {
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    const note = page.getByTestId('optional-note');
    await expect(note).toBeVisible();
    const info = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="optional-note"]');
      return { display: getComputedStyle(el).display, text: el.textContent };
    });
    expect(info.display).toBe('block');
    expect(info.text).toContain("Dallas. They're");
    expect(info.text).not.toMatch(/ \./);
    problems();
  } finally {
    await context.close();
  }
});
