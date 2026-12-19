// UI-E32: selecting a type in the rail filters plain text lines and JSON Lines
// records, and outlines matching values in a single JSON document without
// hiding anything.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_DIR = path.resolve(HERE, '../fixtures/samples');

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

async function loadText(page, name, text) {
  await page.evaluate(([n, t]) => window.__pii.loadText(n, t), [name, text]);
  await page.evaluate(() => window.__pii.whenIdle());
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

async function outlineStyles(page, scope) {
  return page.locator(scope + ' [data-testid="hl"], ' + scope + ' [data-testid="out"]').evaluateAll((els) =>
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

function checkOutline(hits, type, ink) {
  const mine = hits.filter((h) => h.type === type);
  for (const hit of mine) {
    expect(hit.typeHit, 'type-hit class for ' + type).toBe(true);
    expect(hit.style, 'outline style for ' + type).toBe('none');
    expect(hit.radius, 'radius for ' + type).toBe('3px');
    expect(hit.boxShadow, 'box shadow for ' + type).toMatch(/0px 0px 0px 2px/);
    expect(hit.boxShadow, 'box shadow ink for ' + type).toContain(ink);
    expect(hit.break, 'decoration break for ' + type).toBe('clone');
  }
  for (const hit of hits.filter((h) => h.type !== type)) {
    expect(hit.style, 'no outline for ' + hit.type).toBe('none');
    expect(hit.boxShadow, 'no box shadow for ' + hit.type).toBe('none');
  }
}

const NOTE_TEXT = 'Call 312-555-0148 today.\nNo number here.\nOr 312-555-0199 later.\n';

test.describe('UI-E32 find what you click in documents', () => {
  test('plain text: Phone number shows only the lines that hold it, in both panes', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    const ink = await resolvedColor(page, '--ink');
    await loadText(page, 'note.txt', NOTE_TEXT);
    await showView(page, 'original');
    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());

    await expect(page.locator(railSelector('PHONE')).first()).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-testid="type-filter"]')).toHaveText(
      'Showing 2 lines with Phone number'
    );

    const docLines = page.locator('#doc [data-testid="doc-line"]');
    await expect(docLines).toHaveCount(2);
    expect(
      await docLines.evaluateAll((els) => els.map((el) => el.dataset.line))
    ).toEqual(['1', '3']);
    expect(await docLines.nth(0).textContent()).toContain('Call ');
    expect(await docLines.nth(1).textContent()).toContain('Or ');
    await expect(page.locator('#doc')).not.toContainText('No number here.');
    await expect(docLines.nth(0).locator('[data-type="PHONE"]')).toHaveCount(1);
    await expect(docLines.nth(1).locator('[data-type="PHONE"]')).toHaveCount(1);
    checkOutline(await outlineStyles(page, '#doc'), 'PHONE', ink);

    await expect(page.locator('[data-testid="hl"][data-type="PHONE"]')).toHaveCount(2);

    await showView(page, 'clean');
    await expect(page.locator('#doc [data-testid="out"][data-type="PHONE"]')).toHaveCount(2);

    await showView(page, 'split');
    for (const pane of ['doc-original', 'doc-clean']) {
      const lines = page.locator('[data-testid="' + pane + '"] [data-testid="doc-line"]');
      await expect(lines).toHaveCount(2);
      expect(
        await lines.evaluateAll((els) => els.map((el) => el.dataset.line))
      ).toEqual(['1', '3']);
      await expect(lines.nth(0).locator('[data-type="PHONE"]')).toHaveCount(1);
      await expect(lines.nth(1).locator('[data-type="PHONE"]')).toHaveCount(1);
      checkOutline(await outlineStyles(page, '[data-testid="' + pane + '"]'), 'PHONE', ink);
    }

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="type-filter"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(0);
    expect(await page.locator('[data-testid="doc-original"]').textContent()).toBe(NOTE_TEXT);
    expect(await page.locator('[data-testid="doc-original"]').textContent()).toContain(
      'No number here.'
    );

    problems();
    await context.close();
  });

  test('JSON Lines: selecting a type shows only the records that hold it', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    const ink = await resolvedColor(page, '--ink');
    const JSONL =
      '{"n":"a","p":"312-555-0148"}\n{"n":"b","p":"none"}\n{"n":"c","p":"312-555-0199"}\n';
    await loadText(page, 'people.jsonl', JSONL);
    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());

    await expect(page.locator('[data-testid="type-filter"]')).toHaveText(
      'Showing 2 records with Phone number'
    );
    const blocks = page.locator('#doc [data-testid="doc-block"]');
    await expect(blocks).toHaveCount(2);
    expect(
      await blocks.evaluateAll((els) => els.map((el) => el.dataset.record))
    ).toEqual(['1', '3']);
    await expect(blocks.nth(0).locator('[data-type="PHONE"]')).toHaveCount(1);
    await expect(blocks.nth(1).locator('[data-type="PHONE"]')).toHaveCount(1);
    checkOutline(await outlineStyles(page, '#doc'), 'PHONE', ink);

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-block"]')).toHaveCount(3);
    await expect(page.locator('[data-testid="type-filter"]')).toHaveCount(0);

    problems();
    await context.close();
  });

  test('JSON document: no content is hidden, values are outlined, the count matches', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    const ink = await resolvedColor(page, '--ink');
    const raw = fs
      .readFileSync(path.join(SAMPLE_DIR, 'chat-transcripts.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    const JSON_TEXT = '[' + raw.join(',') + ']';
    await loadText(page, 'chat-transcripts.json', JSON_TEXT);
    await showView(page, 'original');

    const counts = {};
    const order = [];
    const dets = await page.evaluate(() => window.__pii.detections());
    for (const d of dets) {
      if (!(d.type in counts)) {
        counts[d.type] = 0;
        order.push(d.type);
      }
      counts[d.type] += 1;
    }
    let chosen = null;
    let best = 0;
    for (const t of order) {
      if (counts[t] > best) {
        best = counts[t];
        chosen = t;
      }
    }
    expect(chosen).not.toBeNull();

    const label = (await page.locator(railSelector(chosen)).first().locator('.rail-label').textContent()).trim();
    await page.locator(railSelector(chosen)).first().click();
    await page.evaluate(() => window.__pii.whenIdle());

    expect(await page.locator('#doc').textContent()).toBe(JSON_TEXT);
    const values = page.locator('#doc [data-type="' + chosen + '"]');
    await expect(values).toHaveCount(best);
    await expect(page.locator('#doc [data-type="' + chosen + '"]:not(.type-hit)')).toHaveCount(0);
    checkOutline(await outlineStyles(page, '#doc'), chosen, ink);

    const expected = best === 1 ? '1 value of ' + label + ' outlined' : fmt(best) + ' values of ' + label + ' outlined';
    await expect(page.locator('[data-testid="type-filter"]')).toHaveText(expected);

    await page.locator(railSelector(chosen)).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="type-filter"]')).toHaveCount(0);
    expect(await page.locator('#doc').textContent()).toBe(JSON_TEXT);

    problems();
    await context.close();
  });

  test('a long JSON document scrolls the first outlined value into view', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    const items = [];
    for (let i = 1; i <= 200; i += 1) {
      items.push({ n: 'row ' + i, p: i === 150 ? '312-555-0148' : 'nothing here' });
    }
    const JSON_TEXT = JSON.stringify(items);
    await loadText(page, 'long.json', JSON_TEXT);

    const phone = page.locator('#doc [data-type="PHONE"]').first();
    await expect(phone).toHaveCount(1);
    const before = await phone.evaluate((el) => el.getBoundingClientRect().top);
    expect(before).toBeGreaterThan(900);

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());

    await expect(page.locator('[data-testid="type-filter"]')).toHaveText(
      '1 value of Phone number outlined'
    );
    const rect = await page
      .locator('#doc [data-type="PHONE"]')
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, innerHeight: window.innerHeight };
      });
    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(rect.innerHeight);

    problems();
    await context.close();
  });

  test('clearing works as in UI-E31 for documents', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadText(page, 'note.txt', NOTE_TEXT);
    await showView(page, 'original');

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(2);
    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(0);
    expect(await page.locator('#doc').textContent()).toBe(NOTE_TEXT);

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(2);
    await page.locator('#doc').focus();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="type-filter"]')).toHaveCount(0);
    expect(await page.locator('#doc').textContent()).toBe(NOTE_TEXT);

    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(2);
    await loadSample(page, 'email');
    await showView(page, 'original');
    await expect(page.locator('[data-testid="type-filter"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(0);
    const emailText = fs.readFileSync(path.join(SAMPLE_DIR, 'email-thread.txt'), 'utf8');
    expect(await page.locator('[data-testid="doc"]').textContent()).toBe(emailText);

    const JSONL =
      '{"n":"a","p":"312-555-0148"}\n{"n":"b","p":"none"}\n{"n":"c","p":"312-555-0199"}\n';
    await loadText(page, 'people.jsonl', JSONL);
    await page.locator(railSelector('PHONE')).first().click();
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-block"]')).toHaveCount(2);
    await page.locator('#doc').focus();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__pii.whenIdle());
    await expect(page.locator('[data-testid="doc-block"]')).toHaveCount(3);

    problems();
    await context.close();
  });

  test('unfiltered documents keep their earlier markup', async ({ browser }) => {
    const { context, page, problems } = await openPage(browser);
    await loadText(page, 'note.txt', NOTE_TEXT);
    await showView(page, 'original');
    expect(await page.locator('pre[data-testid="doc"]').textContent()).toBe(NOTE_TEXT);
    await expect(page.locator('[data-testid="doc-line"]')).toHaveCount(0);

    await loadSample(page, 'chats');
    await expect(page.locator('[data-testid="doc-block"]')).toHaveCount(5);
    await expect(page.locator('#doc .type-hit')).toHaveCount(0);

    const raw = fs
      .readFileSync(path.join(SAMPLE_DIR, 'chat-transcripts.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    const JSON_TEXT = '[' + raw.join(',') + ']';
    await loadText(page, 'chat-transcripts.json', JSON_TEXT);
    await showView(page, 'original');
    expect(await page.locator('[data-testid="doc"]').textContent()).toBe(JSON_TEXT);
    await expect(page.locator('#doc .type-hit')).toHaveCount(0);

    problems();
    await context.close();
  });
});
