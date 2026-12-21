import pw from '../tooling/node_modules/playwright-core/index.js'; const { chromium } = pw;
const exe = process.env.CHROME_PATH || 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE ERROR:', m.text().slice(0,200)); });
await page.goto('http://localhost:3344', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(2500);
console.log('TITLE:', await page.title());
console.log('H1:', await page.locator('h1').first().innerText());
console.log('BUTTONS:', await page.locator('button').allInnerTexts());
await page.screenshot({ path: 'video/research/landing.png' });
await page.getByRole('button', { name: /Open Workspace/i }).first().click();
await page.waitForTimeout(1500);
console.log('AFTER OPEN H1/H2:', await page.locator('h1,h2').allInnerTexts());
await page.screenshot({ path: 'video/research/overview.png' });
await browser.close();

