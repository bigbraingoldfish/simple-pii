import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser, { width, height, dark = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: dark ? 'dark' : 'light',
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const requests = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('request', (req) => requests.push(req.url()));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
}

test.describe('UI-E19 workspace layout', () => {
  test('every sample puts its first row on screen at three sizes in both themes', async ({ browser }) => {
    const samples = [
      { key: 'tickets', kind: 'csv' },
      { key: 'customers', kind: 'csv' },
      { key: 'email', kind: 'text' },
      { key: 'chats', kind: 'jsonl' },
    ];
    const sizes = [
      [1024, 768],
      [1280, 720],
      [1440, 900],
    ];
    for (const dark of [false, true]) {
      for (const [width, height] of sizes) {
        const { context, page, problems } = await openPage(browser, { width, height, dark });
        for (const sample of samples) {
          await loadSample(page, sample.key);
          await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'true');
          await expect(page.locator('#view-original')).toHaveCount(1);
          const isDoc = sample.kind === 'text' || sample.kind === 'jsonl';
          await expect(page.locator('#view-split')).toHaveCount(isDoc ? 1 : 0);
          const metrics = await page.evaluate((isDocKind) => {
            const scrollY = window.scrollY;
            let rect = null;
            if (!isDocKind) {
              const tr = document.querySelector('#grid tbody tr');
              if (tr) {
                const r = tr.getBoundingClientRect();
                rect = { top: r.top, bottom: r.bottom };
              }
            } else {
              const doc = document.getElementById('doc');
              if (doc) {
                const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
                let node = walker.nextNode();
                while (node && !node.nodeValue.trim()) node = walker.nextNode();
                if (node) {
                  const range = document.createRange();
                  range.setStart(node, 0);
                  range.setEnd(node, Math.min(1, node.nodeValue.length));
                  const r = range.getBoundingClientRect();
                  rect = { top: r.top, bottom: r.bottom };
                }
              }
            }
            return {
              scrollY,
              innerHeight: window.innerHeight,
              rect,
              fileList: document.querySelectorAll('#file-list').length,
              fileBar: document.querySelectorAll('#file-bar').length,
            };
          }, isDoc);
          expect(metrics.scrollY).toBe(0);
          expect(metrics.fileList).toBe(0);
          expect(metrics.fileBar).toBe(0);
          expect(metrics.rect).not.toBeNull();
          expect(metrics.rect.top).toBeGreaterThanOrEqual(0);
          expect(metrics.rect.bottom).toBeLessThanOrEqual(metrics.innerHeight);
        }
        problems();
        await context.close();
      }
    }
  });

  test('the file switcher names the file, lists files, and opens a menu', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1280, height: 720 });
    await loadSample(page, 'tickets');
    await expect(page.getByTestId('file-switcher-name')).toHaveText('support-tickets.csv');
    await expect(page.getByTestId('file-switcher-meta')).toHaveText('24 rows · 11 columns');

    await page.getByTestId('file-switcher').click();
    await expect(page.getByTestId('file-menu')).toBeVisible();
    await expect(page.getByTestId('file-item')).toHaveCount(1);
    await expect(page.getByTestId('file-remove')).toHaveCount(1);
    await expect(page.getByTestId('add-another')).toBeVisible();
    await expect(page.getByTestId('add-file')).toBeVisible();

    await page.getByTestId('add-another').click();
    await expect(page.getByTestId('add-step')).toBeVisible();
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
    expect(await page.evaluate(() => window.__pii.datasets().length)).toBe(1);

    await page.getByTestId('sample-customers').click();
    await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => window.__pii.whenIdle());

    await page.getByTestId('file-switcher').click();
    await expect(page.getByTestId('file-item')).toHaveCount(2);
    await page.getByTestId('file-item').nth(0).click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('file-switcher-name')).toHaveText('support-tickets.csv');
    expect(await page.evaluate(() => window.__pii.active())).toBe('f1');

    await page.getByTestId('file-switcher').click();
    await page.getByTestId('file-item').nth(1).getByTestId('file-remove').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('file-switcher').click();
    await expect(page.getByTestId('file-item')).toHaveCount(1);
    problems();
    await context.close();
  });

  test('file details expose kind, encoding, delimiter and header, and a delimiter change rescans', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1280, height: 720 });
    await page.evaluate(() => window.__pii.loadText('semi.csv', 'a;b\n1;2\n'));
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('review-step')).toBeVisible();

    const menu = page.getByTestId('file-menu');
    if ((await menu.count()) === 0 || !(await menu.isVisible())) {
      await page.getByTestId('file-switcher').click();
    }
    await page.locator('#file-details > summary').click();
    await expect(page.getByTestId('file-kind')).toHaveText(/CSV/i);
    await expect(page.getByTestId('file-encoding')).toHaveText('UTF-8');
    await expect(page.getByTestId('delimiter-select')).toHaveValue(';');
    await expect(page.getByTestId('header-toggle')).toBeVisible();

    await page.getByTestId('delimiter-select').selectOption(',');
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('file-switcher').click();
    await page.getByTestId('columns-open').click();
  await expect(page.locator('#columns-sheet [data-testid="column-row"]')).toHaveCount(1);
  await page.getByTestId('columns-sheet-close').click();
    await expect(page.getByTestId('delimiter-select')).toHaveValue(',');
    problems();
    await context.close();
  });

  test('the rail sits left of the preview and the summary opens it as a sheet', async ({ browser }) => {
    {
      const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
      await loadSample(page, 'tickets');
      await expect(page.getByTestId('rail')).toBeVisible();
      await expect(page.getByTestId('rail-summary')).toBeHidden();
      await expect(page.locator('#rail [data-testid="rail-people"]')).toBeVisible();
      await expect(page.locator('#rail [data-testid="rail-numbers"]')).toBeVisible();
      const rects = await page.evaluate(() => {
        const r = document.getElementById('rail').getBoundingClientRect();
        const p = document.getElementById('preview').getBoundingClientRect();
        return { rr: r.right, pl: p.left, rw: r.width };
      });
      expect(rects.rr).toBeLessThanOrEqual(rects.pl + 1);
      expect(rects.rw).toBeGreaterThanOrEqual(300);
      expect(rects.rw).toBeLessThanOrEqual(380);
      problems();
      await context.close();
    }
    {
      const { context, page, problems } = await openPage(browser, { width: 1920, height: 1080 });
      await loadSample(page, 'tickets');
      await expect(page.getByTestId('rail')).toBeVisible();
      const wide = await page.evaluate(() => {
        const r = document.getElementById('rail').getBoundingClientRect();
        const p = document.getElementById('preview').getBoundingClientRect();
        return { rr: r.right, pl: p.left, rw: r.width };
      });
      expect(Math.abs(wide.rw - 380)).toBeLessThanOrEqual(1);
      expect(wide.rr).toBeLessThanOrEqual(wide.pl + 1);
      problems();
      await context.close();
    }
    {
      const { context, page, problems } = await openPage(browser, { width: 1024, height: 768 });
      await loadSample(page, 'tickets');
      const rail = page.getByTestId('rail');
      await expect(rail).toBeHidden();
      const summary = page.getByTestId('rail-summary');
      await expect(summary).toBeVisible();
      await expect(summary).toHaveText('119 details found, 118 handled');

      await summary.click();
      await expect(rail).toBeVisible();
      await expect(summary).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('rail-backdrop')).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(rail).toBeHidden();
      await expect(summary).toBeFocused();

      await summary.click();
      await page.getByTestId('rail-backdrop').click({ position: { x: 20, y: 20 } });
      await expect(rail).toBeHidden();
      problems();
      await context.close();
    }
  });

  test('notes and the rows filter sit above the table inside the preview', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
    await loadSample(page, 'tickets');

    const order = await page.evaluate(() => {
      const preview = document.getElementById('preview');
      const note = document.getElementById('preview-note');
      const grid = document.getElementById('grid');
      const coverageLink = document.querySelector('[data-testid="coverage-link"]');
      const follows = (a, b) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return {
        noteInPreview: preview.contains(note),
        noteBeforeGrid: follows(note, grid),
        filterInNote: note.contains(document.getElementById('filter-changed')),
        coverageInPreview: preview.contains(coverageLink),
        coverageIsLastInNote:
          document.getElementById('preview-note-left').lastElementChild === coverageLink,
        viewFiltersInNote: note.contains(document.getElementById('view-filters')),
        columnInViewFilters: document
          .getElementById('view-filters')
          .contains(document.getElementById('column-filter')),
        coverageBeforeGrid:
          coverageLink.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top,
        hasCoverageNote: document.querySelectorAll(
          '#coverage-note, [data-testid="coverage-note"]'
        ).length,
        parentIds: ['file-warnings', 'language-warning', 'saved-choices-note'].map((id) => {
          const el = document.getElementById(id);
          return el && el.parentElement ? el.parentElement.id : null;
        }),
      };
    });
    expect(order.noteInPreview).toBe(true);
    expect(order.noteBeforeGrid).toBe(true);
    expect(order.filterInNote).toBe(true);
    expect(order.coverageInPreview).toBe(true);
    expect(order.coverageIsLastInNote).toBe(true);
    expect(order.viewFiltersInNote).toBe(true);
    expect(order.columnInViewFilters).toBe(true);
    expect(order.coverageBeforeGrid).toBe(true);
    expect(order.hasCoverageNote).toBe(0);
    expect(order.parentIds).toEqual(['preview', 'preview', 'preview']);

    await page.evaluate(() => window.__pii.loadText('header.csv', 'a,b\n'));
    await page.evaluate(() => window.__pii.whenIdle());
    if (await page.getByTestId('header-only-note').isHidden()) {
      const menu = page.getByTestId('file-menu');
      if ((await menu.count()) === 0 || !(await menu.isVisible())) {
        await page.getByTestId('file-switcher').click();
      }
      await page.locator('#file-details > summary').click();
      const toggle = page.getByTestId('header-toggle');
      if (!(await toggle.isChecked())) await toggle.check();
      await page.evaluate(() => window.__pii.whenIdle());
      await page.getByTestId('file-switcher').click();
    }
    await expect(page.getByTestId('header-only-note')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.getElementById('header-only-note').parentElement.id
      )
    ).toBe('preview');

    const cyrillic =
      'Это текст на русском языке, который содержит много личных данных и имён. '.repeat(6);
    await page.evaluate((text) => window.__pii.loadText('ru.txt', text), cyrillic);
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('language-warning')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.getElementById('language-warning').parentElement.id
      )
    ).toBe('preview');
    problems();
    await context.close();
  });

  test('Cleaned is the default view and Original brings the highlights back', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
    await loadSample(page, 'tickets');
    await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid="hl"][data-status="applied"]')).toHaveCount(0);
    expect(await page.locator('[data-testid="out"]').count()).toBeGreaterThan(0);

    await page.getByTestId('view-original').click();
    await expect(page.locator('[data-testid="hl"]')).toHaveCount(119);
    await page.getByTestId('view-clean').click();
    expect(await page.locator('[data-testid="out"]').count()).toBeGreaterThan(0);
    problems();
    await context.close();
  });
});
