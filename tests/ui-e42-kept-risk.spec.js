// UI-E42 — kept means risk: kept-as-written values are marked in red in the
// table and document views, flagged in the rail without showing real values,
// counted beside Download, and named when copying.
import { test, expect } from '@playwright/test';
import { setTheme, confirmKept } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const STREETS = [
  'Lake Shore Drive',
  'Mission Street',
  'Bedford Avenue',
  'Congress Avenue',
  'Pine Street',
  'Beacon Street',
  'Glenarm Place',
  'Brickell Avenue',
  'Woodward Avenue',
  'Broadway',
  'SW 4th Avenue',
  'Marilla Street',
];

async function openPage(browser, { width = 1440, height = 900, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme,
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

async function loadCustomers(page) {
  await page.evaluate(async () => {
    await window.__pii.loadSample('customers');
    await window.__pii.whenIdle();
  });
}

async function showView(page, view) {
  await page.getByTestId(view === 'original' ? 'view-original' : 'view-clean').click();
  await page.evaluate(() => window.__pii.whenIdle());
}

async function attnColor(page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.color = 'var(--attn)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}

async function gridKeptStyles(page, type) {
  return page.evaluate((type) => {
    return Array.from(
      document.querySelectorAll('#grid [data-testid="hl"][data-type="' + type + '"]')
    ).map((el) => {
      const cs = getComputedStyle(el);
      return {
        status: el.getAttribute('data-status'),
        line: cs.textDecorationLine,
        style: cs.textDecorationStyle,
        thickness: cs.textDecorationThickness,
        color: cs.textDecorationColor,
        title: el.getAttribute('title'),
      };
    });
  }, type);
}

function expectKeptGrid(items, attn, label) {
  expect(items.length, label + ' count').toBeGreaterThanOrEqual(12);
  for (const it of items) {
    expect(it.status, label + ' status').toBe('kept');
    expect(it.line, label + ' decoration line').toBe('underline');
    expect(it.style, label + ' decoration style').toBe('dotted');
    expect(it.thickness, label + ' decoration thickness').toBe('2px');
    expect(it.color, label + ' decoration color').toBe(attn);
    expect(it.title, label + ' title').toBe('Street address, kept as written');
  }
}

test('kept means risk in light', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadCustomers(page);
  await page.evaluate(async () => {
    await window.__pii.setTreatment('ADDRESS', 'keep');
    await window.__pii.whenIdle();
  });
  const attn = await attnColor(page);

  for (const view of ['clean', 'original']) {
    await showView(page, view);
    expectKeptGrid(await gridKeptStyles(page, 'ADDRESS'), attn, view);

    // A changed chip in the clean view keeps no underline.
    if (view === 'clean') {
      const outLine = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="out"]');
        return el ? getComputedStyle(el).textDecorationLine : null;
      });
      expect(outLine).toBe('none');
    }
  }

  // Legend wording and swatch.
  const legend = await page.evaluate(() => {
    const items = Array.from(
      document.querySelectorAll('#color-legend .legend-item .legend-word')
    ).map((el) => el.textContent.trim());
    const kept = document.querySelector('#color-legend .legend-kept');
    const cs = getComputedStyle(kept);
    return {
      items,
      style: cs.borderBottomStyle,
      width: cs.borderBottomWidth,
      color: cs.borderBottomColor,
      bg: cs.backgroundColor,
    };
  });
  expect(legend.items).toEqual(['Changed', 'Needs a look', 'Kept as written']);
  expect(legend.style).toBe('dotted');
  expect(legend.width).toBe('2px');
  expect(legend.color).toBe(attn);
  expect(legend.bg).toBe('rgba(0, 0, 0, 0)');

  // Rail row: kept badge, no example, no real street text, red kept count.
  const rail = await page.evaluate((streets) => {
    const row = document.querySelector('[data-testid="rail-type"][data-type="ADDRESS"]');
    const kept = row.querySelector('[data-testid="rail-kept"]');
    const count = row.querySelector('[data-testid="rail-count"]');
    const keptCount = row.querySelector('.rail-count-kept');
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.color = 'var(--attn)';
    const attn = getComputedStyle(probe).color;
    probe.remove();
    return {
      text: row.textContent,
      keptText: kept ? kept.textContent.trim() : null,
      examples: row.querySelectorAll('[data-testid="rail-example"]').length,
      count: count ? count.textContent : null,
      keptCountColor: keptCount ? getComputedStyle(keptCount).color : null,
      keptColor: kept ? getComputedStyle(kept).color : null,
      hasStreet: streets.some((s) => row.textContent.includes(s)),
      attn,
    };
  }, STREETS);
  expect(rail.keptText).toBe('kept as written');
  expect(rail.examples).toBe(0);
  expect(rail.hasStreet).toBe(false);
  expect(rail.count).toBe('12 found, 12 kept');
  expect(rail.keptCountColor).toBe(rail.attn);
  expect(rail.keptColor).toBe(rail.attn);

  // Status line: kept count beside Download, next sibling of status-ready.
  await expect(page.getByTestId('status-ready')).toHaveText(/^Ready\. \d+ details changed\.$/);
  const summary = page.getByTestId('kept-summary');
  await expect(summary).toHaveText('12 kept as written');
  await expect(summary).toHaveClass(/btn-quiet/);
  const relation = await page.evaluate(() => {
    const ready = document.getElementById('status-ready');
    const s = document.getElementById('kept-summary');
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.color = 'var(--attn)';
    const attn = getComputedStyle(probe).color;
    probe.remove();
    return {
      sibling: ready && ready.nextElementSibling === s,
      color: s ? getComputedStyle(s).color : null,
      attn,
    };
  });
  expect(relation.sibling).toBe(true);
  expect(relation.color).toBe(relation.attn);

  await summary.click();
  await expect(page.locator('[data-testid="rail-type-head"][data-type="ADDRESS"]')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByTestId('type-filter')).toHaveText(/Street address$/);
  await page.getByTestId('type-filter-clear').click();

  // Mark one Person name value not sensitive anywhere.
  await showView(page, 'original');
  await page
    .locator('#grid [data-testid="hl"]')
    .filter({ hasText: /^Jane$/ })
    .first()
    .click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await page.getByTestId('det-ignore-all').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('kept-summary')).toHaveText('13 kept as written');

  await page.getByTestId('kept-summary').click();
  const keptList = page.getByTestId('kept-list');
  await expect(keptList).toBeVisible();
  const listItems = page.getByTestId('kept-list-item');
  await expect(listItems).toHaveCount(2);
  await expect(listItems).toHaveText(['Street address (12)', 'Person name (1)']);
  await listItems.filter({ hasText: 'Person name (1)' }).click();
  await expect(page.locator('[data-testid="rail-type-head"][data-type="NAME"]')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.locator('[data-testid="rail-type-head"][data-type="ADDRESS"]')).toHaveAttribute(
    'aria-pressed',
    'false'
  );

  // Copy toast names the kept details.
  await page.getByTestId('copy-clean').click();
  await confirmKept(page);
  await expect(page.locator('.toast-message')).toHaveText(
    'Cleaned text copied. Paste it into your AI tool.'
  );
  await expect(page.locator('.toast-detail')).toHaveText('13 details are kept as written.');

  // Remembered ADDRESS choice carries a saved-setting note until changed here.
  await page.evaluate(() => {
    localStorage.setItem(
      'simple-pii:choices:v1',
      JSON.stringify({ remember: true, treatments: { ADDRESS: 'keep' }, columns: {} })
    );
  });
  await page.reload();
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await page.evaluate(async () => {
    await window.__pii.loadSample('customers');
    await window.__pii.whenIdle();
  });
  const row = page.locator('[data-testid="rail-type"][data-type="ADDRESS"]');
  await expect(row.locator('[data-testid="rail-kept"]')).toHaveText('kept as written (saved setting)');
  await row.locator('[data-testid="rail-type-head"]').click();
  await page.locator('[data-testid="treatment-seg"][data-type="ADDRESS"] [data-testid="treatment-opt"][data-value="placeholder"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(row.locator('[data-testid="rail-kept"]')).toHaveCount(0);
  await page.locator('[data-testid="treatment-seg"][data-type="ADDRESS"] [data-testid="treatment-opt"][data-value="keep"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(row.locator('[data-testid="rail-kept"]')).toHaveText('kept as written');

  problems();
  await context.close();
});

test('kept means risk in dark', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { colorScheme: 'dark' });
  await setTheme(page, 'dark');
  await loadCustomers(page);
  await page.evaluate(async () => {
    await window.__pii.setTreatment('ADDRESS', 'keep');
    await window.__pii.whenIdle();
  });
  const attn = await attnColor(page);

  for (const view of ['clean', 'original']) {
    await showView(page, view);
    expectKeptGrid(await gridKeptStyles(page, 'ADDRESS'), attn, 'dark ' + view);
  }

  const legend = await page.evaluate(() => {
    const kept = document.querySelector('#color-legend .legend-kept');
    const cs = getComputedStyle(kept);
    return {
      items: Array.from(
        document.querySelectorAll('#color-legend .legend-item .legend-word')
      ).map((el) => el.textContent.trim()),
      style: cs.borderBottomStyle,
      width: cs.borderBottomWidth,
      color: cs.borderBottomColor,
    };
  });
  expect(legend.items).toEqual(['Changed', 'Needs a look', 'Kept as written']);
  expect(legend.style).toBe('dotted');
  expect(legend.width).toBe('2px');
  expect(legend.color).toBe(attn);

  const rail = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="rail-type"][data-type="ADDRESS"]');
    const kept = row.querySelector('[data-testid="rail-kept"]');
    const keptCount = row.querySelector('.rail-count-kept');
    return {
      keptText: kept ? kept.textContent.trim() : null,
      keptColor: kept ? getComputedStyle(kept).color : null,
      countColor: keptCount ? getComputedStyle(keptCount).color : null,
      count: row.querySelector('[data-testid="rail-count"]').textContent,
      treatmentCount: row.querySelectorAll('[data-testid="rail-treatment"]').length,
    };
  });
  expect(rail.treatmentCount).toBe(0);
  expect(rail.keptText).toBe('kept as written');
  expect(rail.keptColor).toBe(attn);
  expect(rail.countColor).toBe(attn);
  expect(rail.count).toBe('12 found, 12 kept');

  problems();
  await context.close();
});

test('kept rail rows fit at 1440, 1280 and 1024', async ({ browser }) => {
  for (const width of [1440, 1280, 1024]) {
    const { context, page, problems } = await openPage(browser, { width, height: 900 });
    await loadCustomers(page);
    await page.evaluate(async () => {
      await window.__pii.setTreatment('ADDRESS', 'keep');
      await window.__pii.whenIdle();
    });
    if (width < 1180) {
      await page.getByTestId('rail-summary').click();
    }
    const report = await page.evaluate(() => {
      const rail = document.querySelector('#rail');
      const railBox = rail.getBoundingClientRect();
      const els = rail.querySelectorAll(
        '[data-testid="rail-type-head"], [data-testid="rail-chip"], [data-testid="rail-kept"], [data-testid="rail-count"]'
      );
      const outside = [];
      for (const el of els) {
        const box = el.getBoundingClientRect();
        if (box.x < railBox.x - 1 || box.x + box.width > railBox.x + railBox.width + 1) {
          outside.push(el.getAttribute('data-testid') + ':' + el.textContent.trim());
        }
      }
      const label = rail.querySelector('.rail-label');
      const count = rail.querySelector('[data-testid="rail-count"]');
      const kept = rail.querySelector('[data-testid="rail-kept"]');
      const addressRow = rail.querySelector('[data-testid="rail-type"][data-type="ADDRESS"]');
      return {
        outside,
        textOverflow: label ? getComputedStyle(label).textOverflow : null,
        countRects: count ? count.getClientRects().length : null,
        keptRects: kept ? kept.getClientRects().length : null,
        addressTreatment:
          addressRow ? addressRow.querySelectorAll('[data-testid="rail-treatment"]').length : -1,
      };
    });
    expect(report.outside, 'outside at ' + width).toEqual([]);
    expect(report.addressTreatment, 'address treatment absent at ' + width).toBe(0);
    expect(report.textOverflow, 'label clip at ' + width).toBe('clip');
    expect(report.countRects, 'count one rect at ' + width).toBe(1);
    expect(report.keptRects, 'kept one rect at ' + width).toBe(1);
    problems();
    await context.close();
  }
});

test('kept values in a document', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await page.evaluate(async () => {
    await window.__pii.loadSample('email');
    await window.__pii.whenIdle();
  });
  await page.evaluate(async () => {
    await window.__pii.setTreatment('EMAIL', 'keep');
    await window.__pii.whenIdle();
  });
  const attn = await attnColor(page);

  for (const view of ['original', 'clean']) {
    await showView(page, view);
    const items = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll('[data-testid="doc"] [data-testid="hl"][data-type="EMAIL"]')
      ).map((el) => {
        const cs = getComputedStyle(el);
        return {
          status: el.getAttribute('data-status'),
          title: el.getAttribute('title'),
          line: cs.textDecorationLine,
          style: cs.textDecorationStyle,
          thickness: cs.textDecorationThickness,
          color: cs.textDecorationColor,
        };
      })
    );
    expect(items.length, view + ' email marks').toBeGreaterThan(0);
    for (const it of items) {
      expect(it.status).toBe('kept');
      expect(it.title).toBe('Email address, kept as written');
      expect(it.line).toBe('underline');
      expect(it.style).toBe('dotted');
      expect(it.thickness).toBe('2px');
      expect(it.color).toBe(attn);
    }
  }

  problems();
  await context.close();
});

test('numbers and secrets row under Keep', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
    await window.__pii.whenIdle();
  });
  await page.evaluate(async () => {
    await window.__pii.setTreatment('CARD_EXPIRY', 'keep');
    await window.__pii.whenIdle();
  });
  const attn = await attnColor(page);
  const report = await page.evaluate(() => {
    const chip = document.querySelector('[data-testid="rail-chip"][data-type="CARD_EXPIRY"]');
    const kept = chip.querySelector('[data-testid="rail-kept"]');
    const keptCount = chip.querySelector('.rail-count-kept');
    return {
      keptText: kept ? kept.textContent.trim() : null,
      keptColor: kept ? getComputedStyle(kept).color : null,
      countColor: keptCount ? getComputedStyle(keptCount).color : null,
      treatmentCount: chip.querySelectorAll('[data-testid="rail-treatment"]').length,
      chipText: chip.textContent,
    };
  });
  expect(report.keptText).toBe('kept as written');
  expect(report.keptColor).toBe(attn);
  expect(report.countColor).toBe(attn);
  expect(report.treatmentCount).toBe(0);
  expect(report.chipText).toContain('1 found, 1 kept');

  problems();
  await context.close();
});

test('Saved panel names what was kept in --attn', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadCustomers(page);
  await page.evaluate(async () => {
    await window.__pii.setTreatment('ADDRESS', 'keep');
    await window.__pii.whenIdle();
  });
  const attn = await attnColor(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-clean').click();
  await confirmKept(page);
  await downloadPromise;
  await expect(page.getByTestId('done-panel')).toBeVisible();
  const report = await page.evaluate(() => {
    const kept = document.querySelector('[data-testid="done-summary-kept"]');
    const summary = document.querySelector('[data-testid="done-summary"]');
    return {
      keptText: kept ? kept.textContent : null,
      keptColor: kept ? getComputedStyle(kept).color : null,
      summaryText: summary ? summary.textContent : null,
    };
  });
  expect(report.keptText).toContain('12 were kept by you');
  expect(report.keptColor).toBe(attn);
  expect(report.summaryText).toContain('12 were kept by you');
  expect(report.summaryText.endsWith("It's in your Downloads folder, ready to give to your AI tool.")).toBe(true);

  problems();
  await context.close();
});
