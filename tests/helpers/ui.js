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

export async function setTheme(page, theme) {
  const id = { light: 'theme-light', dark: 'theme-dark', system: 'theme-system' }[theme];
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('settings-dialog')).toBeVisible();
  await page.getByTestId(id).click();
  if (theme === 'system') await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/);
  else await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.getByTestId('settings-close').click();
  await expect(page.getByTestId('settings-dialog')).toBeHidden();
}

export async function confirmKept(page) {
  const dialog = page.getByTestId('kept-confirm');
  if (await dialog.isVisible().catch(() => false)) {
    await page.getByTestId('kept-confirm-go').click();
    await expect(dialog).toBeHidden();
  }
}

export async function unlockKey(page, filePath, passphrase) {
  await expect(page.getByTestId('screen-restore')).toBeVisible();
  if ((await page.getByTestId('key-unlock-dialog').count()) === 0) {
    await page.getByTestId('restore-key-link').click();
  }
  await expect(page.getByTestId('key-unlock-dialog')).toBeVisible();
  await page.getByTestId('key-file').setInputFiles(filePath);
  await expect(page.getByTestId('key-file-name')).not.toHaveText('No file chosen');
  await page.getByTestId('key-pass').fill(passphrase);
  await expect(page.getByTestId('key-unlock')).toBeEnabled();
  await page.getByTestId('key-unlock').click();
  await expect(page.getByTestId('key-unlock-dialog')).toBeHidden({ timeout: 30000 });
  await expect(page.getByTestId('restore-source')).toContainText('Using restore key');
}
