import { chromium } from '@playwright/test';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.goto('http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z');
await p.waitForFunction(() => window.__pii && window.__pii.ready === true);
await p.evaluate(() => window.__pii.loadSample('tickets'));
await p.evaluate(() => window.__pii.whenIdle());
const info = await p.evaluate(() => {
  const dets = window.__pii.detections();
  const T = window.__pii.treatments();
  const byRow = {};
  for (const d of dets) {
    if (d.row == null) continue;
    byRow[d.row] = byRow[d.row] || [];
    byRow[d.row].push(d.type + ':' + d.status);
  }
  const rows = Object.entries(byRow).map(([r, v]) => r + ' ' + [...new Set(v)].join(','));
  const pending = dets.filter(d => d.status === 'pending').map(d => [d.type, d.row, d.confidence]);
  return { rows, pending, T };
});
console.log(info.pending);
console.log(info.rows.slice(0, 8).join('\n'));
await p.locator('[data-testid="rail-type-head"][data-type="NAME"]').click();
await p.locator('[data-testid="rail-type-head"][data-type="NAME"]').focus();
console.log('active:', await p.evaluate(() => document.activeElement && (document.activeElement.getAttribute('data-testid') || document.activeElement.tagName)));
await p.keyboard.press('Escape');
console.log('type-filter after esc:', await p.locator('[data-testid="type-filter"]').count());
await ctx.close(); await b.close();
