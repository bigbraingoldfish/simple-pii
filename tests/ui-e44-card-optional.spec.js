// UI-E44 — optional items in the needs-you card: the "could be personal
// details" note and its Check button live in the card, with a bordered Undo.
import { test, expect } from '@playwright/test';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

async function activeTestId(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    return el ? el.getAttribute('data-testid') : null;
  });
}

test('the optional note lives in the card, muted, before deciding', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    const cardNote = page.locator('[data-testid="needs-you"] [data-testid="optional-note"]');
    await expect(cardNote).toHaveCount(1);
    await expect(cardNote).toBeVisible();
    await expect(cardNote).toContainText(
      'Also: 2 more could be personal details, like Dallas. You can check them after this.'
    );
    expect(await cardNote.getAttribute('class')).toContain('optional-note--muted');
    await expect(
      page.locator('[data-testid="preview-note"] [data-testid="optional-note"]')
    ).toHaveCount(0);
    await expect(page.getByTestId('check-optional')).toHaveCount(0);

    const colours = await page.evaluate(() => {
      const resolve = (name) => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        probe.style.color = 'var(' + name + ')';
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      };
      const note = document.querySelector('[data-testid="needs-you"] [data-testid="optional-note"]');
      return { color: getComputedStyle(note).color, muted: resolve('--muted') };
    });
    expect(colours.color).toBe(colours.muted);
    problems();
  } finally {
    await context.close();
  }
});

test('after deciding: full note, bordered button and Undo in both themes', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('needs-you-done')).toHaveText('All decided. Your file is ready.');
    const cardNote = page.locator('[data-testid="needs-you"] [data-testid="optional-note"]');
    await expect(cardNote).toHaveCount(1);
    await expect(cardNote).toContainText(
      "2 more could be personal details, like Dallas. They're left as they are unless you check them."
    );
    expect(await cardNote.getAttribute('class')).toContain('optional-note--full');
    const checkBtn = page.getByTestId('check-optional');
    await expect(checkBtn).toHaveText('Check 2 like this');
    await expect(checkBtn).toHaveClass(/btn-secondary/);
    await expect(checkBtn).toHaveClass(/btn-sm/);

    for (const theme of ['light', 'dark']) {
      await setTheme(page, theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const borderInfo = await page.evaluate(() => {
        const card = document.querySelector('[data-testid="needs-you"]');
        const bg = getComputedStyle(card).backgroundColor;
        const read = (testid) => {
          const el = document.querySelector(
            '[data-testid="needs-you"] [data-testid="' + testid + '"]'
          );
          if (!el) return null;
          const rect = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            visible: rect.width > 0 && rect.height > 0,
            borderWidth: parseFloat(cs.borderTopWidth),
            borderColor: cs.borderTopColor,
          };
        };
        return { bg, check: read('check-optional'), undo: read('decide-undo') };
      });
      expect(borderInfo.check, 'check-optional in ' + theme).not.toBeNull();
      expect(borderInfo.check.visible).toBe(true);
      expect(borderInfo.check.borderWidth).toBeGreaterThanOrEqual(1);
      expect(borderInfo.check.borderColor).not.toBe(borderInfo.bg);
      expect(borderInfo.undo, 'decide-undo in ' + theme).not.toBeNull();
      expect(borderInfo.undo.visible).toBe(true);
      expect(borderInfo.undo.borderWidth).toBeGreaterThanOrEqual(1);
      expect(borderInfo.undo.borderColor).not.toBe(borderInfo.bg);
    }
    problems();
  } finally {
    await context.close();
  }
});

test('Check 2 like this starts the optional walk and the note goes', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadTickets(page);
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('check-optional').click();
    await expect(page.getByTestId('needs-you-context')).toContainText('Dallas');
    await expect.poll(() => activeTestId(page)).toBe('decide-change');
    await page.keyboard.press('k');
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('needs-you-context')).toContainText('Austin');
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('optional-note')).toHaveCount(0);
    await expect(page.getByTestId('check-optional')).toHaveCount(0);
    await expect(page.getByTestId('needs-you-done')).toBeVisible();
    problems();
  } finally {
    await context.close();
  }
});

test('a file with only optional items still shows the card', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await page.evaluate(() => window.__pii.loadText('note.txt', 'Meet me in Dallas tomorrow.\n'));
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('needs-you')).toBeVisible();
    await expect(page.getByTestId('needs-you-done')).toHaveText(
      'Nothing needs you. Your file is ready.'
    );
    const cardNote = page.locator('[data-testid="needs-you"] [data-testid="optional-note"]');
    await expect(cardNote).toContainText(
      "1 more could be personal details, like Dallas. They're left as they are unless you check them."
    );
    await expect(page.getByTestId('check-optional')).toHaveText('Check 1 like this');
    await expect(
      page.locator('[data-testid="preview-note"] [data-testid="optional-note"]')
    ).toHaveCount(0);
    problems();
  } finally {
    await context.close();
  }
});
