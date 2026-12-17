// Shared rail helpers for specs that change treatments, columns, or open the
// findings rail on narrow viewports. No test() calls here.

export async function ensureRailOpen(page) {
  const summary = page.locator('[data-testid="rail-summary"]');
  const rail = page.locator('[data-testid="rail"]');
  if ((await summary.count()) > 0 && (await summary.isVisible())) {
    if ((await rail.count()) === 0 || !(await rail.isVisible())) {
      await summary.click();
    }
  }
}

export async function openRailEntry(page, type) {
  await ensureRailOpen(page);
  const seg = page.locator(
    '[data-testid="treatment-seg"][data-type="' + type + '"]'
  );
  const visible = (await seg.count()) > 0 && (await seg.first().isVisible());
  if (visible) return;
  const head = page.locator(
    '[data-testid="rail-type"][data-type="' + type + '"] [data-testid="rail-type-head"]'
  );
  if ((await head.count()) > 0) {
    await head.click();
    return;
  }
  const chip = page.locator(
    '[data-testid="rail-chip"][data-type="' + type + '"]'
  );
  if ((await chip.count()) > 0) await chip.click();
}

export async function chooseTreatment(page, type, treatment) {
  await openRailEntry(page, type);
  await page
    .locator(
      '[data-testid="treatment-seg"][data-type="' +
        type +
        '"] [data-testid="treatment-opt"][data-value="' +
        treatment +
        '"]'
    )
    .click();
  await page.evaluate(() => window.__pii.whenIdle());
}

export async function openColumnsSheet(page) {
  await ensureRailOpen(page);
  const sheet = page.locator('#columns-sheet');
  if (!((await sheet.count()) > 0 && (await sheet.isVisible()))) {
    await page.locator('[data-testid="columns-open"]').click();
  }
  await sheet.waitFor({ state: 'visible' });
}

export async function setColumnMode(page, selector, value) {
  await openColumnsSheet(page);
  await page.locator(selector).selectOption(value);
  await page.evaluate(() => window.__pii.whenIdle());
}

export async function closeColumnsSheet(page) {
  const sheet = page.locator('#columns-sheet');
  if ((await sheet.count()) > 0 && (await sheet.isVisible())) {
    await page.locator('[data-testid="columns-sheet-close"]').click();
  }
}
