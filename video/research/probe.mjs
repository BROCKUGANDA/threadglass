import pw from '../tooling/node_modules/playwright-core/index.js';
const { chromium } = pw;
import fs from 'node:fs';
const exe = 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
fs.mkdirSync('video/research/probe', { recursive: true });
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1'] });
async function newApp() {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR:', e.message.slice(0,200)));
  await page.goto('http://localhost:3344', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /Open Workspace/i }).first().click();
  await page.waitForTimeout(1200);
  return page;
}
async function nav(page, name) { await page.locator('aside nav button', { hasText: name }).first().click(); await page.waitForTimeout(700); }
const log = (...a) => console.log(...a);

// 1 counterfactual
{
  const p = await newApp(); await nav(p, 'Counterfactual Lab');
  const topBefore = await p.locator('main').innerText();
  log('CF before:', topBefore.match(/Baseline Reachable Resources\s*\n?\s*\d+[\s\S]{0,180}/)?.[0]?.replace(/\n+/g,' | '));
  await p.getByRole('button', { name: /Play Propagation/i }).click();
  await p.waitForTimeout(5200);
  await p.screenshot({ path: 'video/research/probe/cf_after_play.png' });
  const cb = p.locator('label', { hasText: 'Sever MCP Warehouse Bridge' }).first();
  log('CF label count:', await cb.count());
  await cb.click();
  await p.waitForTimeout(1600);
  await p.screenshot({ path: 'video/research/probe/cf_after_mitigate.png' });
  const after = await p.locator('main').innerText();
  log('CF after mitigation:', after.slice(0, after.indexOf('Scenario Parameters')).replace(/\n+/g,' | '));
  await p.context().close();
}
// 2 remediation
{
  const p = await newApp(); await nav(p, 'Remediation Studio');
  const btn1 = p.getByRole('button', { name: /1\. Simulate & Verify Preservation/i });
  log('REM sim disabled?', await btn1.isDisabled());
  await btn1.click(); await p.waitForTimeout(1400);
  await p.screenshot({ path: 'video/research/probe/rem_simulated.png' });
  const sw = p.getByRole('button', { name: /Switch to Marcus Vance/i });
  log('REM switch count', await sw.count());
  if (await sw.count()) { await sw.click(); await p.waitForTimeout(600); }
  const btn2 = p.getByRole('button', { name: /2\. Approve/i });
  log('REM approve disabled?', await btn2.isDisabled());
  await btn2.click(); await p.waitForTimeout(1100);
  await p.screenshot({ path: 'video/research/probe/rem_approved.png' });
  const btn3 = p.getByRole('button', { name: /3\. Apply to Simulation/i });
  log('REM apply disabled?', await btn3.isDisabled());
  await btn3.click(); await p.waitForTimeout(1800);
  await p.screenshot({ path: 'video/research/probe/rem_verified.png' });
  const txt = await p.locator('main').innerText();
  log('REM tail:', txt.slice(0, 1400).replace(/\n+/g,' | '));
  await p.context().close();
}
// 3 pathspec
{
  const p = await newApp(); await nav(p, 'PathSpec Studio');
  await p.getByRole('button', { name: /Run All Suite/i }).click(); await p.waitForTimeout(1600);
  await p.screenshot({ path: 'video/research/probe/ps_suite.png' });
  log('PS toast:', await p.locator('body').innerText().then(t=>t.match(/PathSpec[^\n]{0,140}/g)?.slice(-4)));
  const draft = p.getByRole('button', { name: /Draft Fix for edge-flagship-3-bridge/i });
  log('PS draft count', await draft.count());
  if (await draft.count()) { await draft.click(); await p.waitForTimeout(1200); log('PS after draft url/text:', (await p.locator('main').innerText()).slice(0,260).replace(/\n+/g,' | ')); }
  await p.context().close();
}
// 4 thread map
{
  const p = await newApp(); await nav(p, 'Thread Map');
  await p.getByRole('button', { name: /Isolate Traced Chain/i }).click(); await p.waitForTimeout(1000);
  await p.screenshot({ path: 'video/research/probe/tm_isolate.png' });
  const insp = p.getByRole('button', { name: /Inspect Nexus Reporting Agent/i });
  log('TM inspect count', await insp.count());
  if (await insp.count()) { await insp.click(); await p.waitForTimeout(900); await p.screenshot({ path: 'video/research/probe/tm_inspect.png' }); log('TM panel:', (await p.locator('main').innerText()).match(/Nexus Reporting Agent[\s\S]{0,600}/)?.[0]?.replace(/\n+/g,' | ')); }
  await p.context().close();
}
// 5 evidence
{
  const p = await newApp(); await nav(p, 'Evidence Vault');
  await p.getByRole('button', { name: /Re-Verify Chain/i }).click(); await p.waitForTimeout(1600);
  await p.screenshot({ path: 'video/research/probe/ev_verify.png' });
  log('EV:', (await p.locator('main').innerText()).slice(0,500).replace(/\n+/g,' | '));
  await p.context().close();
}
await browser.close();
