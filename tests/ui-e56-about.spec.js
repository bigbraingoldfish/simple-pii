// UI-E56 — About and safety rebuilt: promise cards with the proof first, what
// each choice does, grouped findings, what stays on this computer, security
// details folded away, and the treatment-help link from the choices rail.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { ABOUT_EXAMPLES } from '../src/ui/about-examples.js';
import { maskValue } from '../src/engine/treat.js';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8')
);

const RAIL_CAPTION =
  'Card, bank, password, Social Security and National Insurance numbers never get placeholders, so they can never come back into an AI answer. Masked numbers keep the last 4 digits.';

const TOC_TARGETS = [
  'how',
  'choices',
  'checks',
  'not-checked',
  'work',
  'storage',
  'security',
  'version',
];

async function openPage(browser, { width = 1280, height = 900, colorScheme = 'light' } = {}) {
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
  const problems = ({ allowCsp = false } = {}) => {
    const allowed = allowCsp
      ? consoleErrors.filter((text) => text.includes('Content Security Policy'))
      : [];
    expect(consoleErrors).toEqual(allowed);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, problems };
}

async function goAbout(page) {
  await page.evaluate(() => {
    location.hash = '#/about';
  });
  await expect(page.getByTestId('screen-about')).toBeVisible();
}

test('about page leads with three promise cards and the proof', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  await expect(page.locator('.about h1')).toHaveText('About and safety');

  const shape = await page.evaluate(() =>
    Array.from(document.querySelector('.about').children).map(
      (el) => el.tagName + (el.className ? '.' + el.className.split(' ').join('.') : '')
    )
  );
  expect(shape).toEqual(['H1', 'P.about-lede', 'DIV.about-promises', 'DIV.about-grid']);

  const cards = page.getByTestId('promise-card');
  await expect(cards).toHaveCount(3);
  const titles = await cards.locator('h3').allTextContents();
  expect(titles).toEqual(['Nothing leaves this tab', 'You check every change', 'It can miss things']);

  await expect(page.locator('#privacy')).toHaveAttribute('data-testid', 'promise-card');
  const button = page.locator('#privacy-test');
  await expect(button).toHaveText('Try to send a test request');
  expect(await page.locator('#privacy').locator('#privacy-test').count()).toBe(1);

  const result = page.locator('#privacy-result');
  await expect(result).toHaveClass(/status-pill/);
  await expect(result).toHaveAttribute('role', 'status');
  await expect(result).toHaveText('');

  await button.click();
  await expect(result).toHaveText("Blocked. This page isn't allowed to connect to the internet.", {
    timeout: 10000,
  });
  await expect(result).toHaveAttribute('data-state', 'blocked');

  const violation = await page.evaluate(() => window.__pii.lastViolation);
  expect(violation && violation.directive).toBe('connect-src');

  problems({ allowCsp: true });
  await context.close();
});

test('what each choice does table matches the PRD', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  await expect(page.locator('#choices')).toBeVisible();
  await expect(page.locator('#choices-title')).toHaveText('What each choice does');

  const table = page.locator('table[data-testid="choices-table"]');
  const headers = await table.locator('thead th').allTextContents();
  expect(headers).toEqual([
    'Choice',
    'Example (email)',
    'AI can tell people apart?',
    'Can be put back?',
    'Use when',
  ]);

  const rows = await table.locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => ({
      choice: tr.getAttribute('data-choice'),
      cells: Array.from(tr.querySelectorAll('td')).map((td) => td.textContent),
    }))
  );
  expect(rows).toEqual([
    {
      choice: 'placeholder',
      cells: ['Placeholder', '[EMAIL_1]', 'Yes', 'Yes', 'counting, joining, follow-ups'],
    },
    {
      choice: 'mask',
      cells: ['Mask', 'm***@example.com', 'Not reliably', 'No', "readability matters, identity doesn't"],
    },
    {
      choice: 'remove',
      cells: ['Remove', '[EMAIL REMOVED]', 'No', 'No', 'the value is never needed'],
    },
    {
      choice: 'keep',
      cells: ['Keep', 'as written', 'Yes', 'Not needed', "the value isn't personal"],
    },
  ]);

  await expect(page.getByTestId('about-numbers-caption')).toHaveText(RAIL_CAPTION);

  problems();
  await context.close();
});

test('what it finds groups every type with its default and example output', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  const headings = await page.locator('#checks h3').allTextContents();
  expect(headings).toEqual(['People and contact details', 'Numbers and secrets']);

  const people = rules.catalog.filter((c) => c.prefix != null);
  const numbers = rules.catalog.filter((c) => c.prefix == null);
  expect(people).toHaveLength(10);
  expect(numbers).toHaveLength(11);

  await expect(page.locator('table[data-testid="checks-people"] tbody tr')).toHaveCount(10);
  await expect(page.locator('table[data-testid="checks-numbers"] tbody tr')).toHaveCount(11);

  const dataTypes = await page
    .locator('#checks tbody tr')
    .evaluateAll((trs) => trs.map((tr) => tr.getAttribute('data-type')));
  expect(dataTypes).toEqual([...people, ...numbers].map((c) => c.type));

  const byType = {};
  for (const tableId of ['checks-people', 'checks-numbers']) {
    const rows = await page
      .locator(`table[data-testid="${tableId}"] tbody tr`)
      .evaluateAll((trs) =>
        trs.map((tr) => ({
          type: tr.getAttribute('data-type'),
          cells: Array.from(tr.querySelectorAll('td')).map((td) => td.textContent),
        }))
      );
    for (const row of rows) byType[row.type] = row.cells;
  }

  const labels = { placeholder: 'Placeholder', mask: 'Mask', remove: 'Remove' };
  for (const cat of rules.catalog) {
    const expected =
      cat.default === 'placeholder'
        ? '[' + cat.prefix + '_1]'
        : cat.default === 'remove'
          ? '[' + cat.removeLabel + ' REMOVED]'
          : maskValue(cat.type, ABOUT_EXAMPLES[cat.type]);
    expect(byType[cat.type]).toEqual([cat.label, labels[cat.default], expected]);
  }

  expect(byType.EMAIL[2]).toBe('[EMAIL_1]');
  expect(byType.NAME[2]).toBe('[NAME_1]');
  expect(byType.CARD_NUMBER[2]).toBe('**** **** **** 1111');
  expect(byType.SSN[2]).toBe('[SSN REMOVED]');
  expect(byType.POSTCODE[2]).toBe('627**-****');
  expect(byType.DOB[2]).toBe('1985-**-**');
  expect(byType.IBAN[2]).toBe('******************5432');

  expect(Object.keys(ABOUT_EXAMPLES).sort()).toEqual([
    'BANK_ACCOUNT',
    'BANK_CODE',
    'CARD_NUMBER',
    'DOB',
    'GIFT_CARD',
    'IBAN',
    'POSTCODE',
  ]);

  problems();
  await context.close();
});

test('what is not checked is an attention callout and work keeps only paragraph 1', async ({
  browser,
}) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  const calloutColor = await page.evaluate(() => {
    const section = document.getElementById('not-checked');
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.borderLeft = '3px solid var(--attn)';
    document.body.appendChild(probe);
    const result = {
      section: getComputedStyle(section).borderLeftColor,
      probe: getComputedStyle(probe).borderLeftColor,
    };
    probe.remove();
    return result;
  });
  expect(calloutColor.section).toBe(calloutColor.probe);

  const items = await page.locator('#not-checked-list li').allTextContents();
  expect(items).toEqual(rules.notices.notChecked);
  await expect(page.locator('#not-checked')).toContainText(rules.notices.noFindingsWarning);

  const workText = await page.locator('#work').textContent();
  expect(workText).toContain(rules.notices.notice.paragraphs[1]);
  expect(workText).not.toContain(rules.notices.notice.paragraphs[0]);
  expect(workText).not.toContain(rules.notices.notice.paragraphs[2]);
  expect(workText).not.toContain(rules.notices.workReminder);

  const checklist = await page.locator('#work-checklist li').allTextContents();
  expect(checklist).toEqual(rules.notices.workChecklist);

  problems();
  await context.close();
});

test('what stays on this computer lists the stored settings', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  await expect(page.getByTestId('never-stored')).toHaveText(
    'Never stored: your files, the values found, or the list of swaps.'
  );

  const table = page.locator('table[data-testid="storage-table"]');
  const headers = await table.locator('thead th').allTextContents();
  expect(headers).toEqual(['Item', "Why it's kept", 'How to clear']);

  const rows = await table.locator('tbody tr').evaluateAll((trs) =>
    trs.map((tr) => ({
      key: tr.getAttribute('data-key'),
      cells: Array.from(tr.querySelectorAll('td')).map((td) => td.textContent),
    }))
  );
  expect(rows.map((r) => r.key)).toEqual([
    'simple-pii:notice:v1',
    'simple-pii:theme',
    'simple-pii:tour:v1',
    'simple-pii:choices:v1',
  ]);
  for (const row of rows) {
    expect(row.cells[2]).toContain('Clear everything saved on this computer');
  }
  const storageText = await page.locator('#storage').textContent();
  expect(storageText).toContain('localStorage');

  problems();
  await context.close();
});

test('security facts are folded in a details element', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await goAbout(page);

  const security = page.locator('#security');
  expect(await security.evaluate((el) => el.tagName)).toBe('DETAILS');
  expect(await security.evaluate((el) => el.hasAttribute('open'))).toBe(false);
  await expect(page.locator('#csp-text')).toBeHidden();
  expect(await security.locator('summary').textContent()).toContain('For security teams');

  await security.locator('summary').click();
  await expect(page.locator('#csp-text')).toBeVisible();
  const cspMeta = await page.evaluate(
    () =>
      document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  );
  await expect(page.locator('#csp-text')).toHaveText(cspMeta);

  const securityText = await security.textContent();
  expect(securityText).toContain('AES-GCM');
  expect(securityText).toContain('PBKDF2');
  expect(securityText).toContain('600,000');
  expect(securityText).toContain('SHA-256');
  expect(securityText).not.toContain('simple-pii:theme');

  problems();
  await context.close();
});

test('about is a 68ch column with a sticky contents list on desktop', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  await goAbout(page);

  const fontSize = await page.evaluate(
    () => getComputedStyle(document.querySelector('.about')).fontSize
  );
  expect(fontSize).toBe('16px');

  const widthCheck = await page.evaluate(() => {
    const body = document.querySelector('.about-body');
    const probe = document.createElement('span');
    probe.style.cssText = 'width: 68ch; position: absolute; visibility: hidden;';
    body.appendChild(probe);
    const result = {
      body: body.getBoundingClientRect().width,
      probe: probe.getBoundingClientRect().width,
    };
    probe.remove();
    return result;
  });
  expect(widthCheck.body).toBeLessThanOrEqual(widthCheck.probe + 1);

  const toc = page.locator('#about-toc');
  const tocStyle = await toc.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { position: cs.position, display: cs.display };
  });
  expect(tocStyle.position).toBe('sticky');
  expect(tocStyle.display).not.toBe('none');

  const targets = await toc
    .locator('a')
    .evaluateAll((links) => links.map((a) => a.getAttribute('data-target')));
  expect(targets).toEqual(TOC_TARGETS);

  const gutterLeft = await page.evaluate(() => {
    const gut = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter'));
    const left = document.querySelector('.about-grid').getBoundingClientRect().left;
    return { gut, left };
  });
  expect(Math.abs(gutterLeft.left - gutterLeft.gut)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1280, height: 900 });
  const gutterLeft1280 = await page.evaluate(() => {
    const gut = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter'));
    const left = document.querySelector('.about-grid').getBoundingClientRect().left;
    return { gut, left };
  });
  expect(Math.abs(gutterLeft1280.left - gutterLeft1280.gut)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('#about-toc a[data-target="choices"]').click();
  await expect(page.locator('#choices')).toBeInViewport();
  expect(await page.evaluate(() => location.hash)).toBe('#/about');
  await expect(page.getByTestId('screen-about')).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'test-results/ui-e56-about-1440-light.png', fullPage: true });

  await page.setViewportSize({ width: 1024, height: 800 });
  const toc1024 = await page.evaluate(() => getComputedStyle(document.querySelector('#about-toc')).display);
  expect(toc1024).toBe('none');
  const sideways = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth;
  });
  expect(sideways).toBe(false);

  problems();
  await context.close();
});

test('about fits a 390px phone', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 390, height: 844 });
  await goAbout(page);

  const sideways = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth;
  });
  expect(sideways).toBe(false);

  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#about-toc')).display)).toBe(
    'none'
  );

  const cards = await page
    .getByTestId('promise-card')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: r.top, left: r.left })));
  expect(cards).toHaveLength(3);
  expect(cards[0].top).toBeLessThan(cards[1].top);
  expect(cards[1].top).toBeLessThan(cards[2].top);
  expect(Math.abs(cards[0].left - cards[1].left)).toBeLessThanOrEqual(1);
  expect(Math.abs(cards[1].left - cards[2].left)).toBeLessThanOrEqual(1);

  const h1Left = await page.evaluate(() => document.querySelector('.about h1').getBoundingClientRect().left);
  expect(Math.abs(h1Left - 16)).toBeLessThanOrEqual(1);

  const wraps = await page.locator('.about-table-wrap').evaluateAll((els) =>
    els.map((el) => ({
      right: el.getBoundingClientRect().right,
      overflowX: getComputedStyle(el).overflowX,
      hasTable: !!el.querySelector('table'),
    }))
  );
  expect(wraps.length).toBeGreaterThan(0);
  for (const wrap of wraps) {
    expect(wrap.hasTable).toBe(true);
    expect(wrap.overflowX).toBe('auto');
    expect(wrap.right).toBeLessThanOrEqual(390 + 1);
  }

  await page.screenshot({ path: 'test-results/ui-e56-about-390.png', fullPage: true });

  problems();
  await context.close();
});

test('the treatment panel links to the choices table', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);
  await page.evaluate(async () => {
    await window.__pii.loadSample('tickets');
  });
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });

  await page
    .locator('[data-testid="rail-type"][data-type="EMAIL"] [data-testid="rail-type-head"]')
    .click();
  const help = page.locator('[data-testid="treatment-help"]');
  await expect(help).toBeVisible();
  expect(await page.locator('[data-testid="treatment-panel"] [data-testid="treatment-help"]').count()).toBe(1);
  await expect(help).toHaveText('Which should I use?');
  expect(await help.getAttribute('href')).toBe('#/about');

  // One-treatment types never open a panel, so they never show the link.
  for (const type of ['SECRET', 'CARD_CVV', 'PIN']) {
    const count = await page
      .locator(`[data-testid="rail-type"][data-type="${type}"] [data-testid="treatment-help"]`)
      .count();
    expect(count).toBe(0);
  }

  await help.click();
  await expect(page.getByTestId('screen-about')).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('#/about');
  await expect(page.locator('#choices')).toBeInViewport();

  problems();
  await context.close();
});

test('home and settings copy match round 8', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser);

  await expect(page.getByTestId('demo-card').locator('.start-demo-title')).toHaveText(
    'What the AI sees'
  );

  await page.getByTestId('settings-open').click();
  const rulesSection = page.locator('[data-testid="settings-section-rules"]');
  await expect(rulesSection).toBeVisible();
  const text = await rulesSection.textContent();
  const sentence =
    'Share how your team treats each type: export a rules file and send it to colleagues, who import it here.';
  expect(text.split(sentence).length - 1).toBe(1);
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();

  problems();
  await context.close();
});

test('dark theme keeps About readable', async ({ browser }) => {
  const { context, page, problems } = await openPage(browser, { width: 1440, height: 900 });
  await goAbout(page);

  const lightBg = await page.evaluate(
    () => getComputedStyle(document.querySelector('.promise-card')).backgroundColor
  );

  const probe = async (prop, varName) => {
    return page.evaluate(
      ([p, v]) => {
        const el = document.createElement('div');
        el.style.position = 'absolute';
        el.style.visibility = 'hidden';
        el.style[p] = `var(${v})`;
        document.body.appendChild(el);
        const value = getComputedStyle(el)[p];
        el.remove();
        return value;
      },
      [prop, varName]
    );
  };

  await setTheme(page, 'dark');
  await goAbout(page);

  const darkBg = await page.evaluate(
    () => getComputedStyle(document.querySelector('.promise-card')).backgroundColor
  );
  expect(darkBg).not.toBe(lightBg);
  expect(darkBg).toBe(await probe('backgroundColor', '--surface'));

  const thBg = await page.evaluate(
    () => getComputedStyle(document.querySelector('.about-table th')).backgroundColor
  );
  expect(thBg).toBe(await probe('backgroundColor', '--raised'));

  const sideways = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth;
  });
  expect(sideways).toBe(false);

  await page.screenshot({ path: 'test-results/ui-e56-about-1440-dark.png', fullPage: true });

  problems();
  await context.close();
});
