// UI-E53: one filter state in the row switch, a highlight confined to its
// value, a sideways-scroll cue, and a legend with real samples.
import { test, expect } from '@playwright/test';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

async function openPage(browser, { width = 1280, height = 800, colorScheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme });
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
    for (const url of requests) {
      expect(url.startsWith('http://localhost:4111/'), 'request outside app: ' + url).toBe(true);
    }
  };
  return { context, page, problems };
}

async function loadSample(page, key) {
  await page.evaluate((k) => window.__pii.loadSample(k), key);
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible();
}

async function showView(page, view) {
  await page.locator('[data-testid="view-' + view + '"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
}

function phoneHead(page) {
  return page.locator('[data-testid="rail-type-head"][data-type="PHONE"]');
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

test('the row switch shows the selected type as a pressed third option', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  await phoneHead(page).click();
  await page.evaluate(() => window.__pii.whenIdle());

  const clear = page.locator('#filter-changed [data-testid="type-filter-clear"]');
  await expect(clear).toBeVisible();
  await expect(clear).toHaveText('Phone number \u00d7');
  await expect(clear).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="type-filter-clear"]')).toHaveCount(1);
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#grid tbody tr')).toHaveCount(8);

  const status = page.getByTestId('type-filter');
  await expect(status).toHaveCount(1);
  expect(await status.getAttribute('class')).toContain('visually-hidden');
  await expect(status).toHaveText('Showing 8 rows with Phone number');

  await page.getByTestId('rows-all').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('type-filter')).toHaveCount(0);
  await expect(page.locator('[data-testid="type-filter-clear"]')).toHaveCount(0);

  await phoneHead(page).click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('#grid tbody tr')).toHaveCount(8);
  await page.getByTestId('rows-changed').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('type-filter')).toHaveCount(0);
  await expect(page.locator('[data-testid="type-filter-clear"]')).toHaveCount(0);
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('rows-all').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);

  await phoneHead(page).click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('#grid tbody tr')).toHaveCount(8);
  await page.locator('#filter-changed [data-testid="type-filter-clear"]').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.locator('#grid tbody tr')).toHaveCount(24);
  await expect(page.getByTestId('type-filter')).toHaveCount(0);
  await expect(page.getByTestId('rows-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rows-changed')).toHaveAttribute('aria-pressed', 'false');

  problems();
  await context.close();
});

test('the selected type is highlighted with a box-shadow that stays on its value', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');
  const ink = await resolvedColor(page, '--ink');

  const checkGrid = async () => {
    const result = await page.evaluate(() => {
      const els = Array.from(
        document.querySelectorAll(
          '#grid [data-testid="hl"], #grid [data-testid="out"]'
        )
      );
      return els.map((el) => {
        const cs = getComputedStyle(el);
        return {
          type: el.dataset.type,
          typeHit: el.classList.contains('type-hit'),
          outlineStyle: cs.outlineStyle,
          radius: cs.borderTopLeftRadius,
          boxShadow: cs.boxShadow,
          breakValue: cs.boxDecorationBreak || cs.webkitBoxDecorationBreak,
        };
      });
    });
    let hits = 0;
    for (const el of result) {
      if (el.typeHit) {
        hits += 1;
        expect(el.type, 'type-hit value type').toBe('PHONE');
        expect(el.outlineStyle, 'outlineStyle').toBe('none');
        expect(el.radius, 'border radius').toBe('3px');
        expect(el.boxShadow, 'box shadow width').toMatch(/0px 0px 0px 2px/);
        expect(el.boxShadow, 'box shadow color').toContain(ink);
        expect(el.breakValue, 'box decoration break').toBe('clone');
      } else {
        expect(el.boxShadow, 'no box shadow for ' + el.type).toBe('none');
        expect(el.outlineStyle, 'no outline for ' + el.type).toBe('none');
      }
    }
    expect(hits, 'type-hit highlights').toBeGreaterThan(0);
  };

  await phoneHead(page).click();
  await page.evaluate(() => window.__pii.whenIdle());
  await showView(page, 'original');
  await checkGrid();

  await showView(page, 'clean');
  await expect(page.locator('#grid .out.type-hit')).not.toHaveCount(0);
  await checkGrid();

  problems();
  await context.close();
});

test('sideways scroll shows shadows and the number of columns still hidden', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  if ((await page.getByTestId('column-filter').count()) > 0) {
    await expect(page.getByTestId('column-filter')).toHaveAttribute(
      'title',
      "View only. Downloads include every column that isn't left out."
    );
    if (await page.getByTestId('show-all-columns').isVisible().catch(() => false)) {
      await page.getByTestId('show-all-columns').click();
      await page.evaluate(() => window.__pii.whenIdle());
    }
  }
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  );

  const wrap = page.locator('.grid-wrap--table');
  const dims = await wrap.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(dims.scrollWidth, 'table wider than wrap').toBeGreaterThan(dims.clientWidth);

  const more = page.getByTestId('more-columns');
  await expect(more).toBeVisible();
  const onTop = await more.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === el || el.contains(hit);
  });
  expect(onTop, 'scroll cue painted above the sticky header').toBe(true);
  const expectedN = async () =>
    page.evaluate(() => {
      const wrapEl = document.querySelector('.grid-wrap--table');
      const right = wrapEl.getBoundingClientRect().right - 1;
      return Array.from(document.querySelectorAll('#grid thead th[data-col]')).filter(
        (th) => th.getBoundingClientRect().left >= right
      ).length;
    });
  const n1 = await expectedN();
  await expect(more).toHaveText(n1 + ' more columns \u2192');
  await expect(more).toHaveText(/^\d+ more columns \u2192$/);
  expect(await wrap.evaluate((el) => el.classList.contains('is-scroll-right'))).toBe(true);
  const rightShadow = await wrap.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(rightShadow).not.toBe('none');

  await page.evaluate(() => {
    const el = document.querySelector('.grid-wrap--table');
    el.scrollLeft = el.scrollWidth;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(more).toBeHidden();
  const farRight = await wrap.evaluate((el) => ({
    right: el.classList.contains('is-scroll-right'),
    left: el.classList.contains('is-scroll-left'),
    shadow: getComputedStyle(el).boxShadow,
  }));
  expect(farRight.right).toBe(false);
  expect(farRight.left).toBe(true);
  expect(farRight.shadow).not.toBe('none');

  await page.evaluate(() => {
    const el = document.querySelector('.grid-wrap--table');
    el.scrollLeft = 0;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(more).toBeVisible();
  expect(await wrap.evaluate((el) => el.classList.contains('is-scroll-right'))).toBe(true);

  problems();
  await context.close();
});

test('the legend shows real samples', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  const tokBg = await resolvedColor(page, '--tok-bg');
  const tok = await resolvedColor(page, '--tok');
  const mark = await resolvedColor(page, '--mark');
  const attn = await resolvedColor(page, '--attn');

  const words = await page
    .locator('#color-legend .legend-word')
    .evaluateAll((els) => els.map((el) => el.textContent.trim()));
  expect(words).toEqual(['Changed', 'Needs a look', 'Kept as written']);

  const chip = await page.evaluate(() => {
    const el = document.querySelector('#color-legend .out');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      isOut: el.classList.contains('out'),
      testid: el.getAttribute('data-testid'),
      background: cs.backgroundColor,
      color: cs.color,
    };
  });
  expect(chip).not.toBeNull();
  expect(chip.isOut).toBe(true);
  expect(chip.testid).toBeNull();
  expect(chip.background).toBe(tokBg);
  expect(chip.color).toBe(tok);

  const legendMark = await page.evaluate(() => {
    const el = document.querySelector('#color-legend .hl.legend-mark');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      isHl: el.classList.contains('hl'),
      testid: el.getAttribute('data-testid'),
      status: el.getAttribute('data-status'),
      background: cs.backgroundColor,
      borderStyle: cs.borderBottomStyle,
      borderWidth: cs.borderBottomWidth,
      borderColor: cs.borderBottomColor,
    };
  });
  expect(legendMark).not.toBeNull();
  expect(legendMark.isHl).toBe(true);
  expect(legendMark.testid).toBeNull();
  expect(legendMark.status).toBe('pending');
  expect(legendMark.background).toBe(mark);
  expect(legendMark.borderStyle).toBe('dashed');
  expect(legendMark.borderWidth).toBe('2px');
  expect(legendMark.borderColor).toBe(attn);

  const kept = await page.evaluate(() => {
    const el = document.querySelector('#color-legend .legend-kept');
    const cs = getComputedStyle(el);
    return {
      text: el.textContent.trim(),
      background: cs.backgroundColor,
      borderStyle: cs.borderBottomStyle,
      borderWidth: cs.borderBottomWidth,
      borderColor: cs.borderBottomColor,
    };
  });
  expect(kept.text).toBe('Kept as written');
  expect(kept.background).toBe('rgba(0, 0, 0, 0)');
  expect(kept.borderStyle).toBe('dotted');
  expect(kept.borderWidth).toBe('2px');
  expect(kept.borderColor).toBe(attn);

  problems();
  await context.close();
});
