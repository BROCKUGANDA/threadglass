import pw from '../tooling/node_modules/playwright-core/index.js';
const { chromium } = pw;
const exe = 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1'] });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
p.on('response', async (r) => { if (r.url().includes('/api/v1/ai/analyst')) { console.log('AI RESPONSE', r.status(), Date.now()); try { const t = await r.text(); console.log('BODY', t.slice(0,300)); } catch(e){ console.log('BODYERR', e.message); } } });
p.on('requestfailed', (r) => { if (r.url().includes('/api/v1/ai/analyst')) console.log('REQFAIL', r.failure()?.errorText); });
await p.goto('http://localhost:3344', { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForTimeout(2600);
await p.getByRole('button', { name: /Open Workspace/i }).first().click();
await p.waitForTimeout(1300);
await p.getByRole('button', { name: /Ask AI Analyst/i }).first().click();
await p.waitForTimeout(700);
console.log('dialog buttons', await p.locator('[role="dialog"] button').allInnerTexts());
await p.locator('[role="dialog"] button', { hasText: 'Why can Maya Chen reach Production Customer Records' }).first().click();
console.log('clicked prompt at', new Date().toISOString());
await p.screenshot({ path: 'video/research/probe/ai_loading.png' });
try {
  await p.waitForFunction(() => document.body.innerText.includes('Executive Summary') || document.body.innerText.includes('AI Analysis Unavailable'), { timeout: 120000 });
  console.log('RESULT STATE at', new Date().toISOString());
  console.log((await p.locator('[role="dialog"]').innerText()).slice(0, 700).replace(/\n+/g,' | '));
  await p.screenshot({ path: 'video/research/probe/ai_result_state.png' });
} catch(e) { console.log('WAIT ERR', e.message.slice(0,120)); console.log((await p.locator('[role="dialog"]').innerText()).slice(0,500).replace(/\n+/g,' | ')); }
await browser.close();
