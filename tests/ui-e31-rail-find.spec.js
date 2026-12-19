// UI-E31: every rail row selects its type, filters the table to the rows that
// hold it, and outlines its values; Show all rows, the same row, Escape in the
// rail or preview, and a file switch clear it.
import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

function fmt(n) {
  return Number(n).toLocaleString('en-US');
}

async function openPage(browser, { width = 1440, height = 900, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  const problems = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
}

async function showView(page, view) {
  await page.locator('[data-testid="view-' + view + '"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
}

async function resolvedColor(page, token) {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + name + ')';
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, token);
}

function railSelector(type) {
  return (
    '[data-testid="rail-type-head"][data-type="' +
    type +
    '"], [data-testid="rail-chip"][data-type="' +
    type +
    '"]'
  );
}

async function distinctRows(page, type) {
  return page.evaluate((t) => {
    const set = new Set();
    for (const d of window.__pii.detections()) {
      if (d.type === t && typeof d.row === 'number') set.add(d.row);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, type);
}

// Every row number shown in the table, across all pages.
async function collectRows(page) {
  const seen = [];
  for (;;) {
    const nums = await page
      .locator('#grid tbody tr')
      .evaluateAll((els) => els.map((el) => Number(el.dataset.row)));
    seen.push(...nums);
    const next = page.getByTestId('page-next');
    if ((await next.count()) === 0 || (await next.isDisabled())) break;
    await next.click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  return seen.sort((a, b) => a - b);
}

async function highlightStyles(page) {
  return page.locator('#grid [data-testid="hl"], #grid [data-testid="out"]').evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return {
        type: el.dataset.type,
        typeHit: el.classList.contains('type-hit'),
        style: s.outlineStyle,
        boxShadow: s.boxShadow,
        radius: s.borderTopLeftRadius,
        break: s.boxDecorationBreak || s.webkitBoxDecorationBreak,
      };
    })
  );
}

function checkOutline(hits, type, ink, { expectHits = true } = {}) {
  const mine = hits.filter((h) => h.type === type);
  if (expectHits) expect(mine.length).toBeGreaterThan(0);
  for (const hit of mine) {
    expect(hit.typeHit, 'type-hit class for ' + type).toBe(true);
    expect(hit.style, 'outline style for ' + type).toBe('none');
    expect(hit.radius, 'radius for ' + type).toBe('3px');
    expect(hit.boxShadow, 'box shadow for ' + type).toMatch(/0px 0px 0px 2px/);
    expect(hit.boxShadow, 'box shadow ink for ' + type).toContain(ink);
    expect(hit.break, 'box decoration break for ' + type).toBe('clone');
  }
  for (const hit of hits.filter((h) => h.type !== type)) {
    expect(hit.style, 'no outline for ' + hit.type).toBe('none');
    expect(hit.boxShadow, 'no box shadow for ' + hit.type).toBe('none');
  }
}

test.describe('UI-E31 find what you click in the rail', () => {
  test('every rail row filters its rows and outlines its values', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    const ink = await resolvedColor(page, '--ink');
    const expectedSizes = { PHONE: 8, CARD_NUMBER: 2, SECRET: 3 };
    const rail = page.locator('[data-testid="rail-type-head"], [data-testid="rail-chip"]');
    const rowCount = await rail.count();
    expect(await page.locator('[data-testid="rail-type-head"]').count()).toBe(6);
    expect(await page.locator('[data-testid="rail-chip"]').count()).toBe(11);
    expect(rowCount).toBe(17);

    for (const view of ['clean', 'original']) {
      await showView(page, view);
      for (let i = 0; i < rowCount; i += 1) {
        const handle = rail.nth(i);
        const type = await handle.getAttribute('data-type');
        const label = (await handle.locator('.rail-label').textContent()).trim();
        await handle.click();
        await expect(page.locator(railSelector(type))).toHaveAttribute('aria-pressed', 'true');

        const expected = await distinctRows(page, type);
        if (expectedSizes[type] != null) {
          expect(expected.length, 'distinct rows for ' + type).toBe(expectedSizes[type]);
        }
        const unit = expected.length === 1 ? 'row' : 'rows';
        await expect(page.getByTestId('type-filter')).toHaveText(
          'Showing ' + fmt(expected.length) + ' ' + unit + ' with ' + label
        );

        // Only the rows that hold this type are shown, and each one holds it.
        const shown = await collectRows(page);
        expect(shown, 'filtered rows for ' + type).toEqual(expected);
        const rowsWithoutType = await page.evaluate((t) => {
          return Array.from(document.querySelectorAll('#grid tbody tr')).filter(
            (tr) => !tr.querySelector('[data-testid="hl"][data-type="' + t + '"], [data-testid="out"][data-type="' + t + '"]')
          ).length;
        }, type);
        expect(rowsWithoutType, 'rows without ' + type).toBe(0);

        // Values of this type carry a 2 px --ink outline; nothing else does.
        checkOutline(await highlightStyles(page), type, ink);

        await page.getByTestId('type-filter-clear').click();
        await page.evaluate(() => window.__pii.whenIdle());
        await expect(page.getByTestId('type-filter')).toHaveCount(0);
        await expect(page.locator('#grid tbody tr')).toHaveCount(24);
      }
    }

    await showView(page, 'clean');
    problems();
    await context.close();
  });

  test('a one-treatment type selects and filters only while Card number offers its control', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');

    const secret = page.locator('[data-testid="rail-chip"][data-type="SECRET"]');
    await secret.click();
    await expect(secret).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('type-filter')).toHaveText(
      'Showing 3 rows with Password or secret key'
    );
    const secretRows = await distinctRows(page, 'SECRET');
    expect(secretRows.length).toBe(3);
    expect(await collectRows(page)).toEqual(secretRows);
    await expect(
      page.locator('#rail [data-testid="treatment-seg"][data-type="SECRET"]')
    ).toHaveCount(0);
    await expect(page.locator('#rail-numbers [data-testid="rail-type"]')).toHaveCount(0);
    await expect(page.locator('.rail-chip.is-static')).toHaveCount(0);

    const card = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(secret).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('type-filter')).toHaveText('Showing 2 rows with Card number');
    const cardSeg = page.locator('#rail [data-testid="treatment-seg"][data-type="CARD_NUMBER"]');
    await expect(cardSeg.locator('[data-testid="treatment-name"]')).toHaveText(['Mask', 'Remove']);
    expect(await collectRows(page)).toEqual(await distinctRows(page, 'CARD_NUMBER'));

    await page.getByTestId('type-filter-clear').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    await expect(page.locator('#grid tbody tr')).toHaveCount(24);

    problems();
    await context.close();
  });

  test('clearing: same row, Show all rows, Escape in rail and preview, file switch', async ({
    browser,
  }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    const nameHead = page.locator('[data-testid="rail-type-head"][data-type="NAME"]');

    // The same row again toggles the filter off.
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(0);

    // Show all rows.
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);
    await page.getByTestId('type-filter-clear').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);

    // Escape with focus in the rail.
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);
    await nameHead.focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('type-filter')).toHaveCount(0);

    // Escape with focus in the preview.
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);
    await page.locator('#grid').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('type-filter')).toHaveCount(0);

    // A file switch.
    await nameHead.click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);
    await loadSample(page, 'customers');
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    await expect(page.locator('#grid tbody tr')).toHaveCount(12);
    await expect(page.getByTestId('page-info')).toContainText('of 12');

    problems();
    await context.close();
  });

  test('Escape with the popover open closes only the popover', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await showView(page, 'original');
    await page.locator('[data-testid="rail-type-head"][data-type="NAME"]').click();
    await expect(page.getByTestId('type-filter')).toHaveCount(1);

    const mark = page.locator('#grid [data-testid="hl"][data-type="NAME"]').first();
    await mark.click();
    await expect(page.getByTestId('det-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('det-popover')).toHaveCount(0);
    await expect(page.getByTestId('type-filter')).toHaveCount(1);

    await page.getByTestId('type-filter-clear').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);

    problems();
    await context.close();
  });

  test('the row switch clears the type and the pager follows', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    await page.locator('[data-testid="rail-type-head"][data-type="PHONE"]').click();
    await expect(page.getByTestId('type-filter')).toHaveText('Showing 8 rows with Phone number');

    const changedRows = await page.evaluate(() => {
      const T = window.__pii.treatments();
      const dets = window.__pii.detections();
      const changed = new Set();
      for (const d of dets) {
        if (typeof d.row !== 'number') continue;
        if (d.status === 'applied' && T[d.type] !== 'keep') changed.add(d.row);
      }
      return Array.from(changed).sort((a, b) => a - b);
    });
    expect(changedRows.length).toBeGreaterThan(0);

    // Rows with personal details clears the type and shows the changed rows.
    await page.getByTestId('rows-changed').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    await expect(page.locator('[data-testid="type-filter-clear"]')).toHaveCount(0);
    await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'true');
    expect(await collectRows(page)).toEqual(changedRows);
    expect((await page.getByTestId('page-info').textContent()).endsWith('of ' + fmt(changedRows.length))).toBe(true);

    await page.getByTestId('rows-all').click();
    await page.evaluate(() => window.__pii.whenIdle());
    expect(await collectRows(page)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'true');

    // A file with one undecided and one decided card number: the changed-rows
    // filter clears the type and leaves the one row that is actually changed.
    await page.evaluate(async (text) => {
      await window.__pii.loadText('find.csv', text);
      await window.__pii.whenIdle();
    }, 'note\ncard 4111 1111 1111 1112 charged\ncard 4111 1111 1111 1111 charged\n');
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    await page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]').click();
    await expect(page.getByTestId('type-filter')).toHaveText('Showing 2 rows with Card number');
    await page.getByTestId('rows-changed').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    expect(await collectRows(page)).toEqual([2]);
    expect((await page.getByTestId('page-info').textContent()).endsWith('of 1')).toBe(true);
    await page.getByTestId('rows-all').click();
    await page.evaluate(() => window.__pii.whenIdle());
    expect(await collectRows(page)).toEqual([1, 2]);

    // Selecting a type again and clearing it from the row switch shows all rows.
    await page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]').click();
    await expect(page.getByTestId('type-filter')).toHaveText('Showing 2 rows with Card number');
    await page.locator('#filter-changed [data-testid="type-filter-clear"]').click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.getByTestId('type-filter')).toHaveCount(0);
    expect(await collectRows(page)).toEqual([1, 2]);

    problems();
    await context.close();
  });

  test('selecting another type replaces the selection and closes the sheet below 1180 px', async ({
    browser,
  }) => {
    const wide = await openPage(browser);
    await loadSample(wide.page, 'tickets');
    const nameHead = wide.page.locator('[data-testid="rail-type-head"][data-type="NAME"]');
    const emailHead = wide.page.locator('[data-testid="rail-type-head"][data-type="EMAIL"]');
    await nameHead.click();
    await emailHead.click();
    await expect(nameHead).toHaveAttribute('aria-pressed', 'false');
    await expect(emailHead).toHaveAttribute('aria-pressed', 'true');
    await expect(wide.page.getByTestId('type-filter')).toHaveCount(1);
    await expect(wide.page.getByTestId('type-filter')).toHaveText(/with Email address$/);
    wide.problems();
    await wide.context.close();

    const narrow = await openPage(browser, { width: 1024, height: 900 });
    await loadSample(narrow.page, 'tickets');
    const rail = narrow.page.locator('#rail');
    await expect(rail).not.toHaveClass(/is-open/);
    await narrow.page.getByTestId('rail-summary').click();
    await expect(rail).toHaveClass(/is-open/);
    await narrow.page.locator('[data-testid="rail-chip"][data-type="SECRET"]').click();
    await expect(rail).toHaveClass(/is-open/);
    await expect(narrow.page.getByTestId('rail-show-rows')).toBeVisible();
    await expect(narrow.page.getByTestId('rail-show-rows')).toHaveText('Show these rows');
    await narrow.page.getByTestId('rail-show-rows').click();
    await expect(rail).not.toHaveClass(/is-open/);
    await expect(narrow.page.getByTestId('type-filter')).toBeVisible();
    await expect(narrow.page.getByTestId('type-filter')).toHaveText(
      'Showing 3 rows with Password or secret key'
    );
    await expect(narrow.page.locator('#grid tbody tr')).toHaveCount(3);
    narrow.problems();
    await narrow.context.close();
  });

  test('rail tools are secondary buttons with icons', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadSample(page, 'tickets');
    for (const [id, text] of [
      ['term-open', 'Add a word to always remove'],
      ['columns-open', 'Column settings'],
    ]) {
      const btn = page.getByTestId(id);
      const cls = (await btn.getAttribute('class')) || '';
      expect(cls.split(/\s+/)).toContain('btn-secondary');
      expect(cls.split(/\s+/)).toContain('btn-sm');
      await expect(btn.locator('svg[aria-hidden="true"]')).toHaveCount(1);
      await expect(btn).toHaveText(text);
    }
    problems();
    await context.close();
  });

  test('the selected row and its outline hold in light and dark themes', async ({ browser }) => {
    for (const scheme of ['light', 'dark']) {
      const { context, page, problems } = await openPage(browser, { colorScheme: scheme });
      await loadSample(page, 'tickets');
      const ink = await resolvedColor(page, '--ink');
      const raised = await resolvedColor(page, '--raised');
      const edge = await page.evaluate(() => {
        const probe = document.createElement('span');
        probe.style.borderColor = 'var(--edge)';
        probe.style.display = 'none';
        document.body.appendChild(probe);
        const value = getComputedStyle(probe).borderTopColor;
        probe.remove();
        return value;
      });

      const card = page.locator('[data-testid="rail-chip"][data-type="CARD_NUMBER"]');
      await card.click();
      await expect(card).toHaveAttribute('aria-pressed', 'true');
      const style = await card.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          bg: s.backgroundColor,
          border: s.borderTopColor,
          width: s.borderTopWidth,
          radius: s.borderTopLeftRadius,
          padding: s.padding,
          font: s.fontSize,
        };
      });
      expect(style.bg).toBe(raised);
      expect(style.border).toBe(edge);
      expect(style.width).toBe('1px');
      expect(style.radius).toBe('8px');
      expect(style.padding).toBe('6px 8px');
      expect(style.font).toBe('13px');

      // The people rows share the same row style.
      const head = page.locator('[data-testid="rail-type-head"][data-type="NAME"]');
      const headStyle = await head.evaluate((el) => {
        const s = getComputedStyle(el);
        return { radius: s.borderTopLeftRadius, padding: s.padding, font: s.fontSize };
      });
      expect(headStyle).toEqual({ radius: style.radius, padding: style.padding, font: style.font });

      for (const view of ['clean', 'original']) {
        await showView(page, view);
        checkOutline(await highlightStyles(page), 'CARD_NUMBER', ink);
      }
      await showView(page, 'clean');

      problems();
      await context.close();
    }
  });
});
