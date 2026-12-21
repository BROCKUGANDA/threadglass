import pw from '../tooling/node_modules/playwright-core/index.js';
const { chromium } = pw;
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const exe = 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1', '--allow-file-access-from-files'] });
// avatar
{
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve('avatar.html')).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
  await page.screenshot({ path: 'threadglass-avatar-1024.png' });
  await page.close();
}
for (const [name, q] of [['light', ''], ['dark', '?ink=dark']]) {
  const page = await browser.newPage({ viewport: { width: 2048, height: 512 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve('logo.html')).href + q, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
  await page.screenshot({ path: `threadglass-logo-horizontal-${name}-2048.png`, omitBackground: true });
  await page.close();
}
await browser.close();
console.log('brand renders done');
