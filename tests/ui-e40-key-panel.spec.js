// UI-E40 — The saved-key panel lives inside the source card on Put values back,
// unlocks in one step, has clear states, and never follows you to other screens.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const PASSPHRASE = 'correct horse battery';
const SENSITIVITY = 'A restore key holds the real values. Keep it as safe as the original file.';

async function openPage(browser, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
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
  const expectClean = () => {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  };
  return { context, page, expectClean };
}

async function loadSample(page, key) {
  await page.evaluate(async (k) => {
    await window.__pii.loadSample(k);
    await window.__pii.whenIdle();
  }, key);
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
}

async function resolveRestricted(page) {
  await page.evaluate(async () => {
    const RESTRICTED = [
      'SECRET',
      'GIFT_CARD',
      'CARD_NUMBER',
      'CARD_CVV',
      'PIN',
      'IBAN',
      'BANK_ACCOUNT',
      'SSN',
      'NINO',
    ];
    for (let guard = 0; guard < 200; guard += 1) {
      if (window.__pii.canExport().ok) break;
      const d = window.__pii
        .detections()
        .find((x) => x.status === 'pending' && RESTRICTED.includes(x.type));
      if (!d) break;
      await window.__pii.decide(d.id, 'apply');
    }
    await window.__pii.whenIdle();
  });
}

async function saveCustomersKey(browser, testInfo) {
  const { context, page, expectClean } = await openPage(browser);
  await loadSample(page, 'customers');
  await resolveRestricted(page);
  await expect.poll(() => page.evaluate(() => window.__pii.canExport().ok)).toBe(true);
  await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();

  // Sensitivity and length hints show before anything is typed.
  await expect(page.getByTestId('key-dialog')).toContainText(SENSITIVITY);
  await expect(page.getByTestId('key-pass-1-hint')).toHaveText('At least 12 characters.');
  await expect(page.getByTestId('key-pass-1-hint')).toBeVisible();

  await page.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page.getByTestId('key-pass-2').fill(PASSPHRASE);
  const keyPath = testInfo.outputPath('customer-list-restore-key-2026-03-02.json');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByTestId('key-save').click(),
  ]);
  const name = download.suggestedFilename();
  await download.saveAs(keyPath);
  await expect(page.getByTestId('key-dialog')).toBeHidden();
  expectClean();
  await context.close();
  return { name, path: keyPath };
}

function colorProbe(page, token) {
  return page.evaluate((t) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(' + t + ')';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

test('(1) the key panel sits in the source card and unlocks in one step', async ({
  browser,
}, testInfo) => {
  const { name: keyName, path: keyPath } = await saveCustomersKey(browser, testInfo);

  const { context, page, expectClean } = await openPage(browser, { width: 1440, height: 900 });
  await loadSample(page, 'tickets');
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();

  await page.getByTestId('restore-key-link').click();
  const dialog = page.getByTestId('key-unlock-dialog');
  await expect(dialog).toBeVisible();

  const structure = await dialog.evaluate((el) => {
    const card = el.parentElement;
    const prev = el.previousElementSibling;
    return {
      inRestore: Boolean(el.closest('[data-testid="screen-restore"]')),
      parentId: card && card.id,
      parentTestId: card && card.getAttribute('data-testid'),
      prevId: prev && prev.id,
    };
  });
  expect(structure).toEqual({
    inRestore: true,
    parentId: 'restore-source-card',
    parentTestId: 'restore-source-card',
    prevId: 'restore-source-bar',
  });

  const cardBox = await page.getByTestId('restore-source-card').boundingBox();
  const panelBox = await dialog.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(cardBox).not.toBeNull();
  expect(panelBox.x).toBeGreaterThanOrEqual(cardBox.x - 1);
  expect(panelBox.y).toBeGreaterThanOrEqual(cardBox.y - 1);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);

  await expect(page.getByTestId('key-choose')).toHaveText('Choose key file');
  await expect(page.getByTestId('key-file-name')).toHaveText('No file chosen');
  await expect(page.getByTestId('key-unlock')).toBeDisabled();

  await page.getByTestId('key-file').setInputFiles(keyPath);
  await expect(page.getByTestId('key-file-name')).toHaveText(keyName);
  await expect(page.getByTestId('key-unlock')).toBeDisabled();

  // Wrong passphrase: message in --attn, field cleared and focused, panel open.
  const attnColor = await colorProbe(page, '--attn');
  await page.getByTestId('key-pass').fill('wrong passphrase here');
  await page.getByTestId('key-pass').press('Enter');
  await expect(page.getByTestId('key-status')).toHaveText(
    "That passphrase doesn't unlock this key."
  );
  const statusColor = await page
    .getByTestId('key-status')
    .evaluate((el) => getComputedStyle(el).color);
  expect(statusColor).toBe(attnColor);
  await expect(page.getByTestId('key-pass')).toHaveValue('');
  await expect(page.getByTestId('key-pass')).toBeFocused();
  await expect(dialog).toBeVisible();

  // Right passphrase: Unlocking… then selected, closed, answer box focused.
  await page.getByTestId('key-pass').fill(PASSPHRASE);
  await page.evaluate(() => {
    window.__statusSeen = [];
    const el = document.querySelector('[data-testid="key-status"]');
    window.__statusObserver = new MutationObserver(() => {
      const t = (el.textContent || '').trim();
      if (t) window.__statusSeen.push(t);
    });
    window.__statusObserver.observe(el, { childList: true, characterData: true, subtree: true });
  });
  await page.getByTestId('key-unlock').click();
  await expect(dialog).toBeHidden({ timeout: 30000 });
  const seen = await page.evaluate(() => {
    if (window.__statusObserver) window.__statusObserver.disconnect();
    return window.__statusSeen;
  });
  expect(seen).toContain('Unlocking\u2026');
  await expect(page.getByTestId('restore-source')).toHaveText(
    'Using restore key ' + keyName + ': 75 placeholders, saved 2026-03-02.'
  );
  await expect(page.getByTestId('restore-input')).toBeFocused();

  // Leaving Restore closes the panel; returning shows it closed and empty.
  await page.getByTestId('restore-key-link').click();
  await expect(dialog).toHaveCount(1);
  await page.evaluate(() => {
    location.hash = '#/files';
  });
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => {
    location.hash = '#/restore';
  });
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('key-pass')).toHaveCount(0);

  for (const hash of ['#/', '#/about']) {
    await page.evaluate((h) => {
      location.hash = h;
    }, hash);
    await expect(dialog).toHaveCount(0);
  }

  expectClean();
  await context.close();
});

test('(2) not-a-key and unreadable-file states keep the chosen file visible', async ({
  browser,
}) => {
  const { context, page, expectClean } = await openPage(browser);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  await page.getByTestId('restore-key-link').click();
  const dialog = page.getByTestId('key-unlock-dialog');
  await expect(dialog).toBeVisible();

  const attnColor = await colorProbe(page, '--attn');
  await page.getByTestId('key-file').setInputFiles({
    name: 'rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await page.getByTestId('key-pass').fill(PASSPHRASE);
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-status')).toHaveText(
    "This isn't a restore key we can read."
  );
  const statusColor = await page
    .getByTestId('key-status')
    .evaluate((el) => getComputedStyle(el).color);
  expect(statusColor).toBe(attnColor);
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('key-file-name')).toHaveText('rules.json');
  await expect(page.getByTestId('key-unlock')).toBeEnabled();

  // An unreadable file: File.prototype.text rejects.
  await page.evaluate(() => {
    window.__origFileText = File.prototype.text;
    File.prototype.text = function rejectText() {
      return Promise.reject(new Error('nope'));
    };
  });
  await page.getByTestId('key-file').setInputFiles({
    name: 'other-key.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await page.getByTestId('key-pass').fill(PASSPHRASE);
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-status')).toHaveText("That file couldn't be read.");
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('key-file-name')).toHaveText('other-key.json');
  await page.evaluate(() => {
    File.prototype.text = window.__origFileText;
  });

  expectClean();
  await context.close();
});

test('(3) Escape and Cancel close the panel, clear the passphrase, and restore focus', async ({
  browser,
}) => {
  const { context, page, expectClean } = await openPage(browser);
  await page.getByTestId('nav-restore').click();
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  const dialog = page.getByTestId('key-unlock-dialog');

  await page.getByTestId('restore-key-link').click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('key-pass').fill('typed passphrase');
  await page.getByTestId('key-pass').press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => (document.activeElement && document.activeElement.id) || '')
  ).toBe('restore-key-link');

  await page.getByTestId('restore-key-link').click();
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('key-pass')).toHaveValue('');
  await page.getByTestId('key-pass').fill('another passphrase');
  await page.getByTestId('key-panel-cancel').click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => (document.activeElement && document.activeElement.id) || '')
  ).toBe('restore-key-link');

  expectClean();
  await context.close();
});

test('(4) the panel fits the source card at desktop and phone widths in both themes', async ({
  browser,
}) => {
  fs.mkdirSync(path.join(root, '.autodev/pipeline/visual-smoke'), { recursive: true });
  const cases = [
    { width: 1440, height: 900, theme: 'light' },
    { width: 390, height: 844, theme: 'light' },
    { width: 390, height: 844, theme: 'dark' },
  ];
  for (const item of cases) {
    const { context, page, expectClean } = await openPage(browser, {
      width: item.width,
      height: item.height,
    });
    if (item.theme === 'dark') await setTheme(page, 'dark');
    await page.evaluate(() => {
      location.hash = '#/restore';
    });
    await expect(page.getByTestId('screen-restore')).toBeVisible();
    await page.getByTestId('restore-key-link').click();
    const dialog = page.getByTestId('key-unlock-dialog');
    await expect(dialog).toBeVisible();

    const cardBox = await page.getByTestId('restore-source-card').boundingBox();
    const panelBox = await dialog.boundingBox();
    const labelBox = await dialog.locator('label[for="key-pass"]').boundingBox();
    const inputBox = await page.getByTestId('key-pass').boundingBox();
    const unlockBox = await page.getByTestId('key-unlock').boundingBox();
    const cancelBox = await page.getByTestId('key-panel-cancel').boundingBox();
    expect(cardBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(panelBox.x).toBeGreaterThanOrEqual(cardBox.x - 1);
    expect(panelBox.y).toBeGreaterThanOrEqual(cardBox.y - 1);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 1);
    expect(panelBox.width).toBeLessThanOrEqual(cardBox.width + 1);

    const scrolls = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(scrolls).toBe(false);

    expect(labelBox).not.toBeNull();
    expect(inputBox).not.toBeNull();
    expect(labelBox.y + labelBox.height).toBeLessThanOrEqual(inputBox.y + 1);

    expect(unlockBox).not.toBeNull();
    expect(cancelBox).not.toBeNull();
    expect(Math.abs(unlockBox.y + unlockBox.height / 2 - (cancelBox.y + cancelBox.height / 2))).toBeLessThanOrEqual(2);
    expect(cancelBox.x).toBeGreaterThan(unlockBox.x);

    await page.screenshot({
      path: `.autodev/pipeline/visual-smoke/UI-E40-key-panel-${item.width}-${item.theme}.png`,
      fullPage: true,
    });

    expectClean();
    await context.close();
  }
});
