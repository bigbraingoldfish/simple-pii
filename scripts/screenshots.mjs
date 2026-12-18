import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  let child = null;
  let browser = null;
  try {
    mkdirSync(path.join(root, 'docs', 'screenshots'), { recursive: true });
    const port = Number(process.env.SCREENSHOT_PORT) || 4123;
    child = spawn(process.execPath, ['scripts/serve.mjs'], {
      cwd: root,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let up = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const res = await fetch('http://localhost:' + port + '/');
        if (res.status === 200) {
          up = true;
          break;
        }
      } catch {
        // not ready yet
      }
      await wait(100);
    }
    if (!up) throw new Error('server did not start on port ' + port);

    browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.goto('http://localhost:' + port + '/?test=1&now=2026-03-02T09:00:00.000Z');
    await page.waitForFunction(() => window.__pii && window.__pii.ready === true);
    await page.evaluate(() => document.fonts.ready);

    const homePath = path.join(root, 'docs', 'screenshots', 'home.png');
    await page.screenshot({ path: homePath, fullPage: false });
    console.log('Wrote docs/screenshots/home.png');

    await page.getByTestId('sample-tickets').click();
    await page.getByTestId('review-step').waitFor({ state: 'visible' });
    await page.evaluate(() => window.__pii.whenIdle());
    await page.getByTestId('view-clean').click();
    await page.evaluate(() => window.__pii.whenIdle());
    const workspacePath = path.join(root, 'docs', 'screenshots', 'workspace.png');
    await page.screenshot({ path: workspacePath, fullPage: false });
    console.log('Wrote docs/screenshots/workspace.png');

    await page.getByTestId('nav-restore').click();
    const restoreInput = page.getByTestId('restore-input');
    await restoreInput.waitFor({ state: 'visible' });
    await restoreInput.fill(
      'Hi [NAME_1], thanks for your patience. We refunded the order and sent the receipt to [EMAIL_1].'
    );
    await page
      .getByTestId('restore-output')
      .filter({ hasText: 'Maria Gonzalez' })
      .waitFor({ state: 'visible' });
    const restorePath = path.join(root, 'docs', 'screenshots', 'put-values-back.png');
    await page.screenshot({ path: restorePath, fullPage: false });
    console.log('Wrote docs/screenshots/put-values-back.png');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (child) child.kill();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
