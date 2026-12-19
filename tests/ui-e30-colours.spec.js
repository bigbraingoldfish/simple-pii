// UI-E30 — one meaning per colour: blue for changed, yellow only for needs a
// look, plain with a dotted underline for kept, legend, toasts, kept counts.
import { test, expect } from '@playwright/test';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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

async function loadSample(page, name) {
  await page.evaluate(async (n) => window.__pii.loadSample(n), name);
  await page.evaluate(() => window.__pii.whenIdle());
}

async function showView(page, view) {
  await page.getByTestId(view === 'original' ? 'view-original' : 'view-clean').click();
  await page.evaluate(() => window.__pii.whenIdle());
}

const TOKENS = (theme) =>
  ({
    light: { ink: 'var(--ink)', mark: 'var(--mark)' },
    dark: { ink: 'rgb(255, 232, 154)', mark: 'var(--mark)' },
  })[theme];

async function collectStyles(page, rootSelector) {
  return page.evaluate(
    ({ rootSelector }) => {
      const probe = document.createElement('span');
      document.body.appendChild(probe);
      const rgb = (value, prop = 'backgroundColor') => {
        probe.style[prop] = '';
        probe.style[prop] = value;
        return getComputedStyle(probe)[prop];
      };
      const tokens = {
        tokBg: rgb('var(--tok-bg)'),
        tok: rgb('var(--tok)', 'color'),
        mark: rgb('var(--mark)'),
        ink: rgb('var(--ink)', 'color'),
        attn: rgb('var(--attn)', 'color'),
        muted: rgb('var(--muted)', 'color'),
      };
      const root = document.querySelector(rootSelector);
      const items = [];
      if (root) {
        for (const el of root.querySelectorAll('[data-testid="hl"], [data-testid="out"]')) {
          const cs = getComputedStyle(el);
          const before = getComputedStyle(el, '::before');
          const after = getComputedStyle(el, '::after');
          const parent = el.parentElement ? getComputedStyle(el.parentElement) : null;
          items.push({
            testid: el.getAttribute('data-testid'),
            id: el.getAttribute('data-id'),
            type: el.getAttribute('data-type'),
            status: el.getAttribute('data-status'),
            title: el.getAttribute('title'),
            ariaLabel: el.getAttribute('aria-label'),
            text: el.textContent,
            background: cs.backgroundColor,
            color: cs.color,
            parentColor: parent ? parent.color : null,
            decorationLine: cs.textDecorationLine,
            decorationStyle: cs.textDecorationStyle,
            decorationThickness: cs.textDecorationThickness,
            decorationColor: cs.textDecorationColor,
            borderBottomStyle: cs.borderBottomStyle,
            borderBottomWidth: cs.borderBottomWidth,
            before: before.content,
            after: after.content,
          });
        }
      }
      probe.remove();
      return { tokens, items };
    },
    { rootSelector }
  );
}

function assertStyles({ tokens, items }, theme) {
  const ink = theme === 'light' ? tokens.ink : 'rgb(255, 232, 154)';
  for (const it of items) {
    expect(it.before, `::before on ${it.testid}`).toMatch(/^(none|normal)$/);
    if (it.testid === 'out') {
      expect(it.status, 'out data-status').toBe('applied');
      expect(it.title, 'out title').toBeTruthy();
      expect(it.ariaLabel, 'out aria-label').toContain(', changed');
      expect(it.background, 'out background').toBe(tokens.tokBg);
      expect(it.color, 'out colour').toBe(tokens.tok);
      expect(it.after).toMatch(/^(none|normal)$/);
      continue;
    }
    if (it.status === 'applied') {
      expect(it.background, `applied ${it.id} bg`).toBe(tokens.tokBg);
      expect(it.color, `applied ${it.id} colour`).toBe(tokens.tok);
      expect(it.decorationLine, 'applied ' + it.id + ' has no underline').toBe('none');
      expect(it.borderBottomStyle, 'applied ' + it.id + ' bottom border').toBe('none');
      expect(it.after).toMatch(/^(none|normal)$/);
    } else if (it.status === 'pending') {
      expect(it.background, `pending ${it.id} bg`).toBe(tokens.mark);
      expect(it.color, `pending ${it.id} colour`).toBe(ink);
      expect(it.borderBottomStyle).toBe('dashed');
      expect(it.borderBottomWidth).toBe('2px');
      expect(it.after).not.toMatch(/^(none|normal)$/);
    } else {
      expect(['ignored', 'kept']).toContain(it.status);
      expect(it.background, `${it.status} ${it.id} bg`).toBe('rgba(0, 0, 0, 0)');
      expect(it.color, `${it.status} ${it.id} colour`).toBe(it.parentColor);
      expect(it.decorationLine).toBe('underline');
      expect(it.decorationStyle).toBe('dotted');
      expect(it.decorationThickness).toBe('2px');
      expect(it.decorationColor, `${it.status} ${it.id} decoration colour`).toBe(tokens.attn);
      expect(it.title.endsWith(', kept as written'), `${it.status} ${it.id} title`).toBe(true);
      expect(it.borderBottomWidth).toBe('0px');
      expect(it.after).toMatch(/^(none|normal)$/);
    }
  }
}

test('colour encodes status in both views and themes, with a legend and no tags', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    for (const view of ['original', 'clean']) {
      await showView(page, view);
      const styles = await collectStyles(page, '#grid');
      expect(styles.items.length).toBeGreaterThan(10);
      assertStyles(styles, theme);
    }
  }

  // Pending highlights are exactly Dallas, the uncertain card and Austin.
  await showView(page, 'original');
  const pending = await page.evaluate(async () => {
    const dets = await window.__pii.detections();
    const byId = new Map(dets.map((d) => [d.id, d]));
    const hlPending = Array.from(
      document.querySelectorAll('#grid [data-testid="hl"][data-status="pending"]')
    ).map((el) => ({ id: el.getAttribute('data-id'), value: byId.get(el.getAttribute('data-id')).value }));
    const detPending = dets.filter((d) => d.status === 'pending');
    return {
      hlIds: hlPending.map((x) => x.id),
      detIds: detPending.map((d) => d.id),
      values: hlPending.map((x) => x.value),
    };
  });
  expect(pending.hlIds.slice().sort()).toEqual(pending.detIds.slice().sort());
  expect(pending.values.slice().sort()).toEqual(
    ['Dallas', '4111 1111 1111 1112', 'Austin'].slice().sort()
  );

  // Legend in the preview note.
  const legend = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('#preview-note #color-legend .legend-item .legend-word')
    ).map((el) => el.textContent.trim())
  );
  expect(legend).toEqual(['Changed', 'Needs a look', 'Kept as written']);

  problems();
  await context.close();
});

test('Not sensitive anywhere, Keep, and kept counts in the rail', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'tickets');
  await showView(page, 'original');

  const sam = page.locator('#grid [data-testid="hl"]').filter({ hasText: /^Sam Rivera$/ }).first();
  await sam.click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await page.getByTestId('det-ignore-all').click();
  await page.evaluate(() => window.__pii.whenIdle());

  await expect(page.locator('#toast')).toContainText('Marked 12 values not sensitive.');
  await expect(page.getByTestId('toast-undo')).toBeVisible();
  await expect(
    page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-count"]')
  ).toHaveText('62 found, 12 kept');

  for (const view of ['original', 'clean']) {
    await showView(page, view);
    const styles = await collectStyles(page, '#grid');
    const samItems = styles.items.filter((it) => it.testid === 'hl' && it.text === 'Sam Rivera');
    expect(samItems.length).toBeGreaterThan(0);
    for (const it of samItems) {
      expect(it.status).toBe('ignored');
      expect(it.background).toBe('rgba(0, 0, 0, 0)');
      expect(it.decorationStyle).toBe('dotted');
    }
  }

  await page.getByTestId('toast-undo').click();
  await page.evaluate(() => window.__pii.whenIdle());
  await showView(page, 'original');
  const back = await collectStyles(page, '#grid');
  const samBack = back.items.filter((it) => it.testid === 'hl' && it.text === 'Sam Rivera');
  expect(samBack.length).toBeGreaterThan(0);
  for (const it of samBack) {
    expect(it.status).toBe('applied');
    expect(it.background).toBe(back.tokens.tokBg);
  }

  await page.evaluate(async () => {
    await window.__pii.setTreatment('NAME', 'keep');
    await window.__pii.whenIdle();
  });
  await expect(
    page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-count"]')
  ).toHaveText('62 found, 62 kept');
  for (const view of ['original', 'clean']) {
    await showView(page, view);
    const styles = await collectStyles(page, '#grid');
    const nameItems = styles.items.filter((it) => it.testid === 'hl' && it.type === 'NAME');
    expect(nameItems.length).toBeGreaterThan(0);
    for (const it of nameItems) {
      expect(it.status).toBe('kept');
      expect(it.background).toBe('rgba(0, 0, 0, 0)');
      expect(it.decorationStyle).toBe('dotted');
      expect(it.borderBottomWidth).toBe('0px');
    }
  }

  await page.evaluate(async () => {
    await window.__pii.setTreatment('NAME', 'placeholder');
    await window.__pii.whenIdle();
  });
  await showView(page, 'original');
  await expect(
    page.locator('[data-testid="rail-type"][data-type="NAME"] [data-testid="rail-count"]')
  ).toHaveText('62 found');
  const restored = await collectStyles(page, '#grid');
  const nameApplied = restored.items.filter((it) => it.testid === 'hl' && it.type === 'NAME');
  expect(nameApplied.length).toBeGreaterThan(0);
  const appliedNames = nameApplied.filter((it) => it.status === 'applied');
  expect(appliedNames.length).toBeGreaterThan(0);
  for (const it of appliedNames) {
    expect(it.background).toBe(restored.tokens.tokBg);
    expect(it.decorationLine).toBe('none');
  }
  expect(nameApplied.every((it) => it.status === 'applied' || it.status === 'pending')).toBe(true);

  problems();
  await context.close();
});

test('email document styles and Put values back use blue and a dashed outline only', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await loadSample(page, 'email');
  await showView(page, 'original');
  const original = await collectStyles(page, '#doc');
  expect(original.items.length).toBeGreaterThan(0);
  assertStyles(original, 'light');
  await showView(page, 'clean');
  const clean = await collectStyles(page, '#doc');
  expect(clean.items.some((it) => it.testid === 'out')).toBe(true);
  assertStyles(clean, 'light');

  await loadSample(page, 'tickets');
  const pendingIds = await page.evaluate(async () =>
    (await window.__pii.detections()).filter((d) => d.status === 'pending').map((d) => d.id)
  );
  for (const id of pendingIds) {
    await page.evaluate(async (detId) => window.__pii.decide(detId, 'apply'), id);
  }
  await page.evaluate(() => window.__pii.whenIdle());

  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-input').fill('Hi [NAME_1] and [NAME_40]');
  await expect(page.locator('#restore-output mark.restore-hit')).toHaveCount(1);

  const restore = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.backgroundColor = 'var(--tok-bg)';
    const tokBg = getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor = 'var(--mark)';
    const markBg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const hit = document.querySelector('#restore-output mark.restore-hit');
    const left = document.querySelector('#restore-output .restore-left-as-is');
    const screen = document.getElementById('screen-restore');
    return {
      tokBg,
      hitBg: getComputedStyle(hit).backgroundColor,
      leftOutlineStyle: left ? getComputedStyle(left).outlineStyle : null,
      leftOutlineWidth: left ? getComputedStyle(left).outlineWidth : null,
      usingMark: Array.from(screen.querySelectorAll('*')).some(
        (el) => getComputedStyle(el).backgroundColor === markBg
      ),
    };
  });
  expect(restore.hitBg).toBe(restore.tokBg);
  expect(restore.leftOutlineStyle).toBe('dashed');
  // Chromium rounds outline-width: 1.5px to 1px in computed style.
  expect(['1px', '1.5px']).toContain(restore.leftOutlineWidth);
  expect(restore.usingMark).toBe(false);
  expect(TOKENS('light')).toBeTruthy();

  problems();
  await context.close();
});
