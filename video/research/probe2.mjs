import pw from '../tooling/node_modules/playwright-core/index.js';
const { chromium } = pw;
const exe = 'C:/Users/HP/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--force-device-scale-factor=1'] });
async function app() {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto('http://localhost:3344', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForTimeout(2600);
  await p.getByRole('button', { name: /Open Workspace/i }).first().click();
  await p.waitForTimeout(1200);
  return p;
}
async function nav(p, name) { await p.locator('aside nav button', { hasText: name }).first().click(); await p.waitForTimeout(800); }
// pathspec after mitigation
{
  const p = await app();
  await nav(p, 'Counterfactual Lab');
  await p.locator('label', { hasText: 'Sever MCP Warehouse Bridge' }).first().click();
  await p.waitForTimeout(900);
  await nav(p, 'PathSpec Studio');
  console.log('PS after toggle top:', (await p.locator('main').innerText()).slice(0, 380).replace(/\n+/g,' | '));
  await p.screenshot({ path: 'video/research/probe/ps_after_toggle.png' });
  await p.getByRole('button', { name: /Run All Suite/i }).click();
  await p.waitForTimeout(1400);
  console.log('PS after run:', (await p.locator('main').innerText()).slice(0, 260).replace(/\n+/g,' | '));
  await p.screenshot({ path: 'video/research/probe/ps_after_run.png' });
  await p.context().close();
}
// thread map node click
{
  const p = await app(); await nav(p, 'Thread Map');
  await p.getByRole('button', { name: /Isolate Traced Chain/i }).click(); await p.waitForTimeout(900);
  const clickNode = async (label) => {
    const box = await p.evaluate((t) => {
      const el = Array.from(document.querySelectorAll('.react-flow__node')).find(n => (n.innerText||'').includes(t));
      if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2, text: (el.innerText||'').replace(/\s+/g,' ') };
    }, label);
    console.log('node', label, box);
    if (box) { await p.mouse.click(box.x, box.y); await p.waitForTimeout(500); console.log('panel:', (await p.locator('main').innerText()).match(/IDENTITY[\s\S]{0,260}/)?.[0]?.replace(/\n+/g,' | ')); }
  };
  await clickNode('MCP Warehouse Bridge'); await clickNode('svc-etl-legacy-sync'); await clickNode('Production Customer Records');
  await p.screenshot({ path: 'video/research/probe/tm_node_prod.png' });
  await p.context().close();
}
// landing proof scroll offset
{
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); await p.goto('http://localhost:3344', { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForTimeout(2600);
  const y = await p.evaluate(() => document.getElementById('pathspec-proof').getBoundingClientRect().top + window.scrollY - 64);
  await p.evaluate((yy) => window.scrollTo(0, yy), y); await p.waitForTimeout(600);
  console.log('proof scrollY', await p.evaluate(() => window.scrollY), 'rect', await p.evaluate(() => { const r=document.getElementById('pathspec-proof').getBoundingClientRect(); return {top:r.top,bottom:r.bottom,height:r.height}; }));
  await p.screenshot({ path: 'video/research/probe/landing_proof_top.png' });
  await p.getByRole('button', { name: /Simulate Fix: Sever Legacy ETL AssumeRole/i }).click(); await p.waitForTimeout(700);
  await p.screenshot({ path: 'video/research/probe/landing_proof_after.png' });
  await ctx.close();
}
await browser.close();
