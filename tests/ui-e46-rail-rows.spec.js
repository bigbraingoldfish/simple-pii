// UI-E46 — two-line rail rows that name the current treatment, never truncate
// their label, and a findings drawer with a header, close button and
// "Show these rows" at narrow widths.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SHOTS = path.join(root, 'test-results/round8');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8')
);
const TREATMENT = {
  placeholder: 'Placeholder',
  mask: 'Masked',
  remove: 'Removed',
  keep: 'Kept as written',
};

function shotPath(name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  return path.join(SHOTS, name);
}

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

async function railReports(page) {
  return page.evaluate(() => {
    const rail = document.getElementById('rail');
    const railBox = rail.getBoundingClientRect();
    const rows = Array.from(
      document.querySelectorAll(
        '[data-testid="rail-type-head"][data-type], [data-testid="rail-chip"][data-type]'
      )
    );
    return rows.map((rowEl) => {
      const row = rowEl.closest('[data-testid="rail-type"], .rail-number-item');
      const label = rowEl.querySelector('.rail-label');
      const count = rowEl.querySelector('[data-testid="rail-count"]');
      const treatment = rowEl.querySelector('[data-testid="rail-treatment"]');
      const example = rowEl.querySelector('[data-testid="rail-example"]');
      const kept = rowEl.querySelector('[data-testid="rail-kept"]');
      const box = rowEl.getBoundingClientRect();
      const labelRange = label && label.firstChild ? document.createRange() : null;
      if (labelRange) labelRange.selectNodeContents(label);
      const labelRects = labelRange ? labelRange.getClientRects() : [];
      return {
        kind: rowEl.getAttribute('data-testid') === 'rail-chip' ? 'chip' : 'head',
        type: rowEl.getAttribute('data-type'),
        childCount: rowEl.children.length,
        child0: rowEl.children[0] && rowEl.children[0].className,
        child1: rowEl.children[1] && rowEl.children[1].className,
        child2: rowEl.children[2] && rowEl.children[2].className,
        child3: rowEl.children[3] && rowEl.children[3].className,
        label: label ? label.textContent : null,
        labelLineCount: labelRects.length,
        labelFirstLineTop: labelRects.length ? labelRects[0].top : null,
        countText: count ? count.textContent : null,
        countTop: count ? count.getBoundingClientRect().top : null,
        countBottom: count ? count.getBoundingClientRect().bottom : null,
        treatmentText: treatment ? treatment.textContent.trim() : null,
        treatmentTop: treatment ? treatment.getBoundingClientRect().top : null,
        treatmentCount: rowEl.querySelectorAll('[data-testid="rail-treatment"]').length,
        chevrons: rowEl.querySelectorAll('.rail-chevron').length,
        exampleCount: example ? 1 : 0,
        keptCount: kept ? 1 : 0,
        metaCount: (row ? row : rowEl).querySelectorAll('[data-testid="rail-meta"]').length,
        ruleCount: (row ? row : rowEl).querySelectorAll('[data-testid="rail-rule"]').length,
        insideRail:
          box.left >= railBox.left - 1 && box.right <= railBox.right + 1,
      };
    });
  });
}

test('every rail row has two lines and names its treatment', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  try {
    await loadSample(page, 'tickets');
    const reports = await railReports(page);
    expect(reports.length).toBe(17);
    for (const row of reports) {
      const cat = rules.catalog.find((c) => c.type === row.type);
      expect(cat, row.type).toBeTruthy();
      const expectedWord = TREATMENT[cat.default];
      const multi = cat.allowed.length > 1;
      if (row.kind === 'head') {
        expect(row.childCount, row.type).toBe(4);
        expect(row.child0, row.type).toBe('rail-label');
        expect(row.child1, row.type).toBe('rail-count');
        expect(row.child2, row.type).toBe('rail-example');
        expect(row.child3, row.type).toBe('rail-treatment');
        expect(row.treatmentCount, row.type).toBe(1);
      } else {
        expect(row.childCount, row.type).toBe(3);
        expect(row.child0, row.type).toBe('rail-label');
        expect(row.child1, row.type).toBe('rail-count');
        expect(row.child2, row.type).toBe('rail-treatment');
      }
      expect(row.metaCount, row.type).toBe(0);
      expect(row.ruleCount, row.type).toBe(0);
      expect(row.label, row.type).toBe(cat.label);
      expect(row.countText, row.type).toMatch(/\d+ found/);
      expect(row.treatmentText, row.type).toBe(expectedWord);
      expect(row.chevrons, row.type).toBe(multi ? 1 : 0);
      if (row.kind === 'head') {
        expect(row.exampleCount, row.type).toBe(1);
      } else {
        expect(row.exampleCount, row.type).toBe(0);
      }
      expect(row.keptCount, row.type).toBe(0);
      expect(row.treatmentTop, row.type).toBeGreaterThanOrEqual(row.countBottom - 1);
      expect(
        Math.abs(row.countTop - row.labelFirstLineTop),
        row.type
      ).toBeLessThanOrEqual(2);
      expect(row.insideRail, row.type).toBe(true);
    }

    // A single-treatment type shows no chevron.
    const secret = reports.find((r) => r.type === 'SECRET');
    expect(secret.chevrons).toBe(0);
    const card = reports.find((r) => r.type === 'CARD_NUMBER');
    expect(card.chevrons).toBe(1);
    problems();
  } finally {
    await context.close();
  }
});

test('rail labels wrap and never truncate at 1440, 1024 and 390', async ({ browser }) => {
  for (const width of [1440, 1024, 390]) {
    const { context, page, problems } = await openPage(browser, {
      width,
      height: 900,
    });
    try {
      await loadSample(page, 'customers');
      if (width < 1180) {
        await page.getByTestId('rail-summary').click();
        await expect(page.locator('#rail')).toHaveClass(/is-open/);
      }
      const labels = await page.evaluate(() =>
        Array.from(document.querySelectorAll('#rail .rail-label')).map((label) => {
          const cs = getComputedStyle(label);
          return {
            text: label.textContent,
            textOverflow: cs.textOverflow,
            whiteSpace: cs.whiteSpace,
            overflow: cs.overflow,
            scrollWidth: label.scrollWidth,
            clientWidth: label.clientWidth,
          };
        })
      );
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) {
        expect(label.textOverflow, `${width} ${label.text}`).not.toBe('ellipsis');
        expect(label.whiteSpace, `${width} ${label.text}`).not.toBe('nowrap');
        expect(label.overflow, `${width} ${label.text}`).not.toBe('hidden');
        expect(label.scrollWidth, `${width} ${label.text}`).toBeLessThanOrEqual(
          label.clientWidth + 1
        );
      }

      const wrapped = await page.evaluate(() => {
        const rowEl =
          Array.from(document.querySelectorAll('#rail [data-testid="rail-type-head"]')).find(
            (el) => el.querySelector('[data-testid="rail-treatment"]')
          ) ||
          Array.from(document.querySelectorAll('#rail [data-testid="rail-chip"]')).find(
            (el) => el.querySelector('[data-testid="rail-treatment"]')
          );
        const label = rowEl.querySelector('.rail-label');
        label.textContent = 'Street address '.repeat(9).trim();
        const range = document.createRange();
        range.selectNodeContents(label);
        const labelRects = range.getClientRects();
        const count = rowEl.querySelector('[data-testid="rail-count"]');
        const treatment = rowEl.querySelector('[data-testid="rail-treatment"]');
        const rail = document.getElementById('rail');
        return {
          lineCount: labelRects.length,
          treatmentTop: treatment.getBoundingClientRect().top,
          countTop: count.getBoundingClientRect().top,
          railScrollWidth: rail.scrollWidth,
          railClientWidth: rail.clientWidth,
        };
      });
      expect(wrapped.lineCount, `${width} long label wraps`).toBeGreaterThan(1);
      expect(wrapped.treatmentTop, `${width} treatment second line`).toBeGreaterThan(
        wrapped.countTop
      );
      expect(wrapped.railScrollWidth, `${width} no horizontal scroll`).toBeLessThanOrEqual(
        wrapped.railClientWidth + 1
      );

      if (width === 1440) await page.screenshot({ path: shotPath('ui-e46-rows-1440.png') });
      if (width === 1024) await page.screenshot({ path: shotPath('ui-e46-rows-1024.png') });
      problems();
    } finally {
      await context.close();
    }
  }
});

test('Street address under Keep shows kept as written and hides the treatment word', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  try {
    await loadSample(page, 'customers');
    await page.evaluate(async () => {
      await window.__pii.setTreatment('ADDRESS', 'keep');
      await window.__pii.whenIdle();
    });
    const address = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="rail-type"][data-type="ADDRESS"]');
      const label = row.querySelector('.rail-label');
      const kept = row.querySelector('[data-testid="rail-kept"]');
      const count = row.querySelector('[data-testid="rail-count"]');
      return {
        labelText: label ? label.textContent : null,
        textOverflow: label ? getComputedStyle(label).textOverflow : null,
        keptText: kept ? kept.textContent.trim() : null,
        exampleCount: row.querySelectorAll('[data-testid="rail-example"]').length,
        treatmentCount: row.querySelectorAll('[data-testid="rail-treatment"]').length,
        chevrons: row.querySelectorAll('.rail-chevron').length,
        countText: count ? count.textContent : null,
      };
    });
    expect(address.labelText).toBe('Street address');
    expect(address.textOverflow).not.toBe('ellipsis');
    expect(address.keptText).toBe('kept as written');
    expect(address.exampleCount).toBe(0);
    expect(address.treatmentCount).toBe(0);
    expect(address.chevrons).toBe(0);
    expect(address.countText).toContain(', ');
    expect(address.countText).toContain('kept');
    await page.screenshot({ path: shotPath('ui-e46-kept-1440.png') });

    await loadSample(page, 'tickets');
    await page.evaluate(async () => {
      await window.__pii.setTreatment('CARD_EXPIRY', 'keep');
      await window.__pii.whenIdle();
    });
    const chip = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="rail-chip"][data-type="CARD_EXPIRY"]');
      return {
        keptText: el.querySelector('[data-testid="rail-kept"]')
          ? el.querySelector('[data-testid="rail-kept"]').textContent.trim()
          : null,
        treatmentCount: el.querySelectorAll('[data-testid="rail-treatment"]').length,
        countText: el.querySelector('[data-testid="rail-count"]').textContent,
      };
    });
    expect(chip.keptText).toBe('kept as written');
    expect(chip.treatmentCount).toBe(0);
    expect(chip.countText).toContain('1 kept');
    problems();
  } finally {
    await context.close();
  }
});

test('the drawer at 1024 has a header, close and Show these rows and stays open on a row click', async ({
  browser,
}) => {
  for (const width of [1024, 390]) {
    const { context, page, problems } = await openPage(browser, { width, height: 900 });
    try {
      await loadSample(page, 'tickets');
      const rail = page.locator('#rail');
      await page.getByTestId('rail-summary').click();
      await expect(rail).toHaveClass(/is-open/);
      await expect(page.getByTestId('rail-head')).toBeVisible();
      await expect(page.getByTestId('rail-head').locator('h2')).toHaveText('What we found');
      await expect(page.getByTestId('rail-close')).toBeVisible();
      await expect(page.getByTestId('rail-close')).toHaveText('\u00d7');
      await expect(page.getByTestId('rail-close')).toHaveAttribute(
        'aria-label',
        'Close findings'
      );

      const secret = page.locator('[data-testid="rail-chip"][data-type="SECRET"]');
      await secret.click();
      await expect(rail).toHaveClass(/is-open/);
      await expect(secret).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('type-filter')).toHaveText(
        'Showing 3 rows with Password or secret key'
      );

      const showRows = page.getByTestId('rail-show-rows');
      await expect(showRows).toBeVisible();
      await expect(showRows).toHaveText('Show these rows');
      await page.screenshot({ path: shotPath(`ui-e46-drawer-${width}.png`) });

      await showRows.click();
      await expect(rail).not.toHaveClass(/is-open/);
      await expect(page.getByTestId('type-filter')).toBeVisible();

      await page.getByTestId('rail-summary').click();
      await expect(rail).toHaveClass(/is-open/);
      await page.getByTestId('rail-close').click();
      await expect(rail).not.toHaveClass(/is-open/);
      const focusedId = await page.evaluate(() => document.activeElement && document.activeElement.id);
      expect(focusedId).toBe('rail-summary');
      problems();
    } finally {
      await context.close();
    }
  }

  const wide = await openPage(browser, { width: 1440, height: 900 });
  try {
    await loadSample(wide.page, 'tickets');
    await wide.page.locator('[data-testid="rail-chip"][data-type="SECRET"]').click();
    await expect(
      wide.page.locator('[data-testid="rail-head"]')
    ).toHaveCount(0);
    await expect(wide.page.locator('[data-testid="rail-close"]')).toHaveCount(0);
    await expect(wide.page.locator('[data-testid="rail-show-rows"]')).toHaveCount(0);
    wide.problems();
  } finally {
    await wide.context.close();
  }
});
