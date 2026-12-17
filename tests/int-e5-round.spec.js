// INT-E5 — round check: every sample from a chip to a download in three clicks
// or fewer with no scrolling, the eleven reference screenshots, keyboard path,
// zero network requests, no stored personal values, contrast and README.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';
import { compileRules } from '../src/engine/rules.js';
import { loadDataset, scanDataset, decisionKey } from '../src/engine/scan.js';
import {
  createSession,
  assignPlaceholders,
  renderDataset,
} from '../src/engine/treat.js';
import { encodeText } from '../src/engine/text.js';
import { cleanName } from '../src/engine/report.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const ORIGIN = 'http://localhost:4111/';
const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';

const rulesJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/rules-v1.json'), 'utf8'));
const lexiconJson = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/lexicon-en.json'), 'utf8'));
const R = compileRules(rulesJson, lexiconJson);

const SAMPLES = [
  ['tickets', 'support-tickets.csv'],
  ['customers', 'customer-list.csv'],
  ['email', 'email-thread.txt'],
  ['chats', 'chat-transcripts.jsonl'],
];

const REF_DIR = path.join(root, 'design/ref');
const OUT_DIR = path.join(root, 'test-results/round3');

// The reference text, with the last placeholder written as an unknown token so
// the unresolved state renders six filled and one not recognised.
const RESTORE_TEXT =
  'Summary for [NAME_1] ([EMAIL_1]): refund one of the duplicate charges on order 100245 and confirm by phone at [PHONE_1]. [NAME_3] should own the follow-up.\n\n' +
  'For [NAME_7], update the shipping address to [ADDRESS_1] before the next shipment. Reply to [NAME_99] today.';

function engineOracle(fileName) {
  const bytes = fs.readFileSync(path.join(root, 'fixtures/samples', fileName));
  const { dataset: ds } = loadDataset(fileName, bytes, R);
  const first = scanDataset(ds, { modes: {}, terms: [], decisions: {}, ignored: new Set() }, R)
    .detections;
  const decisions = {};
  for (const d of first) {
    if (d.status === 'pending' && R.byType.get(d.type).restricted) {
      decisions[decisionKey(d)] = 'apply';
    }
  }
  const { detections } = scanDataset(
    ds,
    { modes: {}, terms: [], decisions, ignored: new Set() },
    R
  );
  const session = createSession();
  assignPlaceholders(session, detections, R);
  const text = renderDataset(ds, detections, {}, R);
  return {
    name: cleanName(fileName),
    text,
    bytes: encodeText(text, ds.bom),
  };
}

async function openContext(browser, { width, height }) {
  const context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    baseURL: ORIGIN,
  });
  const page = await context.newPage();
  const requests = [];
  const consoleErrors = [];
  const pageErrors = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error && error.message)));
  await page.goto(TEST_URL);
  await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
  return { context, page, requests, consoleErrors, pageErrors };
}

function expectQuiet({ requests, consoleErrors, pageErrors }) {
  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(requests.filter((url) => url !== TEST_URL && url !== ORIGIN)).toEqual([]);
}

async function ensureTheme(page, target) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current !== target) await setTheme(page, target);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe(target);
}

async function decideAll(page) {
  for (let i = 0; i < 200; i += 1) {
    const gate = await page.evaluate(() => window.__pii.canExport());
    if (!gate || !gate.mustDecide) break;
    await page.getByTestId('decide-change').click();
    await page.evaluate(() => window.__pii.whenIdle());
  }
  expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);
}

async function loadTickets(page) {
  await page.getByTestId('sample-tickets').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await page.evaluate(() => window.__pii.whenIdle());
}

async function rectFullyInViewport(page, testId, height) {
  const box = await page.getByTestId(testId).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });
  expect(box.top, `${testId} top ${box.top}`).toBeGreaterThanOrEqual(0);
  expect(box.bottom, `${testId} bottom ${box.bottom} vs ${height}`).toBeLessThanOrEqual(height);
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
  return box;
}

function pngDims(buffer) {
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('every sample goes from a sample chip to a download in three clicks or fewer without scrolling', async ({
  browser,
}) => {
  for (const [key, fileName] of SAMPLES) {
    const oracle = engineOracle(fileName);
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
    ]) {
      const session = await openContext(browser, viewport);
      const { page } = session;
      try {
        let clicks = 0;
        expect(await page.evaluate(() => window.scrollY)).toBe(0);

        clicks += 1;
        await page.getByTestId('sample-' + key).click();
        await expect(page.getByTestId('review-step')).toBeVisible();
        await page.evaluate(() => window.__pii.whenIdle());
        expect(await page.evaluate(() => window.scrollY)).toBe(0);

        for (let guard = 0; guard < 50; guard += 1) {
          const mustDecide = await page.evaluate(
            () => window.__pii.canExport().mustDecide || 0
          );
          if (mustDecide === 0) break;
          await rectFullyInViewport(page, 'download-clean', viewport.height);
          clicks += 1;
          await page.getByTestId('decide-change').click();
          await page.evaluate(() => window.__pii.whenIdle());
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
        }
        expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);

        await expect(page.getByTestId('download-clean')).toBeEnabled();
        await rectFullyInViewport(page, 'download-clean', viewport.height);
        const downloadPromise = page.waitForEvent('download');
        clicks += 1;
        await page.getByTestId('download-clean').click();
        const download = await downloadPromise;

        expect(clicks).toBeLessThanOrEqual(3);
        expect(download.suggestedFilename()).toBe(oracle.name);
        const saved = await download.path();
        const got = fs.readFileSync(saved);
        expect(got.equals(oracle.bytes), `${key} ${viewport.width}x${viewport.height} bytes`).toBe(
          true
        );
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      } finally {
        expectQuiet(session);
        await session.context.close();
      }
    }
  }
});

test('the eleven reference screenshots', async ({ browser }) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const refs = [
    {
      name: 'start-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await expect(page.getByTestId('add-step')).toBeVisible();
      },
    },
    {
      name: 'start-dark-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'dark');
        await expect(page.getByTestId('add-step')).toBeVisible();
      },
    },
    {
      name: 'review-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
      },
    },
    {
      name: 'review-1280.png',
      width: 1280,
      height: 800,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
      },
    },
    {
      name: 'review-1024.png',
      width: 1024,
      height: 768,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
      },
    },
    {
      name: 'review-dark-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'dark');
        await loadTickets(page);
      },
    },
    {
      name: 'review-ready-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
        await decideAll(page);
        await expect(page.getByTestId('status-ready')).toBeVisible();
        await expect(page.getByTestId('status-blocked')).toBeHidden();
      },
    },
    {
      name: 'review-original-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
        await page.getByTestId('view-original').click();
        await expect(page.getByTestId('view-original')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.getByTestId('grid')).toBeVisible();
      },
    },
    {
      name: 'downloaded-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
        await decideAll(page);
        const dl = page.waitForEvent('download');
        await page.getByTestId('download-clean').click();
        await dl;
        await expect(page.getByTestId('done-panel')).toBeVisible();
      },
    },
    {
      name: 'restore-1440.png',
      width: 1440,
      height: 900,
      setup: async (page) => {
        await ensureTheme(page, 'light');
        await loadTickets(page);
        await decideAll(page);
        await page.getByTestId('nav-restore').click();
        await expect(page.getByTestId('screen-restore')).toBeVisible();
        await page.getByTestId('restore-input').fill(RESTORE_TEXT);
        await expect(page.getByTestId('restore-stats')).toHaveText('6 filled, 1 not recognised');
      },
    },
    {
      name: 'review-phone-390.png',
      width: 390,
      height: 844,
      setup: async (page) => {
        await loadTickets(page);
      },
    },
  ];

  const refBufferByName = new Map();
  const refDimsByName = new Map();
  for (const ref of refs) {
    const refPath = path.join(REF_DIR, ref.name);
    const refBuf = fs.readFileSync(refPath);
    refBufferByName.set(ref.name, refBuf);
    refDimsByName.set(ref.name, pngDims(refBuf));
  }

  for (const ref of refs) {
    const session = await openContext(browser, { width: ref.width, height: ref.height });
    const { page } = session;
    try {
      await ref.setup(page);
      await page.evaluate(() => document.fonts.ready);
      const outPath = path.join(OUT_DIR, ref.name);
      await page.screenshot({ path: outPath });
      expect(fs.existsSync(outPath), `${ref.name} exists`).toBe(true);
      const buf = fs.readFileSync(outPath);
      expect(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${ref.name} PNG signature`).toBe(true);
      const dims = pngDims(buf);
      expect(dims).toEqual(refDimsByName.get(ref.name));
    } finally {
      expectQuiet(session);
      await session.context.close();
    }
  }
});

async function activeTestId(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    return el ? el.getAttribute('data-testid') : null;
  });
}

async function tabTo(page, testId, max = 200) {
  for (let i = 0; i < max; i += 1) {
    if ((await activeTestId(page)) === testId) return true;
    await page.keyboard.press('Tab');
  }
  return (await activeTestId(page)) === testId;
}

test('the tickets sample is cleaned and downloaded by keyboard only', async ({ browser }) => {
  const viewport = { width: 1280, height: 720 };
  const session = await openContext(browser, viewport);
  const { page } = session;
  try {
    await page.evaluate(() => {
      document.body.setAttribute('tabindex', '-1');
      document.body.focus();
    });
    await expect
      .poll(() => tabTo(page, 'sample-tickets', 80), { timeout: 30000 })
      .toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('review-step')).toBeVisible();
    await page.evaluate(() => window.__pii.whenIdle());

    await expect
      .poll(() => tabTo(page, 'go-to-decision', 200), { timeout: 30000 })
      .toBe(true);
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => {
        const id = await activeTestId(page);
        return id === 'needs-you' || id === 'decide-change';
      })
      .toBe(true);

    await page.keyboard.press('c');
    await page.evaluate(() => window.__pii.whenIdle());
    expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);

    const optionalVisible =
      (await page.getByTestId('check-optional').count()) > 0 &&
      (await page.getByTestId('check-optional').isVisible());
    if (optionalVisible) {
      await expect
        .poll(() => tabTo(page, 'check-optional', 100), { timeout: 30000 })
        .toBe(true);
      await page.keyboard.press('Enter');
      await expect
        .poll(async () => {
          const id = await activeTestId(page);
          return id === 'needs-you' || id === 'decide-change';
        })
        .toBe(true);
      for (let i = 0; i < 30; i += 1) {
        if ((await page.getByTestId('needs-you-done').count()) > 0) {
          if (await page.getByTestId('needs-you-done').isVisible()) break;
        }
        await page.keyboard.press('k');
        await page.evaluate(() => window.__pii.whenIdle());
      }
      await expect(page.getByTestId('needs-you-done')).toBeVisible();
      await page.evaluate(() => window.__pii.whenIdle());
    }
    expect(await page.evaluate(() => window.__pii.canExport().mustDecide || 0)).toBe(0);

    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="view-clean"]');
      if (btn) btn.focus();
    });
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('view-original')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('grid')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('view-clean')).toHaveAttribute('aria-pressed', 'true');

    await expect.poll(() => tabTo(page, 'download-clean', 200), { timeout: 30000 }).toBe(true);
    expect((await page.evaluate(() => window.__pii.canExport())).ok).toBe(true);
    const oracle = engineOracle('support-tickets.csv');
    const downloadPromise = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(oracle.name);
    expect(fs.readFileSync(await download.path()).equals(oracle.bytes)).toBe(true);
  } finally {
    expectQuiet(session);
    await session.context.close();
  }
});

function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function parseHex(hex) {
  const value = String(hex).trim().replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : value;
  expect(full, `hex colour ${hex}`).toMatch(/^[0-9a-fA-F]{6}$/);
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function ratio(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = parseHex(hex);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl);
  };
  const la = lum(a);
  const lb = lum(b);
  const high = Math.max(la, lb);
  const low = Math.min(la, lb);
  return (high + 0.05) / (low + 0.05);
}

test('no personal value is stored and every PRD contrast pair passes in both themes', async ({
  browser,
}) => {
  const session = await openContext(browser, { width: 1440, height: 900 });
  const { page } = session;
  try {
    await page.getByTestId('sample-tickets').click();
    await expect(page.getByTestId('review-step')).toBeVisible();
    await page.evaluate(() => window.__pii.whenIdle());
    await decideAll(page);
    const dl = page.waitForEvent('download');
    await page.getByTestId('download-clean').click();
    await dl;

    const stored = await page.evaluate(async () => {
      const ls = {};
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        ls[k] = localStorage.getItem(k);
      }
      const ss = {};
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        ss[k] = sessionStorage.getItem(k);
      }
      const idb = {};
      if (indexedDB.databases) {
        const dbs = await indexedDB.databases();
        for (const info of dbs) {
          if (!info.name) continue;
          const db = await new Promise((res, rej) => {
            const req = indexedDB.open(info.name);
            req.onsuccess = () => res(req.result);
            req.onerror = () => rej(req.error);
          });
          const storeNames = Array.from(db.objectStoreNames);
          const data = {};
          for (const name of storeNames) {
            data[name] = await new Promise((res, rej) => {
              const tx = db.transaction(name, 'readonly');
              const rq = tx.objectStore(name).getAll();
              rq.onsuccess = () => res(rq.result);
              rq.onerror = () => rej(rq.error);
            });
          }
          idb[info.name] = data;
          db.close();
        }
      }
      return { ls, ss, idb };
    });

    const allowed = [
      'simple-pii:notice:v1',
      'simple-pii:theme',
      'simple-pii:tour:v1',
      'simple-pii:choices:v1',
    ];
    for (const key of Object.keys(stored.ls)) {
      expect(allowed).toContain(key);
    }
    const json = JSON.stringify(stored);
    for (const secret of [
      'Maria Gonzalez',
      'maria.gonzalez@example.com',
      '4111 1111 1111 1111',
      '1428 Elm Street',
      '(312) 555-0148',
      'T-48201',
    ]) {
      expect(json.includes(secret), `stored value ${secret}`).toBe(false);
    }

    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      const tokens = await page.evaluate(() => {
        const cs = window.getComputedStyle(document.documentElement);
        const names = [
          '--paper',
          '--surface',
          '--raised',
          '--ink',
          '--ink-2',
          '--muted',
          '--tok-bg',
          '--tok',
          '--safe',
          '--attn',
          '--attn-bg',
          '--edge',
          '--mark',
        ];
        const out = {};
        for (const n of names) out[n] = cs.getPropertyValue(n).trim();
        return out;
      });
      for (const text of ['--ink', '--ink-2', '--muted']) {
        for (const bg of ['--paper', '--surface', '--raised']) {
          expect(
            ratio(tokens[text], tokens[bg]),
            `${theme} ${text} on ${bg}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(ratio(tokens['--ink'], tokens['--paper']), `${theme} ink on paper`).toBeGreaterThanOrEqual(
        7
      );
      expect(ratio(tokens['--tok'], tokens['--tok-bg']), `${theme} tok on tok-bg`).toBeGreaterThanOrEqual(
        4.5
      );
      expect(
        ratio(tokens['--attn'], tokens['--attn-bg']),
        `${theme} attn on attn-bg`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens['--attn'], tokens['--surface']),
        `${theme} attn on surface`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens['--safe'], tokens['--surface']),
        `${theme} safe on surface`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens['--safe'], tokens['--paper']),
        `${theme} safe on paper`
      ).toBeGreaterThanOrEqual(4.5);
      const markText = theme === 'light' ? tokens['--ink'] : '#FFE89A';
      expect(ratio(markText, tokens['--mark']), `${theme} mark text`).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(tokens['--edge'], tokens['--surface']),
        `${theme} edge on surface`
      ).toBeGreaterThanOrEqual(3.0);
      expect(ratio(tokens['--edge'], tokens['--paper']), `${theme} edge on paper`).toBeGreaterThanOrEqual(
        3.0
      );
    }
  } finally {
    expectQuiet(session);
    await session.context.close();
  }
});

test('README describes the redesigned screens, the fonts and the offline check', async () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  expect(readme).toContain('IBM Plex Sans');
  expect(readme).toContain('IBM Plex Mono');
  expect(readme).toMatch(/OFL|SIL Open Font License/);
  expect(readme).toContain('src/fonts/OFL.txt');
  for (const screen of ['Start', 'Review', 'Saved', 'Put values back', 'About & safety']) {
    expect(readme, `README mentions ${screen}`).toContain(screen);
  }
  expect(readme).toContain('npx playwright test tests/int-e5-round.spec.js');
  expect(readme).toContain('Confirm it stays offline');
  expect(readme).toContain('Check it yourself');
  expect(readme).toContain('Try to send a test request');
  expect(readme).toContain('developer tools');
});
