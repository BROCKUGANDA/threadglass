import pw from '../tooling/node_modules/playwright-core/index.js';
const { chromium } = pw;
import fs from 'node:fs';
const exe = 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
fs.mkdirSync('video/research/pages', { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:3344', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.getByRole('button', { name: /Open Workspace/i }).first().click();
await page.waitForTimeout(1200);
const names = ['Command Overview','Onboarding Hub','Capabilities Suite','3D Telemetry Hub','Setup Wizard','Identity Universe','Thread Map','Exposure Paths','Counterfactual Lab','PathSpec Studio','Findings','Remediation Studio','Evidence Vault','Integrations','Reports','Administration'];
const out = {};
for (const name of names) {
  const btn = page.locator('aside nav button', { hasText: name }).first();
  if (await btn.count() === 0) { console.log('MISSING NAV', name); continue; }
  await btn.click();
  await page.waitForTimeout(900);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
  await page.screenshot({ path: `video/research/pages/${slug}.png` });
  const headings = await page.locator('main h1, main h2, main h3').allInnerTexts().catch(()=>[]);
  out[name] = { headings: headings.slice(0,12), buttons: (await page.locator('main button').allInnerTexts().catch(()=>[])).slice(0,24).map(t=>t.replace(/\s+/g,' ').trim()).filter(Boolean) };
  console.log('\n===', name, '===');
  console.log('HEADINGS:', out[name].headings.join(' | '));
  console.log('BUTTONS:', out[name].buttons.join(' || '));
}
fs.writeFileSync('video/research/pages.json', JSON.stringify(out, null, 2));
await browser.close();

