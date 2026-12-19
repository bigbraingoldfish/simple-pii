// UI-E38 — changed values are filled, never underlined: applied highlights and
// restored values use the same blue fill with no underline anywhere; kept
// values now use the --attn 2px dotted underline.
import { test, expect } from '@playwright/test';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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

async function resolveVars(page) {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    const rgb = (value, prop = 'backgroundColor') => {
      probe.style[prop] = '';
      probe.style[prop] = value;
      return getComputedStyle(probe)[prop];
    };
    const vars = {
      tokBg: rgb('var(--tok-bg)'),
      tok: rgb('var(--tok)', 'color'),
      mark: rgb('var(--mark)'),
      attn: rgb('var(--attn)', 'borderBottomColor'),
      muted: rgb('var(--muted)', 'textDecorationColor'),
    };
    probe.remove();
    return vars;
  });
}

async function collectApplied(page, selector) {
  return page.evaluate((sel) => {
    const appliedStyle = (el) => {
      const cs = getComputedStyle(el);
      return {
        text: el.textContent,
        background: cs.backgroundColor,
        color: cs.color,
        decoLine: cs.textDecorationLine,
        borderBottomStyle: cs.borderBottomStyle,
        borderBottomWidth: cs.borderBottomWidth,
        borderRadius: cs.borderRadius,
        boxDecorationBreak: cs.boxDecorationBreak || cs.webkitBoxDecorationBreak,
      };
    };
    return Array.from(document.querySelectorAll(sel)).map(appliedStyle);
  }, selector);
}

function expectAppliedStyle(style, vars, label) {
  expect(style.background, label + ' background').toBe(vars.tokBg);
  expect(style.color, label + ' colour').toBe(vars.tok);
  expect(style.decoLine, label + ' text-decoration-line').toBe('none');
  expect(style.borderBottomStyle, label + ' border-bottom-style').toBe('none');
  expect(style.borderBottomWidth, label + ' border-bottom-width').toBe('0px');
  expect(style.borderRadius, label + ' border-radius').toBe('3px');
  expect(style.boxDecorationBreak, label + ' box-decoration-break').toBe('clone');
}

async function loadSample(page, name) {
  await page.evaluate(async (n) => {
    await window.__pii.loadSample(n);
    await window.__pii.whenIdle();
  }, name);
}

async function showOriginal(page) {
  await page.getByTestId('view-original').click();
  await expect(page.getByTestId('view-original')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__pii.whenIdle());
}

test('home demo card: applied values are filled with no underline in both themes', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    const vars = await resolveVars(page);

    const applied = await collectApplied(page, '#demo-card .hl');
    expect(applied.length).toBe(3);
    expect(applied.map((x) => x.text)).toEqual([
      'Maria Gonzalez',
      '(312) 555-0148',
      '4111 1111 1111 1111',
    ]);
    for (const style of applied) expectAppliedStyle(style, vars, 'demo ' + style.text);

    const outs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#demo-card .out')).map((el) => ({
        text: el.textContent,
        background: getComputedStyle(el).backgroundColor,
      }))
    );
    expect(outs.length).toBe(3);
    for (const out of outs) expect(out.background, 'out ' + out.text).toBe(vars.tokBg);
  }

  problems();
  await context.close();
});

test('tickets grid: applied values filled with no underline, other statuses unchanged', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    await loadSample(page, 'tickets');
    await showOriginal(page);
    const vars = await resolveVars(page);

    const applied = await collectApplied(page, '[data-testid="grid"] .hl[data-status="applied"]');
    expect(applied.length).toBeGreaterThan(0);
    for (const style of applied) expectAppliedStyle(style, vars, 'grid ' + style.text);

    const pending = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="grid"] .hl[data-status="pending"]')).map(
        (el) => {
          const cs = getComputedStyle(el);
          const after = getComputedStyle(el, '::after');
          return {
            background: cs.backgroundColor,
            borderBottomStyle: cs.borderBottomStyle,
            borderBottomWidth: cs.borderBottomWidth,
            after: after.content,
          };
        }
      )
    );
    expect(pending.length).toBeGreaterThan(0);
    for (const p of pending) {
      expect(p.background).toBe(vars.mark);
      expect(p.borderBottomStyle).toBe('dashed');
      expect(p.borderBottomWidth).toBe('2px');
      expect(p.after).not.toMatch(/^(none|normal)$/);
    }

    // Legend: Changed is a filled square with no underline/border.
    const legend = await page.evaluate(() => {
      const pick = (cls) => {
        const el = document.querySelector('#color-legend .' + cls);
        const cs = getComputedStyle(el);
        return {
          background: cs.backgroundColor,
          borderBottomStyle: cs.borderBottomStyle,
          borderBottomWidth: cs.borderBottomWidth,
          borderBottomColor: cs.borderBottomColor,
          decoLine: cs.textDecorationLine,
        };
      };
      const pickSel = (sel) => {
        const el = document.querySelector(sel);
        const cs = getComputedStyle(el);
        return {
          background: cs.backgroundColor,
          borderBottomStyle: cs.borderBottomStyle,
          borderBottomWidth: cs.borderBottomWidth,
          borderBottomColor: cs.borderBottomColor,
          decoLine: cs.textDecorationLine,
        };
      };
      return {
        changed: pickSel('#color-legend .legend-chip'),
        attn: pickSel('#color-legend .legend-mark'),
        kept: pick('legend-kept'),
      };
    });
    expect(legend.changed.background).toBe(vars.tokBg);
    expect(legend.changed.borderBottomStyle).toBe('none');
    expect(legend.changed.borderBottomWidth).toBe('0px');
    expect(legend.changed.decoLine).toBe('none');
    expect(legend.attn.background).toBe(vars.mark);
    expect(legend.attn.borderBottomStyle).toBe('dashed');
    expect(legend.kept.background).toBe('rgba(0, 0, 0, 0)');
    expect(legend.kept.borderBottomStyle).toBe('dotted');
    expect(legend.kept.borderBottomWidth).toBe('2px');
    expect(legend.kept.borderBottomColor).toBe(vars.attn);
  }

  // Mark a value not sensitive through the real UI and check the ignored style.
  await showOriginal(page);
  const vars = await resolveVars(page);
  const sam = page.locator('#grid [data-testid="hl"]').filter({ hasText: /^Sam Rivera$/ }).first();
  await sam.click();
  await expect(page.getByTestId('det-popover')).toBeVisible();
  await page.getByTestId('det-ignore-all').click();
  await page.evaluate(() => window.__pii.whenIdle());

  const ignored = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="grid"] .hl[data-status="ignored"]')).map(
      (el) => {
        const cs = getComputedStyle(el);
        return {
          background: cs.backgroundColor,
          decoLine: cs.textDecorationLine,
          decoStyle: cs.textDecorationStyle,
          decoThickness: cs.textDecorationThickness,
          decoColor: cs.textDecorationColor,
          borderBottomWidth: cs.borderBottomWidth,
        };
      }
    )
  );
  expect(ignored.length).toBeGreaterThan(0);
  for (const it of ignored) {
    expect(it.background).toBe('rgba(0, 0, 0, 0)');
    expect(it.decoLine).toBe('underline');
    expect(it.decoStyle).toBe('dotted');
    expect(it.decoThickness).toBe('2px');
    expect(it.decoColor).toBe(vars.attn);
    expect(it.borderBottomWidth).toBe('0px');
  }

  problems();
  await context.close();
});

test('email document and Put values back: filled with no underline, unknowns outlined', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    await loadSample(page, 'email');
    await showOriginal(page);
    const vars = await resolveVars(page);

    const applied = await collectApplied(page, '#doc .hl[data-status="applied"]');
    expect(applied.length).toBeGreaterThan(0);
    for (const style of applied) expectAppliedStyle(style, vars, 'doc ' + style.text);

    const pending = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#doc .hl[data-status="pending"]')).map((el) => {
        const cs = getComputedStyle(el);
        return {
          background: cs.backgroundColor,
          borderBottomStyle: cs.borderBottomStyle,
          borderBottomWidth: cs.borderBottomWidth,
        };
      })
    );
    for (const p of pending) {
      expect(p.background).toBe(vars.mark);
      expect(p.borderBottomStyle).toBe('dashed');
      expect(p.borderBottomWidth).toBe('2px');
    }
  }

  // Put values back with the tickets placeholders.
  await page.evaluate(() => window.__pii.reset());
  await loadSample(page, 'tickets');
  const needsYou = page.getByTestId('needs-you');
  if (await needsYou.isVisible().catch(() => false)) {
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-input').fill('Hi [NAME_1] and [NAME_40]');
  await expect(page.locator('#restore-output mark.restore-hit')).toHaveCount(1);

  for (const theme of ['light', 'dark']) {
    await setTheme(page, theme);
    const vars = await resolveVars(page);
    const styles = await collectApplied(page, '#restore-output mark.restore-hit');
    expect(styles.length).toBe(1);
    for (const style of styles) expectAppliedStyle(style, vars, 'restore-hit');

    const left = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#restore-output .restore-left-as-is')).map((el) => {
        const cs = getComputedStyle(el);
        return { outlineStyle: cs.outlineStyle, outlineColor: cs.outlineColor };
      })
    );
    expect(left.length).toBeGreaterThan(0);
    for (const l of left) {
      expect(l.outlineStyle).toBe('dashed');
      expect(l.outlineColor).toBe(vars.attn);
    }
  }

  problems();
  await context.close();
});
