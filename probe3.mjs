import { chromium } from '@playwright/test';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.goto('http://localhost:4111/?test=1&now=2026-03-02T09:00:00.000Z');
await p.waitForFunction(() => window.__pii && window.__pii.ready === true);
await p.evaluate(() => window.__pii.loadSample('tickets'));
await p.evaluate(() => window.__pii.whenIdle());
await p.locator('[data-testid="rail-type-head"][data-type="NAME"]').click();
await p.locator('[data-testid="rail-type-head"][data-type="NAME"]').focus();
const overlay = await p.evaluate(() => {
  const el = document.querySelector('[data-testid="det-popover"], #row-detail, #term-dialog, #paste-dialog, #columns-sheet, #check-panel, .overlay:not([hidden])');
  return el ? el.id + '|' + el.className + '|' + el.getAttribute('data-testid') : null;
});
console.log('overlay:', overlay);
await p.evaluate(() => {
  document.addEventListener('keydown', (e) => {
    console.log('bubble keydown', e.key, 'prevented=', e.defaultPrevented, 'active=', document.activeElement && document.activeElement.getAttribute('data-testid'), 'inRail=', document.getElementById('rail').contains(document.activeElement));
  });
});
p.on('console', m => console.log('PAGE:', m.text()));
await p.keyboard.press('Escape');
await p.waitForTimeout(300);
console.log('type-filter after esc:', await p.locator('[data-testid="type-filter"]').count());
await ctx.close(); await b.close();
