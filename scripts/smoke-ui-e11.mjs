import { chromium } from '@playwright/test';

const OUT_V = '.autodev/pipeline/visual-smoke';
const OUT_B = '.autodev/pipeline/behavioral-smoke';

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
await p.goto('http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z');
await p.waitForFunction(() => window.__pii && window.__pii.ready);
await p.evaluate(() => window.__pii.loadSample('tickets'));
await p.waitForSelector('#grid');
await p.screenshot({ path: `${OUT_V}/UI-E11-default-1280.png` });
await p.screenshot({ path: `${OUT_B}/UI-E11-table-1280.png` });

for (const id of ['panel-toggle-findings', 'panel-toggle-columns']) {
  const btn = p.getByTestId(id);
  if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
}
await p.screenshot({ path: `${OUT_V}/UI-E11-panels-open.png` });

// Skip a column with findings and show the greyed column + Not changed header.
const col = await p.evaluate(() => {
  const dets = window.__pii.detections();
  const cols = window.__pii.columns();
  let best = cols[0].index;
  let bestCount = -1;
  for (const c of cols) {
    const n = dets.filter((d) => d.col === c.index).length;
    if (n > bestCount) { bestCount = n; best = c.index; }
  }
  return best;
});
await p.locator(`[data-testid="column-mode"][data-col="${col}"]`).selectOption('SKIP');
// Collapse the panels again so the greyed column and its header note are in view.
for (const id of ['panel-toggle-findings', 'panel-toggle-columns']) {
  const btn = p.getByTestId(id);
  if ((await btn.getAttribute('aria-expanded')) === 'true') await btn.click();
}
await p.evaluate(() => {
  const wrap = document.querySelector('.grid-wrap--table');
  wrap.scrollTop = 0;
  wrap.scrollLeft = 0;
});
await p.evaluate(() => document.querySelector('#grid').scrollIntoView({ block: 'start' }));
// Bring the skipped column (the last one) into view horizontally.
await p.evaluate((col) => {
  const wrap = document.querySelector('.grid-wrap--table');
  const th = document.querySelector(`#grid th:nth-child(${col + 1})`);
  if (th) wrap.scrollLeft = Math.max(0, th.offsetLeft - 320);
}, col);
await p.screenshot({ path: `${OUT_V}/UI-E11-column-skipped.png` });

// Dark theme, tags still readable.
await p.getByTestId('theme-toggle').click();
await p.evaluate(() => {
  const wrap = document.querySelector('.grid-wrap--table');
  wrap.scrollTop = 120;
  wrap.scrollLeft = 220;
});
await p.screenshot({ path: `${OUT_V}/UI-E11-dark-scrolled.png` });
await p.screenshot({ path: `${OUT_B}/UI-E11-dark-sticky-tags.png` });

// 900px wide, no sideways scroll.
await p.setViewportSize({ width: 900, height: 800 });
await p.screenshot({ path: `${OUT_V}/UI-E11-900-wide.png` });
console.log('scrollWidth @900:', await p.evaluate(() => document.documentElement.scrollWidth));

await b.close();
