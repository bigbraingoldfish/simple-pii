import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const PLAIN_URL = 'http://localhost:4111/';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8')
);


async function openPage(browser, url) {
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
  await page.goto(url);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, consoleErrors, pageErrors, requests };
}

function expectNoConsoleError(consoleErrors) {
  expect(consoleErrors).toEqual([]);
}

test('about page lists the notices, catalog, checklist, security facts, and version', async ({
  browser,
}) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, TEST_URL);

  await page.evaluate(async () => {
    location.hash = '#/about';
  });

  for (const id of [
    'privacy',
    'how',
    'choices',
    'checks',
    'not-checked',
    'work',
    'storage',
    'security',
    'version',
  ]) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }

  const order = await page.evaluate(async () =>
    Array.from(document.querySelectorAll('#screen-about .about-section')).map((el) => el.id)
  );
  expect(order).toEqual([
    'how',
    'choices',
    'checks',
    'not-checked',
    'work',
    'storage',
    'security',
    'version',
  ]);

  const promiseCards = await page.getByTestId('promise-card').count();
  expect(promiseCards).toBe(3);
  expect(await page.locator('#privacy').getAttribute('data-testid')).toBe('promise-card');
  const cardsBeforeHow = await page.evaluate(() => {
    const how = document.getElementById('how');
    return Array.from(document.querySelectorAll('[data-testid="promise-card"]')).every((card) =>
      card.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING
    );
  });
  expect(cardsBeforeHow).toBe(true);

  const notChecked = await page.locator('#not-checked-list li').allTextContents();
  expect(notChecked).toEqual(rules.notices.notChecked);
  await expect(page.locator('#not-checked')).toContainText(rules.notices.noFindingsWarning);

  const workText = await page.locator('#work').textContent();
  expect(workText).toContain(rules.notices.notice.paragraphs[1]);
  expect(workText).not.toContain(rules.notices.notice.paragraphs[0]);
  expect(workText).not.toContain(rules.notices.notice.paragraphs[2]);
  expect(workText).not.toContain(rules.notices.workReminder);
  const checklist = await page.locator('#work-checklist li').allTextContents();
  expect(checklist).toEqual(rules.notices.workChecklist);

  const checks = await page
    .locator('#checks tbody tr')
    .evaluateAll((rows) => rows.map((row) => row.querySelector('td').textContent));
  expect(checks).toHaveLength(rules.catalog.length);
  const grouped = [
    ...rules.catalog.filter((c) => c.prefix != null),
    ...rules.catalog.filter((c) => c.prefix == null),
  ];
  grouped.forEach((entry, i) => {
    expect(checks[i]).toBe(entry.label);
  });

  const csp = await page.evaluate(
    () =>
      document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  );
  const securityText = await page.locator('#security').textContent();
  expect(securityText).toContain(csp);
  expect(securityText).toContain('AES-GCM');
  expect(securityText).toContain('PBKDF2');
  for (const key of [
    'simple-pii:notice:v1',
    'simple-pii:theme',
    'simple-pii:choices:v1',
  ]) {
    expect(await page.locator('#storage').textContent()).toContain(key);
  }

  const versionText = await page.locator('#version').textContent();
  expect(versionText).toContain('1.0.0');
  expect(versionText).toContain('2026.12.2');
  expect(versionText).toContain('lexicon-2026.12.2');

  const download = page.getByTestId('download-app');
  await expect(download).toHaveAttribute('download', 'simple-pii.html');
  const href = await download.getAttribute('href');
  const pathname = await page.evaluate(async () => location.pathname);
  expect(href).toBe(pathname);

  expectNoConsoleError(consoleErrors);
  expect(pageErrors).toEqual([]);
  expect(requests).toHaveLength(1);
  await context.close();
});

test('privacy check proves the CSP blocks the request', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, TEST_URL);
  await page.evaluate(async () => {
    location.hash = '#/about';
  });

  await page.getByTestId('privacy-test').click();
  await expect(page.getByTestId('privacy-result')).toHaveText(
    "Blocked. This page isn't allowed to connect to the internet.",
    { timeout: 10000 }
  );

  const violation = await page.evaluate(async () => window.__pii.lastViolation);
  expect(violation && violation.directive).toBe('connect-src');

  expect(requests).toHaveLength(1);

  const allowed = consoleErrors.filter((text) => text.includes('Content Security Policy'));
  expect(allowed.length).toBeGreaterThanOrEqual(1);
  expect(consoleErrors).toEqual(allowed);
  expect(pageErrors).toEqual([]);
  await context.close();
});

test('the privacy badge and footer link open the right sections', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, TEST_URL);

  await page.getByTestId('privacy-badge').click();
  await expect(page).toHaveURL(/#\/about/);
  await expect(page.locator('#privacy')).toBeInViewport();

  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  await page.getByTestId('footer-work-link').click();
  await expect(page).toHaveURL(/#\/about/);
  await expect(page.locator('#work')).toBeInViewport();

  expectNoConsoleError(consoleErrors);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  await context.close();
});

test('no tour appears after loading a sample', async ({ browser }) => {
  const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, PLAIN_URL);
  await page.getByTestId('notice-ack').click();
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#tour, [data-testid="tour"]')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('simple-pii:tour:v1'))).toBeNull();
  expectNoConsoleError(consoleErrors);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
  await context.close();
});
