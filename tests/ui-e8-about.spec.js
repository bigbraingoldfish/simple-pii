import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const PLAIN_URL = 'http://localhost:4111/';
const ORIGIN = 'http://localhost:4111/';

const rules = JSON.parse(
  fs.readFileSync(new URL('../fixtures/rules-v1.json', import.meta.url), 'utf8')
);

const TOUR_STEP_1 =
  'Everything we found is listed here by type. Each type has one rule for how it changes.';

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

  for (const id of ['how', 'checks', 'not-checked', 'work', 'security', 'privacy', 'version']) {
    await expect(page.locator(`#${id}`)).toBeVisible();
  }

  const order = await page.evaluate(async () =>
    Array.from(document.querySelectorAll('#screen-about .about-section')).map((el) => el.id)
  );
  expect(order).toEqual(['how', 'checks', 'not-checked', 'work', 'security', 'privacy', 'version']);

  const notChecked = await page.locator('#not-checked-list li').allTextContents();
  expect(notChecked).toEqual(rules.notices.notChecked);
  await expect(page.locator('#not-checked')).toContainText(rules.notices.noFindingsWarning);

  const workText = await page.locator('#work').textContent();
  for (const paragraph of rules.notices.notice.paragraphs) {
    expect(workText).toContain(paragraph);
  }
  const checklist = await page.locator('#work-checklist li').allTextContents();
  expect(checklist).toEqual(rules.notices.workChecklist);

  const checks = await page.locator('#checks-list li').allTextContents();
  expect(checks).toHaveLength(rules.catalog.length);
  rules.catalog.forEach((entry, i) => {
    expect(checks[i]).toContain(entry.label);
  });

  const csp = await page.evaluate(
    () =>
      document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  );
  const securityText = await page.locator('#security').textContent();
  expect(securityText).toContain(csp);
  for (const key of [
    'simple-pii:notice:v1',
    'simple-pii:theme',
    'simple-pii:tour:v1',
    'simple-pii:choices:v1',
  ]) {
    expect(securityText).toContain(key);
  }
  expect(securityText).toContain('AES-GCM');
  expect(securityText).toContain('PBKDF2');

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

test('the tour runs once, can be skipped, and stays hidden in test mode', async ({ browser }) => {
  // Context A: full walkthrough, then reload proves it does not come back.
  {
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, PLAIN_URL);
    await page.getByTestId('notice-ack').click();
    await page.getByTestId('sample-tickets').click();

    await expect(page.getByTestId('tour')).toBeVisible();
    await expect(page.getByTestId('tour-count')).toHaveText('1 of 5');
    await expect(page.getByTestId('tour-text')).toHaveText(TOUR_STEP_1);

    for (let i = 0; i < 4; i += 1) {
      await page.getByTestId('tour-next').click();
    }
    await expect(page.getByTestId('tour-count')).toHaveText('5 of 5');
    await expect(page.getByTestId('tour-next')).toHaveText('Done');

    await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('tour')).toHaveCount(0);
    const stored = await page.evaluate(async () => localStorage.getItem('simple-pii:tour:v1'));
    expect(stored).toBe('done');

    await page.reload();
    await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
    await page.getByTestId('sample-tickets').click();
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.locator('#tour')).toHaveCount(0);

    expectNoConsoleError(consoleErrors);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
    await context.close();
  }

  // Context B: skip stores done.
  {
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, PLAIN_URL);
    await page.getByTestId('notice-ack').click();
    await page.getByTestId('sample-tickets').click();
    await expect(page.getByTestId('tour')).toBeVisible();
    await page.getByTestId('tour-skip').click();
    await expect(page.getByTestId('tour')).toHaveCount(0);
    const stored = await page.evaluate(async () => localStorage.getItem('simple-pii:tour:v1'));
    expect(stored).toBe('done');

    expectNoConsoleError(consoleErrors);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
    await context.close();
  }

  // Context C: test mode never shows the tour.
  {
    const { context, page, consoleErrors, pageErrors, requests } = await openPage(browser, TEST_URL);
    await page.getByTestId('sample-tickets').click();
    await expect(page.getByTestId('review-step')).toBeVisible();
    await expect(page.locator('#tour')).toHaveCount(0);

    expectNoConsoleError(consoleErrors);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((url) => !url.startsWith(ORIGIN))).toEqual([]);
    await context.close();
  }
});
