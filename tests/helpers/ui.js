// Shared route helpers. No test() calls here.
import { expect } from '@playwright/test';

export async function goHome(page) {
  const hash = await page.evaluate(() => location.hash);
  if (hash !== '#/') {
    await page.getByTestId('app-name').click();
  }
  await expect(page.getByTestId('add-step')).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/');
}

export async function loadSample(page, name) {
  await goHome(page);
  await page.getByTestId('sample-' + name).click();
  await expect(page.getByTestId('review-step')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/files');
}
