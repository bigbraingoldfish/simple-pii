// UI-E15 — IBM Plex fonts inlined, the new colour tokens in both themes,
// contrast pairs, mark/chip styling, and removal of catalog colours.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTheme } from './helpers/ui.js';

const TEST_URL = 'http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z';
const ORIGIN = 'http://localhost:4111/';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');

const LIGHT = {
  '--paper': '#F3F4F1',
  '--surface': '#FFFFFF',
  '--raised': '#F7F8F6',
  '--ink': '#172033',
  '--ink-2': '#4B5567',
  '--muted': '#5F6675',
  '--line': '#D9DCE1',
  '--edge': '#808894',
  '--mark': '#FFE36E',
  '--tok-bg': '#E4EAFF',
  '--tok': '#233A8B',
  '--safe': '#17734F',
  '--attn': '#B4361A',
  '--attn-bg': '#FDF1EC',
};
const DARK = {
  '--paper': '#101319',
  '--surface': '#171B23',
  '--raised': '#1C212B',
  '--ink': '#E9ECF1',
  '--ink-2': '#B4BCC9',
  '--muted': '#9AA3B2',
  '--line': '#2A303C',
  '--edge': '#6B7486',
  '--mark': '#5C4B0E',
  '--tok-bg': '#1F2B55',
  '--tok': '#C3CEFF',
  '--safe': '#5ED39E',
  '--attn': '#FF8A65',
  '--attn-bg': '#2A1A14',
};

const FONT_FILES = [
  'ibm-plex-sans-latin-400-normal.woff2',
  'ibm-plex-sans-latin-500-normal.woff2',
  'ibm-plex-sans-latin-600-normal.woff2',
  'ibm-plex-mono-latin-400-normal.woff2',
  'ibm-plex-mono-latin-500-normal.woff2',
];

function buildOnce(outDir) {
  return execFileSync(process.execPath, ['scripts/build.mjs'], {
    cwd: projectRoot,
    stdio: 'pipe',
    env: { ...process.env, OUT_DIR: outDir },
  });
}

async function openTestPage(browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 800 },
    acceptDownloads: true,
    baseURL: ORIGIN,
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
  return { context, page, requests, consoleErrors, pageErrors };
}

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

async function readTokens(page) {
  return page.evaluate(() => {
    const cs = window.getComputedStyle(document.documentElement);
    const out = {};
    for (const name of Object.keys({
      '--paper': 1,
      '--surface': 1,
      '--raised': 1,
      '--ink': 1,
      '--ink-2': 1,
      '--muted': 1,
      '--line': 1,
      '--edge': 1,
      '--mark': 1,
      '--tok-bg': 1,
      '--tok': 1,
      '--safe': 1,
      '--attn': 1,
      '--attn-bg': 1,
    })) {
      out[name] = cs.getPropertyValue(name).trim().toUpperCase();
    }
    return out;
  });
}

async function ensureTheme(page, target) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current !== target) await setTheme(page, target);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe(target);
}

test('build inlines the five fonts, stays deterministic and keeps the CSP', () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'simple-pii-fonts-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'simple-pii-fonts-'));
  let html;
  try {
    buildOnce(dirA);
    buildOnce(dirB);
    const a = fs.readFileSync(path.join(dirA, 'index.html'));
    const b = fs.readFileSync(path.join(dirB, 'index.html'));
    expect(Buffer.compare(a, b)).toBe(0);
    html = a.toString('utf8');
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }

  expect((html.match(/@font-face/g) || []).length).toBe(5);
  expect((html.match(/src: url\(data:font\/woff2;base64,/g) || []).length).toBe(5);
  expect((html.match(/font-family: 'IBM Plex Sans'/g) || []).length).toBe(3);
  expect((html.match(/font-family: 'IBM Plex Mono'/g) || []).length).toBe(2);
  for (const weight of ['400', '500', '600']) {
    expect(html, `Sans ${weight}`).toMatch(
      new RegExp(`font-family: 'IBM Plex Sans'; font-style: normal; font-weight: ${weight};`)
    );
  }
  for (const weight of ['400', '500']) {
    expect(html, `Mono ${weight}`).toMatch(
      new RegExp(`font-family: 'IBM Plex Mono'; font-style: normal; font-weight: ${weight};`)
    );
  }

  expect((html.match(/<script/g) || []).length).toBe(1);
  expect(/<script[^>]*\ssrc=/i.test(html)).toBe(false);

  const openIdx = html.indexOf('<script>');
  const closeIdx = html.lastIndexOf('</script>');
  expect(openIdx).toBeGreaterThan(-1);
  expect(closeIdx).toBeGreaterThan(openIdx);
  const inline = html.slice(openIdx + '<script>'.length, closeIdx);
  const hash = createHash('sha256').update(inline, 'utf8').digest('base64');
  const expected =
    "default-src 'none'; script-src 'sha256-" +
    hash +
    "'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; form-action 'none'; base-uri 'none'";
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(html);
  expect(meta, 'CSP meta tag').not.toBeNull();
  expect(meta[1]).toBe(expected);

  const ofl = path.join(projectRoot, 'src', 'fonts', 'OFL.txt');
  expect(fs.existsSync(ofl)).toBe(true);
  for (const file of FONT_FILES) {
    const srcPath = path.join(projectRoot, 'src', 'fonts', file);
    const designPath = path.join(projectRoot, 'design', 'fonts', file);
    expect(fs.existsSync(srcPath), `src/fonts/${file}`).toBe(true);
    expect(fs.existsSync(designPath), `design/fonts/${file}`).toBe(true);
    expect(
      Buffer.compare(fs.readFileSync(srcPath), fs.readFileSync(designPath)),
      `${file} matches design copy`
    ).toBe(0);
  }
});

test('the page loads both Plex families and every token passes contrast in both themes', async ({
  browser,
}) => {
  const { context, page, requests, consoleErrors, pageErrors } = await openTestPage(browser);
  try {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);
    expect(requests.length).toBe(1);

    const faces = await page.evaluate(async () => {
      const loadSans400 = (await document.fonts.load('400 15px "IBM Plex Sans"')).length;
      const loadSans500 = (await document.fonts.load('500 15px "IBM Plex Sans"')).length;
      const loadSans600 = (await document.fonts.load('600 15px "IBM Plex Sans"')).length;
      const loadMono400 = (await document.fonts.load('400 15px "IBM Plex Mono"')).length;
      const loadMono500 = (await document.fonts.load('500 15px "IBM Plex Mono"')).length;
      const plex = [...document.fonts].filter((f) => f.family.includes('IBM Plex')).length;
      return { loadSans400, loadSans500, loadSans600, loadMono400, loadMono500, plex };
    });
    expect(faces.loadSans400).toBeGreaterThanOrEqual(1);
    expect(faces.loadSans500).toBeGreaterThanOrEqual(1);
    expect(faces.loadSans600).toBeGreaterThanOrEqual(1);
    expect(faces.loadMono400).toBeGreaterThanOrEqual(1);
    expect(faces.loadMono500).toBeGreaterThanOrEqual(1);
    expect(faces.plex).toBe(5);

    const body = await page.evaluate(() => {
      const cs = getComputedStyle(document.body);
      return {
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        background: cs.backgroundColor,
        color: cs.color,
      };
    });
    expect(body.fontFamily).toContain('IBM Plex Sans');
    expect(body.fontSize).toBe('15px');
    expect(body.lineHeight).toBe('22.5px');

    await ensureTheme(page, 'light');
    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      const expected = theme === 'light' ? LIGHT : DARK;
      const tokens = await readTokens(page);
      for (const [name, value] of Object.entries(expected)) {
        expect(tokens[name], `${theme} ${name}`).toBe(value.toUpperCase());
      }

      const bodyColors = await page.evaluate(() => {
        const toHex = (rgb) => {
          const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
          if (!m) return rgb;
          return (
            '#' +
            [m[1], m[2], m[3]]
              .map((n) => Number(n).toString(16).padStart(2, '0'))
              .join('')
              .toUpperCase()
          );
        };
        const cs = getComputedStyle(document.body);
        return { background: toHex(cs.backgroundColor), color: toHex(cs.color) };
      });
      expect(bodyColors.background, `${theme} body background`).toBe(expected['--paper']);
      expect(bodyColors.color, `${theme} body colour`).toBe(expected['--ink']);

      const pairs = [
        ['--ink', '--paper', 4.5],
        ['--ink', '--surface', 4.5],
        ['--ink', '--raised', 4.5],
        ['--ink-2', '--paper', 4.5],
        ['--ink-2', '--surface', 4.5],
        ['--ink-2', '--raised', 4.5],
        ['--muted', '--paper', 4.5],
        ['--muted', '--surface', 4.5],
        ['--muted', '--raised', 4.5],
        ['--tok', '--tok-bg', 4.5],
        ['--attn', '--attn-bg', 4.5],
        ['--attn', '--surface', 4.5],
        ['--safe', '--surface', 4.5],
        ['--safe', '--paper', 4.5],
        ['--edge', '--surface', 3],
        ['--edge', '--paper', 3],
      ];
      for (const [fg, bg, min] of pairs) {
        const r = ratio(expected[fg], expected[bg]);
        expect(r, `${theme} ${fg} on ${bg} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(min);
      }
      const markText = theme === 'light' ? expected['--ink'] : '#FFE89A';
      const markRatio = ratio(markText, expected['--mark']);
      expect(markRatio, `${theme} mark text on --mark`).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await context.close();
  }
});

test('found values use the mark, placeholders use the mono chip, and catalog colours are gone', async ({
  browser,
}) => {
  const outDir = path.join(projectRoot, '.autodev', 'pipeline', 'visual-smoke');
  fs.mkdirSync(outDir, { recursive: true });

  const { context, page, requests, consoleErrors, pageErrors } = await openTestPage(browser);
  try {
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(requests.filter((u) => !u.startsWith(ORIGIN))).toEqual([]);

    await page.evaluate(async () => window.__pii.loadSample('tickets'));
    await expect(page.getByTestId('grid')).toBeVisible();

    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      const expected = theme === 'light' ? LIGHT : DARK;
      const toHex = (rgb) => {
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
        if (!m) return rgb;
        return (
          '#' +
          [m[1], m[2], m[3]]
            .map((n) => Number(n).toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
        );
      };

      await page.getByTestId('view-original').click();
      const hl = await page
        .locator('[data-testid="hl"][data-status="applied"]')
        .first()
        .evaluate((el) => {
          const cs = getComputedStyle(el);
          return { background: cs.backgroundColor, color: cs.color };
        });
      expect(toHex(hl.background), `${theme} hl background`).toBe(expected['--tok-bg']);
      expect(toHex(hl.color), `${theme} hl colour`).toBe(expected['--tok']);

      await page.getByTestId('view-clean').click();
      const out = await page
        .locator('[data-testid="out"]')
        .first()
        .evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            fontFamily: cs.fontFamily,
            background: cs.backgroundColor,
            color: cs.color,
          };
        });
      expect(out.fontFamily, `${theme} out font`).toContain('IBM Plex Mono');
      expect(toHex(out.background), `${theme} out background`).toBe(expected['--tok-bg']);
      expect(toHex(out.color), `${theme} out colour`).toBe(expected['--tok']);

      const cellFont = await page
        .locator('#grid td[data-col]')
        .first()
        .evaluate((el) => getComputedStyle(el).fontFamily);
      expect(cellFont, `${theme} table cell font`).toContain('IBM Plex Sans');

      await page.screenshot({
        path: path.join(outDir, `ui-e15-${theme}.png`),
        fullPage: false,
      });
    }

    for (const theme of ['light', 'dark']) {
      await ensureTheme(page, theme);
      const toHex = (rgb) => {
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
        if (!m) return rgb;
        return (
          '#' +
          [m[1], m[2], m[3]]
            .map((n) => Number(n).toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()
        );
      };
      const rail = await page.evaluate(() => {
        const row = document.querySelector('[data-testid="rail-type"]');
        const example = row.querySelector('[data-testid="rail-example"]');
        const probe = document.createElement('span');
        probe.style.color = 'var(--tok)';
        probe.style.backgroundColor = 'var(--tok-bg)';
        document.body.appendChild(probe);
        const ps = getComputedStyle(probe);
        const cs = getComputedStyle(example);
        const out = {
          inline: row.getAttribute('style'),
          color: cs.color,
          background: cs.backgroundColor,
          tok: ps.color,
          tokBg: ps.backgroundColor,
        };
        probe.remove();
        return out;
      });
      expect(rail.inline, `${theme} rail-type inline style`).toBeNull();
      expect(toHex(rail.color), `${theme} rail example colour`).toBe(toHex(rail.tok));
      expect(toHex(rail.background), `${theme} rail example background`).toBe(toHex(rail.tokBg));
    }

    const files = [
      'src/ui/review.js',
      'src/ui/doc.js',
      'src/ui/needs.js',
      'src/styles.css',
    ];
    for (const rel of files) {
      const text = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
      expect(text, `${rel} has typeColor`).not.toContain('typeColor');
      expect(text, `${rel} has --hl`).not.toContain('--hl');
    }
  } finally {
    await context.close();
  }
});
