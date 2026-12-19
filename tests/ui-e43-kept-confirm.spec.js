// UI-E43 — confirm before sending real values: kept-as-written values open a
// dialog that names them before Download or Copy goes ahead, asked on every
// export.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, { width = 1440, height = 900 } = {}) {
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

async function expectNoDownload(page, action, timeout = 1000) {
  const downloadPromise = page.waitForEvent('download', { timeout }).then(
    (dl) => ({ ok: true, dl }),
    () => ({ ok: false })
  );
  await action();
  const result = await downloadPromise;
  expect(result.ok, 'no download should have started').toBe(false);
}

test('kept values are confirmed before download and copy, on every export', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  try {
    // 1. No kept values: plain download, no dialog.
    await loadSample(page, 'customers');
    const downloadPromise1 = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    const dl1 = await downloadPromise1;
    expect(dl1.suggestedFilename()).toBe('customer-list-clean.csv');
    await expect(page.getByTestId('kept-confirm')).toBeHidden();

    // 2. Keeping ADDRESS opens the dialog instead of downloading.
    await page.evaluate(async () => {
      await window.__pii.setTreatment('ADDRESS', 'keep');
      await window.__pii.whenIdle();
    });
    await expectNoDownload(page, async () => {
      await page.getByTestId('download-clean').click();
    });
    const dialog = page.getByTestId('kept-confirm');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 12 details as written?'
    );
    const items = page.getByTestId('kept-confirm-item');
    await expect(items).toHaveCount(1);
    const itemText = (await items.first().textContent()).trim();
    expect(itemText.startsWith('Street address (12)')).toBe(true);
    expect(itemText).toContain('12 Lake Shore Drive');
    expect(itemText.endsWith('and 9 more')).toBe(true);
    expect(
      await page.evaluate(() => document.activeElement && document.activeElement.id)
    ).toBe('kept-confirm-cancel');

    // Focus stays inside the three dialog buttons.
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Tab');
      const activeId = await page.evaluate(() => document.activeElement && document.activeElement.id);
      expect(['kept-confirm-go', 'kept-confirm-review', 'kept-confirm-cancel']).toContain(activeId);
      expect(await page.evaluate(() => document.getElementById('kept-confirm').contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(
      await page.evaluate(() => document.getElementById('kept-confirm').contains(document.activeElement))
    ).toBe(true);

    // 3. Escape closes without downloading and restores focus.
    await expectNoDownload(page, async () => {
      await page.keyboard.press('Escape');
    });
    await expect(dialog).toBeHidden();
    expect(
      await page.evaluate(() => document.activeElement && document.activeElement.id)
    ).toBe('download-clean');

    // 4. Go downloads the cleaned file.
    await page.getByTestId('download-clean').click();
    await expect(dialog).toBeVisible();
    const downloadPromise2 = page.waitForEvent('download');
    await page.getByTestId('kept-confirm-go').click();
    const dl2 = await downloadPromise2;
    await expect(dialog).toBeHidden();
    expect(dl2.suggestedFilename()).toBe('customer-list-clean.csv');
    const filePath = await dl2.path();
    const fileText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const outText = await page.evaluate(() => window.__pii.output().text);
    expect(fileText).toBe(outText);

    // 5. Asked again on the next download: a third press opens the dialog
    // again, and confirming delivers the file.
    await page.getByTestId('download-clean').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 12 details as written?'
    );
    const downloadPromise3 = page.waitForEvent('download');
    await page.getByTestId('kept-confirm-go').click();
    const dl3 = await downloadPromise3;
    expect(dl3.suggestedFilename()).toBe('customer-list-clean.csv');
    await expect(dialog).toBeHidden();
    await page.getByTestId('done-back').click();
    await expect(page.getByTestId('review-step')).toBeVisible();

    // 6. Mark one Person name not sensitive, copy opens the dialog again.
    await page.evaluate(async () => {
      const name = window.__pii.detections().find((d) => d.type === 'NAME' && d.status !== 'ignored');
      await window.__pii.decide(name.id, 'ignore');
      await window.__pii.whenIdle();
    });
    await page.getByTestId('copy-clean').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 13 details as written?'
    );
    const items2 = page.getByTestId('kept-confirm-item');
    await expect(items2).toHaveCount(2);
    await expect(items2.nth(0)).toContainText('Street address (12)');
    await expect(items2.nth(1)).toContainText('Person name (1)');
    await expect(page.getByTestId('kept-confirm-go')).toHaveText('Copy anyway');
    await page.getByTestId('kept-confirm-review').click();
    await expect(dialog).toBeHidden();
    const keptList = page.getByTestId('kept-list');
    await expect(keptList).toBeVisible();
    await expect(keptList.getByTestId('kept-list-item')).toHaveCount(2);
    expect(
      await page.evaluate(() => document.activeElement && document.activeElement.id)
    ).toBe('copy-clean');

    problems();
  } finally {
    await context.close();
  }
});

test('must-decide items still block before the kept dialog', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  try {
    await loadSample(page, 'tickets');
    await page.evaluate(async () => {
      await window.__pii.setTreatment('NAME', 'keep');
      await window.__pii.whenIdle();
    });
    const gate = await page.evaluate(() => window.__pii.canExport());
    expect(gate.ok).toBe(false);
    expect(gate.mustDecide).toBeGreaterThan(0);
    await expect(page.getByTestId('download-clean')).toBeDisabled();
    await expect(page.getByTestId('kept-confirm')).toBeHidden();
    await expect(page.getByTestId('status-blocked')).toBeVisible();
    problems();
  } finally {
    await context.close();
  }
});

test('the dialog fits the phone viewport and names kept values in dark too', async ({
  browser,
}) => {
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
    const box = await page.locator('#kept-confirm .dialog').boundingBox();
    expect(box).not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(844 + 0.5);
    const dims = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(dims.sw).toBe(dims.iw);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await setTheme(page, 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('#mobile-bar [data-testid="download-clean"]').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('kept-confirm-title')).toHaveText(
      'Send 12 details as written?'
    );
    const firstItem = page.getByTestId('kept-confirm-item').first();
    expect((await firstItem.textContent()).trim().startsWith('Street address (12)')).toBe(true);
    await expect(page.getByTestId('kept-confirm-go')).toHaveText('Download anyway');
    const colors = await page.evaluate(() => {
      const resolve = (name) => {
        const probe = document.createElement('span');
        document.body.appendChild(probe);
        probe.style.color = 'var(' + name + ')';
        const value = getComputedStyle(probe).color;
        probe.remove();
        return value;
      };
      const dlg = document.querySelector('#kept-confirm .dialog');
      const cs = getComputedStyle(dlg);
      return {
        bg: cs.backgroundColor,
        color: cs.color,
        surface: resolve('--surface'),
        ink: resolve('--ink'),
        theme: document.documentElement.dataset.theme,
      };
    });
    expect(colors.theme).toBe('dark');
    expect(colors.bg).toBe(colors.surface);
    expect(colors.color).toBe(colors.ink);
    problems();
  } finally {
    await context.close();
  }
});
