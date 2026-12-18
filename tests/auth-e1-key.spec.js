import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { encryptKey, decryptKey } from '../src/engine/keyfile.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';
const PASSPHRASE = 'correct horse battery';

async function openTestPage(browser) {
  const context = await browser.newContext();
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
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectClean(consoleErrors, pageErrors, requests) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
}

async function decidePending(page, type, action) {
  return page.evaluate(
    ({ type, action }) => {
      const d = window.__pii.detections().find((x) => x.status === 'pending' && x.type === type);
      if (!d) return null;
      return window.__pii.decide(d.id, action);
    },
    { type, action }
  );
}

test('the key engine: PBKDF2 + AES-GCM round trip and refusals', async () => {
  const text = await encryptKey([['[NAME_1]', 'Jane Doe']], PASSPHRASE, {
    iterations: 600000,
    now: '2026-03-02T09:00:00.000Z',
  });
  const doc = JSON.parse(text);
  expect(doc.format).toBe('simple-pii-restore-key');
  expect(doc.version).toBe(1);
  expect(doc.createdAt).toBe('2026-03-02T09:00:00.000Z');
  expect(doc.kdf.name).toBe('PBKDF2');
  expect(doc.kdf.hash).toBe('SHA-256');
  expect(doc.kdf.iterations).toBe(600000);
  expect(Buffer.from(doc.kdf.salt, 'base64').length).toBe(16);
  expect(doc.cipher.name).toBe('AES-GCM');
  expect(Buffer.from(doc.cipher.iv, 'base64').length).toBe(12);
  expect(typeof doc.data).toBe('string');
  expect(doc.data.length).toBeGreaterThan(0);
  expect(text.includes('Jane Doe')).toBe(false);

  expect(await decryptKey(text, PASSPHRASE)).toEqual([['[NAME_1]', 'Jane Doe']]);

  let wrong = null;
  try {
    await decryptKey(text, 'wrong passphrase here');
  } catch (err) {
    wrong = err;
  }
  expect(wrong && wrong.code).toBe('BAD_PASSPHRASE');

  for (const bad of ['{"x":1}', 'nope']) {
    let err = null;
    try {
      await decryptKey(bad, PASSPHRASE);
    } catch (e) {
      err = e;
    }
    expect(err && err.code).toBe('NOT_A_KEY');
  }

  const again = JSON.parse(
    await encryptKey([['[NAME_1]', 'Jane Doe']], PASSPHRASE, {
      iterations: 600000,
      now: '2026-03-02T09:00:00.000Z',
    })
  );
  expect(again.data).not.toBe(doc.data);
});

test('saving a restore key and unlocking it in a later session', async ({ browser }, testInfo) => {
  // ---------- (a) save a key from the Export step ----------
  const first = await openTestPage(browser);
  const page = first.page;

  await page.evaluate(async () => window.__pii.loadSample('tickets'));
  await decidePending(page, 'CARD_NUMBER', 'apply');
  await decidePending(page, 'NAME', 'ignore');
  await decidePending(page, 'NAME', 'ignore');

  const cleaned = await page.evaluate(async () => window.__pii.output());
  expect(cleaned.ok).toBe(true);

  await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('download-clean').click(),
  ]);
  await expect(page.getByTestId('done-panel')).toBeVisible();
  await page.getByTestId('save-key-open').click();
  await expect(page.getByTestId('key-dialog')).toBeVisible();

  await page.getByTestId('key-pass-1').fill('short');
  await expect(page.getByTestId('key-error')).toHaveText('Use at least 12 characters.');
  await expect(page.getByTestId('key-save')).toBeDisabled();

  await page.getByTestId('key-pass-1').fill(PASSPHRASE);
  await page.getByTestId('key-pass-2').fill('different passphrase');
  await expect(page.getByTestId('key-error')).toHaveText("The passphrases don't match.");
  await expect(page.getByTestId('key-save')).toBeDisabled();

  await page.getByTestId('key-pass-2').fill(PASSPHRASE);

  const keyPath = testInfo.outputPath('support-tickets-restore-key-2026-03-02.json');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByTestId('key-save').click(),
  ]);
  expect(download.suggestedFilename()).toBe('support-tickets-restore-key-2026-03-02.json');
  await download.saveAs(keyPath);

  await expect(page.getByTestId('toast')).toHaveText('Restore key saved.');
  await expect(page.getByTestId('key-dialog')).toBeHidden();

  const placeholders = await page.evaluate(async () => window.__pii.placeholders());
  expect(placeholders.length).toBe(73);
  for (const [token] of placeholders) {
    expect(
      /^\[(CARD_NUMBER|CARD_CVV|PIN|SSN|NINO|IBAN|BANK_ACCOUNT|BANK_CODE|GIFT_CARD|SECRET|CARD_EXPIRY)_/.test(
        token
      )
    ).toBe(false);
  }
  const decrypted = await decryptKey(fs.readFileSync(keyPath, 'utf8'), PASSPHRASE);
  const keyTokens = [...new Set(decrypted.map((e) => e[0]))];
  const sourceTokens = [
    ...new Set(
      (cleaned.text.match(/\[[A-Z]+_\d+\]/g) || []).filter((t) =>
        placeholders.some(([token]) => token === t)
      )
    ),
  ];
  expect(sourceTokens.length).toBe(70);
  expect(keyTokens.slice().sort()).toEqual(sourceTokens.slice().sort());
  for (const token of keyTokens) {
    const values = decrypted.filter((e) => e[0] === token).map((e) => e[1]);
    const ph = placeholders.find(([t]) => t === token);
    expect(ph).toBeTruthy();
    expect(values[0]).toBe(ph[1]);
  }

  expect((await page.evaluate(async () => window.__pii.report())).restoreKeySaved).toBe(true);

  await expect(page.getByTestId('toast')).toHaveText('Restore key saved.');
  await page.getByTestId('nav-about').click();
  await expect(page.getByTestId('toast')).toBeHidden();
  await page.getByTestId('nav-clean').click();
  expectClean(first.consoleErrors, first.pageErrors, first.requests);
  await first.context.close();

  // ---------- (b) a fresh context: unlock the key and restore ----------
  const second = await openTestPage(browser);
  const page2 = second.page;

  await page2.getByTestId('nav-restore').click();
  await expect(page2.getByTestId('screen-restore')).toBeVisible();
  await page2.getByTestId('restore-key-link').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();
  await expect(page2.getByTestId('key-use')).toBeDisabled();

  await page2.getByTestId('key-file').setInputFiles({
    name: 'support-tickets-restore-key-2026-03-02.json',
    mimeType: 'application/json',
    buffer: fs.readFileSync(keyPath),
  });
  await page2.getByTestId('key-pass').fill('wrong passphrase here');
  await page2.getByTestId('key-unlock').click();
  await expect(page2.getByTestId('key-status')).toHaveText(
    "That passphrase doesn't unlock this key."
  );
  await expect(page2.getByTestId('key-use')).toBeDisabled();
  await expect(page2.getByTestId('restore-source-select')).toBeHidden();

  await page2.getByTestId('key-pass').fill(PASSPHRASE);
  await page2.getByTestId('key-unlock').click();
  await expect(page2.getByTestId('key-status')).toHaveText(
    'Unlocked 70 placeholders from support-tickets-restore-key-2026-03-02.json.'
  );
  expect(await page2.evaluate(async () => window.__pii.sources()[0].selected)).toBe(false);
  await expect(page2.getByTestId('restore-source')).toBeHidden();
  await expect(page2.getByTestId('restore-key-link')).toBeVisible();
  await expect(page2.getByTestId('key-use')).toBeEnabled();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();

  await page2.getByTestId('key-use').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeHidden();

  await page2.getByTestId('restore-input').fill('Thanks [NAME_1]');
  await expect(page2.getByTestId('restore-output')).toHaveText('Thanks Maria Gonzalez');
  await expect(page2.getByTestId('restore-stats')).toHaveText('1 filled');
  await expect(page2.getByTestId('restore-unknown')).toBeHidden();

  // A file that is not a key at all.
  await page2.getByTestId('restore-key-link').click();
  await expect(page2.getByTestId('key-unlock-dialog')).toBeVisible();
  await page2.getByTestId('key-file').setInputFiles({
    name: 'rules.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await page2.getByTestId('key-pass').fill(PASSPHRASE);
  await page2.getByTestId('key-unlock').click();
  await expect(page2.getByTestId('key-status')).toHaveText(
    "This isn't a restore key we can read."
  );

  expectClean(second.consoleErrors, second.pageErrors, second.requests);
  await second.context.close();
});
