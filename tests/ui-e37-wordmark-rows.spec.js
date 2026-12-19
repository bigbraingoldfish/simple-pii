import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';
import { ensureRailOpen } from './helpers/rail.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SHOTS = path.join(root, '.autodev/pipeline/visual-smoke');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
}

async function openPage(browser, viewport) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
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
    for (const url of requests) expect(url.startsWith(ORIGIN)).toBe(true);
  };
  return { context, page, consoleErrors, requests, problems };
}

async function resolveVar(page, name) {
  return page.evaluate((n) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + n + ')';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
}


async function railChipReport(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="rail-chip"]')).map((chip) => {
      const label = chip.querySelector('.rail-label');
      const count = chip.querySelector('[data-testid="rail-count"]');
      const treatment = chip.querySelector('[data-testid="rail-treatment"]');
      return {
        type: chip.dataset.type,
        tag: chip.tagName,
        childCount: chip.children.length,
        child0: chip.children[0] && chip.children[0].className,
        child0Tag: chip.children[0] && chip.children[0].tagName,
        child1: chip.children[1] && chip.children[1].className,
        child1Tag: chip.children[1] && chip.children[1].tagName,
        child2: chip.children[2] && chip.children[2].className,
        child2Tag: chip.children[2] && chip.children[2].tagName,
        strayText: Array.from(chip.childNodes).filter(
          (n) => n.nodeType === 3 && n.textContent.trim() !== ''
        ).length,
        text: chip.textContent,
        label: label ? label.textContent : null,
        countText: count ? count.textContent : null,
        treatmentText: treatment ? treatment.textContent.trim() : null,
        metaCount: chip.querySelectorAll('[data-testid="rail-meta"]').length,
        ruleCount: chip.querySelectorAll('[data-testid="rail-rule"]').length,
        gridColumns: getComputedStyle(chip).gridTemplateColumns,
        alignItems: getComputedStyle(chip).alignItems,
        chipRectLeft: chip.getBoundingClientRect().left,
        chipRectRight: chip.getBoundingClientRect().right,
        countTop: count.getBoundingClientRect().top,
        countBottom: count.getBoundingClientRect().bottom,
        treatmentTop: treatment ? treatment.getBoundingClientRect().top : null,
        labelLineCount: (() => {
          if (!label || !label.firstChild) return -1;
          const r = document.createRange();
          r.selectNodeContents(label);
          return r.getClientRects().length;
        })(),
        labelFirstLineTop: (() => {
          if (!label || !label.firstChild) return -1;
          const r = document.createRange();
          r.selectNodeContents(label);
          return r.getClientRects()[0].top;
        })(),
      };
    })
  );
}

async function loadTickets(page) {
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
    await window.__pii.whenIdle();
  });
}

function expectRowStructure(chip, mutedColor) {
  expect(chip.tag, chip.type).toBe('BUTTON');
  expect(chip.childCount, chip.type).toBe(3);
  expect(chip.child0Tag, chip.type).toBe('SPAN');
  expect(chip.child0, chip.type).toBe('rail-label');
  expect(chip.child1Tag, chip.type).toBe('SPAN');
  expect(chip.child1, chip.type).toBe('rail-count');
  expect(chip.child2Tag, chip.type).toBe('SPAN');
  expect(chip.child2, chip.type).toBe('rail-treatment');
  expect(chip.strayText, chip.type).toBe(0);
  expect(chip.metaCount, chip.type).toBe(0);
  expect(chip.ruleCount, chip.type).toBe(0);
  expect(chip.alignItems, chip.type).toBe('start');
  expect(chip.gridColumns.split(' ').length, chip.type).toBe(2);
  expect(chip.treatmentTop, chip.type).toBeGreaterThanOrEqual(chip.countBottom - 1);
  expect(Math.abs(chip.countTop - chip.labelFirstLineTop), chip.type).toBeLessThanOrEqual(2);
  expect(chip.treatmentText, chip.type).toBeTruthy();
}

test('wordmark is styled as the product name in light and dark', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  try {
    for (const theme of ['light', 'dark']) {
      await setTheme(page, theme);
      const ink = await resolveVar(page, '--ink');
      const tok = await resolveVar(page, '--tok');
      const style = await page.evaluate(() => {
        const el = document.getElementById('app-name');
        const cs = getComputedStyle(el);
        const svg = el.querySelector('svg');
        return {
          color: cs.color,
          fontWeight: cs.fontWeight,
          textDecorationLine: cs.textDecorationLine,
          display: cs.display,
          svgColor: svg ? getComputedStyle(svg).color : null,
        };
      });
      expect(style.color).toBe(ink);
      expect(style.fontWeight).toBe('600');
      expect(style.textDecorationLine).toBe('none');
      expect(['inline-flex', 'flex']).toContain(style.display);
      expect(style.svgColor).toBe(tok);
      await expect(page.getByTestId('app-name')).toHaveText('Simple PII');
      if (theme === 'light') expect(style.color).not.toBe(tok);

      await page.hover('[data-testid="app-name"]');
      const hoverDeco = await page.evaluate(
        () => getComputedStyle(document.getElementById('app-name')).textDecorationLine
      );
      expect(hoverDeco).toBe('none');
      await page.mouse.move(0, 0);

      await page.evaluate(() => {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      });
      let focused = false;
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press('Tab');
        focused = await page.evaluate(() => document.activeElement.id === 'app-name');
        if (focused) break;
      }
      expect(focused).toBe(true);
      const focus = await page.evaluate(() => {
        const el = document.getElementById('app-name');
        const cs = getComputedStyle(el);
        return {
          focusVisible: el.matches(':focus-visible'),
          outlineStyle: cs.outlineStyle,
          outlineWidth: cs.outlineWidth,
          outlineColor: cs.outlineColor,
        };
      });
      expect(focus.focusVisible).toBe(true);
      expect(focus.outlineStyle).toBe('solid');
      expect(focus.outlineWidth).toBe('2px');
      expect(focus.outlineColor).toBe(tok);
      await page.evaluate(() => document.activeElement.blur());

      await shot(page, 'ui-e37-header-' + theme + '.png');
    }
    problems();
  } finally {
    await context.close();
  }
});

test('every Numbers and secrets row is one line of two cells at 1440', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  try {
    await loadTickets(page);
    const muted = await resolveVar(page, '--muted');
    const chips = await railChipReport(page);
    expect(chips.length).toBeGreaterThan(0);
    const card = chips.find((c) => c.type === 'CARD_NUMBER');
    expect(card).toBeTruthy();
    for (const chip of chips) {
      expectRowStructure(chip, muted);
      expect(chip.labelLineCount, chip.type).toBe(1);
    }
    expect(card.label).toBe('Card number');
    expect(card.countText).toBe('2 found');
    expect(card.treatmentText).toBe('Masked');
    await shot(page, 'ui-e37-rows-1440.png');
    problems();
  } finally {
    await context.close();
  }
});

test('row structure and alignment hold at 1024 and 390', async ({ browser }) => {
  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ]) {
    const { context, page, problems } = await openPage(browser, viewport);
    try {
      await loadTickets(page);
      await ensureRailOpen(page);
      await expect(page.locator('[data-testid="rail"]')).toBeVisible();
      const muted = await resolveVar(page, '--muted');
      const chips = await railChipReport(page);
      expect(chips.length).toBeGreaterThan(0);
      for (const chip of chips) expectRowStructure(chip, muted);
      if (viewport.width === 390) await shot(page, 'ui-e37-rows-390.png');
      problems();
    } finally {
      await context.close();
    }
  }
});

test('rail label wraps and the treatment stays on the second line', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
  try {
    await loadTickets(page);
    await ensureRailOpen(page);
    await page.evaluate(() => {
      const chip = document.querySelector('[data-testid="rail-chip"]');
      const label = chip.querySelector('.rail-label');
      label.textContent = 'Password or secret key '.repeat(8).trim();
      chip.scrollIntoView({ block: 'center' });
    });
    const chips = await railChipReport(page);
    const chip = chips[0];
    expect(chip.treatmentTop).toBeGreaterThan(chip.countTop);
    expect(Math.abs(chip.countTop - chip.labelFirstLineTop)).toBeLessThanOrEqual(2);
    expect(chip.labelLineCount).toBeGreaterThan(1);
    const style = await page.evaluate(() => {
      const chipEl = document.querySelector('[data-testid="rail-chip"]');
      const label = chipEl.querySelector('.rail-label');
      const rail = document.querySelector('#rail').getBoundingClientRect();
      const box = chipEl.getBoundingClientRect();
      const cs = getComputedStyle(label);
      return {
        textOverflow: cs.textOverflow,
        inside: box.left >= rail.left - 1 && box.right <= rail.right + 1,
      };
    });
    expect(style.textOverflow).not.toBe('ellipsis');
    expect(style.inside).toBe(true);
    problems();
  } finally {
    await context.close();
  }
});
