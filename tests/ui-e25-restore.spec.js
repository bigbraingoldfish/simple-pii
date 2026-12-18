import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

async function openTestPage(browser, viewport) {
  const context = await browser.newContext({
    viewport: viewport || { width: 1280, height: 800 },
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

async function downloadTo(page, testId) {
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId(testId).click(),
  ]);
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { name: dl.suggestedFilename(), buffer: Buffer.concat(chunks) };
}

async function decideRequired(page) {
  const needs = page.getByTestId('needs-you');
  if (await needs.isVisible().catch(() => false)) {
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
}

async function loadTickets(page) {
  await page.evaluate(() => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function saveKeyFromCustomers(browser) {
  const { context, page, problems } = await openTestPage(browser);
  await page.evaluate(() => window.__pii.loadSample('customers'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await decideRequired(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  await downloadTo(page, 'download-clean');
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();
  await page.getByTestId('key-pass-1').fill('correct horse battery');
  await page.getByTestId('key-pass-2').fill('correct horse battery');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  problems();
  await context.close();
  return Buffer.concat(chunks);
}


async function ignoreNonPlaceholder(page, id) {
  await page.evaluate(
    async (id) => {
      const PLACEHOLDER_TYPES = ['EMAIL', 'PHONE', 'ADDRESS', 'ID', 'URL', 'NAME', 'IP'];
      const treatments = window.__pii.treatments();
      for (let guard = 0; guard < 1000; guard += 1) {
        const d = window.__pii.detections(id).find((x) => {
          if (x.status === 'ignored') return false;
          const t = treatments[x.type];
          const isPlaceholder = PLACEHOLDER_TYPES.includes(x.type) && t === 'placeholder';
          return !isPlaceholder;
        });
        if (!d) break;
        await window.__pii.decide(d.id, 'ignore', id);
      }
      await window.__pii.whenIdle();
    },
    id
  );
}

test('(a) a fresh tab says there is nowhere to restore from', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(page.getByTestId('restore-heading')).toHaveText('Put real values back');
  await expect(page.getByTestId('restore-output')).toHaveText(
    'Nothing to put back yet. Clean a file in this tab, or use a saved restore key.'
  );
  await expect(page.getByTestId('restore-pick')).toBeDisabled();
  await expect(page.getByTestId('restore-pick-reason')).toBeVisible();
  await expect(page.getByTestId('restore-pick-reason')).toHaveText(
    'Clean a file in this tab, or use a saved restore key.'
  );
  await expect(page.getByTestId('restore-source')).toBeHidden();
  await expect(page.getByTestId('restore-key-link')).toBeVisible();
  await expect(page.getByTestId('restore-results')).toBeHidden();
  await expect(page.getByTestId('restore-source-select')).toBeHidden();
  expect(await page.getByTestId('restore-run').count()).toBe(0);
  expect(await page.getByTestId('map-session').count()).toBe(0);
  expect(await page.getByTestId('map-key').count()).toBe(0);
  const visiblePrimary = page.locator('[data-testid="screen-restore"] .btn-primary:visible');
  await expect(visiblePrimary).toHaveCount(1);
  await expect(visiblePrimary.first()).toHaveAttribute('data-testid', 'restore-copy');
  fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
  await page.screenshot({
    path: '.autodev/pipeline/visual-smoke/UI-E25-restore-default.png',
    fullPage: true,
  });
  problems();
  await context.close();
});

test('(b) a reply fills what it can and names what it cannot', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
  await expect(page.getByTestId('restore-source')).toContainText('70');

  await page.getByTestId('restore-input').fill('Call [Name_1] about [NAME_40]');
  await expect(page.getByTestId('restore-output')).toHaveText(
    'Call Maria Gonzalez about [NAME_40]',
    { timeout: 500 }
  );
  const marks = page.locator('#restore-output mark.restore-hit');
  await expect(marks).toHaveCount(1);
  await expect(marks.first()).toHaveText('Maria Gonzalez');

  const restoreColours = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.backgroundColor = 'var(--tok-bg)';
    const tokBg = getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor = 'var(--mark)';
    const markBg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const hit = document.querySelector('#restore-output mark.restore-hit');
    const screen = document.getElementById('screen-restore');
    const usingMark = screen
      ? Array.from(screen.querySelectorAll('*')).some(
          (el) => getComputedStyle(el).backgroundColor === markBg
        )
      : false;
    return {
      hitBackground: hit ? getComputedStyle(hit).backgroundColor : null,
      tokBg,
      usingMark,
      hasMarkToken: Boolean(cs.getPropertyValue('--mark').trim()),
    };
  });
  expect(restoreColours.hitBackground).toBe(restoreColours.tokBg);
  expect(restoreColours.usingMark).toBe(false);

  await expect(page.getByTestId('restore-stats')).toHaveText('1 filled, 1 not recognised');
  await expect(page.getByTestId('restore-normalized')).toBeVisible();
  await expect(page.getByTestId('restore-normalized')).toContainText('[Name_1]');
  await expect(page.getByTestId('restore-unknown')).toBeVisible();
  await expect(page.getByTestId('restore-unknown')).toContainText('[NAME_40]');
  await expect(page.getByTestId('restore-unknown')).toContainText(
    "The AI changed it or it isn't in this file."
  );
  await expect(page.getByTestId('restore-mismatch')).toBeVisible();
  await expect(page.getByTestId('restore-mismatch')).toContainText(
    "Some placeholders don't belong to support-tickets.csv."
  );
  const items = page.locator('[data-testid="restore-results"] > li');
  await expect(items).toHaveCount(3);
  await expect(items.first()).toHaveAttribute('data-testid', 'restore-mismatch');
  fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
  await page.screenshot({
    path: '.autodev/pipeline/visual-smoke/UI-E25-restore-loaded.png',
    fullPage: true,
  });
  problems();
  await context.close();
});

test('(c) a key from another file is used only on request', async ({ browser }) => {
  const keyBuffer = await saveKeyFromCustomers(browser);
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');

  await page.getByTestId('restore-key-link').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();
  await expect(page.getByTestId('key-use')).toBeDisabled();
  await page.getByTestId('key-file').setInputFiles({
    name: 'support-tickets-restore-key-2026-03-02.json',
    mimeType: 'application/json',
    buffer: keyBuffer,
  });
  await page.getByTestId('key-pass').fill('correct horse battery');
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-status')).toContainText('Unlocked');
  await expect(page.getByTestId('key-status')).toContainText(
    'support-tickets-restore-key-2026-03-02.json'
  );
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
  await expect(page.getByTestId('restore-source-select')).toBeHidden();

  await page.getByTestId('key-use').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeHidden();
  const select = page.getByTestId('restore-source-select');
  await expect(select).toBeVisible();
  const options = await select.locator('option').allTextContents();
  expect(options.length).toBe(2);
  expect(options.some((t) => t.includes('support-tickets.csv'))).toBe(true);
  expect(options.some((t) => t.includes('support-tickets-restore-key'))).toBe(true);

  const fileOption = await select
    .locator('option')
    .evaluateAll((opts) =>
      (opts.find((o) => o.textContent.startsWith('support-tickets.csv')) || {}).value
    );
  await select.selectOption(fileOption);
  await expect(page.getByTestId('restore-source')).toContainText('support-tickets.csv');
  await expect(page.getByTestId('restore-source')).toContainText('cleaned in this tab');
  problems();
  await context.close();
});

test('(d) the panes sit side by side and stack on a phone', async ({ browser }) => {
  const { context, page, problems } = await openTestPage(browser);
  await loadTickets(page);
  await decideRequired(page);
  await page.getByTestId('nav-restore').click();

  const input = page.getByTestId('restore-input');
  const output = page.getByTestId('restore-output');
  await expect(input).toBeVisible();
  await expect(output).toBeVisible();
  const inBox = await input.boundingBox();
  const outBox = await output.boundingBox();
  expect(outBox.x).toBeGreaterThanOrEqual(inBox.x + inBox.width);
  expect(Math.abs(outBox.y - inBox.y)).toBeLessThan(40);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const inBox2 = await input.boundingBox();
  const outBox2 = await output.boundingBox();
  expect(outBox2.y).toBeGreaterThanOrEqual(inBox2.y + inBox2.height);

  await input.fill('Thanks [NAME_1]');
  await expect(output).toHaveText('Thanks Maria Gonzalez');
  await page.getByTestId('restore-copy').click();
  await page.waitForFunction(
    () => window.__pii.lastCopied === 'Thanks Maria Gonzalez'
  );
  expect(await page.evaluate(() => window.__pii.lastCopied)).toBe('Thanks Maria Gonzalez');
  problems();
  await context.close();
});

test('(e) a cleaned file comes back byte for byte through Restore a file', async ({
  browser,
}) => {
  const { context, page, problems } = await openTestPage(browser);
  const tickets = await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await page.evaluate(() => window.__pii.whenIdle());
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await decideRequired(page);
  await ignoreNonPlaceholder(page, tickets.id);
  const clean = await page.evaluate(async (id) => window.__pii.output(id), tickets.id);
  const original = fs.readFileSync(path.join(root, 'fixtures/samples/support-tickets.csv'));
  await page.getByTestId('nav-restore').click();

  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await page.getByTestId('restore-pick').click();
      await page.getByTestId('restore-file').setInputFiles({
        name: 'support-tickets-clean.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(clean.text),
      });
    })(),
  ]);
  expect(dl.suggestedFilename()).toBe('support-tickets-clean-restored.csv');
  const stream = await dl.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const restored = Buffer.concat(chunks);
  expect(Buffer.compare(restored, original)).toBe(0);
  await expect(page.getByTestId('restore-file-status')).toContainText('Restored');
  await expect(page.getByTestId('restore-file-status')).toContainText('placeholders');
  await expect(page.getByTestId('restore-unknown')).toBeHidden();
  problems();
  await context.close();
});
