import { launchApp, injectCursor, clickText, clickAt, startRec, encodeRec, probe, sleep, moveTo, navTo } from './capture_lib.mjs';
import fs from 'node:fs';

const OUT = '../raw-footage';
fs.mkdirSync(OUT, { recursive: true });
const used = [];

async function fresh({ cursor = true } = {}) {
  const { browser, page } = await launchApp();
  if (cursor) await injectCursor(page);
  return { browser, page };
}
async function prepEnter(page) {
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Open Workspace/i.test(x.innerText || '')); if (b) b.click(); });
  await sleep(1500);
}
async function prepNav(page, label) {
  await page.evaluate((t) => { const b = [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').replace(/\s+/g, ' ').trim() === t) || [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').includes(t)); if (b) b.click(); }, label);
  await sleep(1000);
}
async function centerOfText(page, text, sel = 'button, a, [role="button"], label, summary') {
  const pt = await page.evaluate(({ t, s }) => {
    const els = Array.from(document.querySelectorAll(s));
    const el = els.find((e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().includes(t)) || els.find((e) => (e.getAttribute('aria-label') || '').includes(t));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, { t: text, s: sel });
  if (!pt) throw new Error('centerOfText not found: ' + text);
  return pt;
}
async function nodeCenter(page, text) {
  const pt = await page.evaluate((t) => {
    const els = Array.from(document.querySelectorAll('.react-flow__node'));
    const el = els.find((e) => (e.innerText || '').includes(t));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, text);
  if (!pt) throw new Error('nodeCenter not found: ' + text);
  return pt;
}
async function waitTo(rec, t) {
  const d = t - rec.now();
  if (d > 0) await sleep(d * 1000);
}
async function mouseClick(page) {
  await page.mouse.down(); await sleep(80); await page.mouse.up();
}
async function smoothScroll(page, dy, durationMs) {
  const steps = Math.max(6, Math.round(durationMs / 40));
  for (let i = 0; i < steps; i++) { await page.mouse.wheel({ deltaY: dy / steps }); await sleep(durationMs / steps); }
}
async function smoothDrawerScroll(page, dy, durationMs) {
  await page.evaluate(({ dy, durationMs }) => new Promise((resolve) => {
    const dlg = document.querySelector('[role="dialog"]');
    const el = dlg?.querySelector('.overflow-y-auto');
    if (!el) return resolve();
    const start = el.scrollTop, t0 = performance.now();
    const tick = (now) => { const p = Math.min(1, (now - t0) / durationMs); const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; el.scrollTop = start + dy * e; if (p < 1) requestAnimationFrame(tick); else resolve(); };
    requestAnimationFrame(tick);
  }), { dy, durationMs });
}

async function finish(browser, rec, name, usedDur, actions = {}) {
  await sleep(500);
  const out = await rec.stop();
  const mp4 = `${OUT}/${name}.mp4`;
  encodeRec(out, mp4);
  const pr = probe(mp4);
  const info = { name, recordedSec: +out.dur.toFixed(2), encodedSec: pr.format?.duration, usedDur, frames: out.frames.length, actions };
  used.push(info);
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(info, null, 2));
  console.log('DONE', name, JSON.stringify({ rec: +out.dur.toFixed(2), enc: pr.format?.duration, frames: out.frames.length, actions }));
  await browser.close();
}

// 1. landing hero
{
  const { browser, page } = await fresh({ cursor: false });
  const rec = await startRec(page, `${OUT}/frames-s1-hero`);
  await waitTo(rec, 8.3);
  await finish(browser, rec, 's1_landing_hero', 6.5);
}
// 2. landing proof
{
  const { browser, page } = await fresh();
  const y = await page.evaluate(() => document.getElementById('pathspec-proof').getBoundingClientRect().top + window.scrollY - 64);
  await page.evaluate((yy) => window.scrollTo(0, yy), y);
  await sleep(700);
  const rec = await startRec(page, `${OUT}/frames-s1-proof`);
  const btn = await centerOfText(page, 'Simulate Fix: Sever Legacy ETL AssumeRole');
  await moveTo(page, btn.x, btn.y, 900);
  await sleep(160);
  await mouseClick(page);
  const actions = { clickFix: +rec.now().toFixed(2) };
  await sleep(1300);
  await moveTo(page, 900, 690, 900);
  await sleep(700);
  await moveTo(page, 1510, 410, 800);
  await sleep(600);
  await moveTo(page, 620, 410, 900);
  await waitTo(rec, 9.2);
  await finish(browser, rec, 's1_landing_proof', 9.5, actions);
}
// 3. overview
{
  const { browser, page } = await fresh();
  const rec = await startRec(page, `${OUT}/frames-s2-overview`);
  await waitTo(rec, 0.25);
  await clickText(page, 'Open Workspace', { move: 650, after: 1500 });
  const actions = { enterWorkspace: +rec.now().toFixed(2) };
  await waitTo(rec, 3.0); await moveTo(page, 780, 470, 800);
  await waitTo(rec, 6.0); await moveTo(page, 1150, 690, 800);
  await waitTo(rec, 8.0); await moveTo(page, 1650, 680, 800);
  await waitTo(rec, 10.0); await moveTo(page, 1000, 805, 800);
  await waitTo(rec, 12.0); await moveTo(page, 850, 910, 800);
  await waitTo(rec, 14.0); await moveTo(page, 1540, 930, 800);
  await waitTo(rec, 16.0); await moveTo(page, 1365, 400, 800);
  await waitTo(rec, 18.5); await moveTo(page, 1375, 170, 800);
  await waitTo(rec, 21.1);
  await finish(browser, rec, 's2_overview', 21.0, actions);
}
// 4. identity universe
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Identity Universe');
  const rec = await startRec(page, `${OUT}/frames-s3-identity`);
  await waitTo(rec, 0.3); await moveTo(page, 720, 242, 800);
  await waitTo(rec, 2.2); await moveTo(page, 850, 440, 1000);
  await waitTo(rec, 3.8); await smoothScroll(page, 360, 1300);
  await waitTo(rec, 5.6); await moveTo(page, 900, 760, 900);
  await waitTo(rec, 7.8); await smoothScroll(page, -360, 1100);
  await waitTo(rec, 9.6); await moveTo(page, 720, 250, 700);
  await waitTo(rec, 10.8);
  await finish(browser, rec, 's3_identity', 10.6);
}
// 5. thread map
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Thread Map');
  const rec = await startRec(page, `${OUT}/frames-s3-threadmap`);
  await waitTo(rec, 0.2);
  const iso = await centerOfText(page, 'Isolate Traced Chain');
  await moveTo(page, iso.x, iso.y, 500); await sleep(120); await mouseClick(page);
  const actions = { isolate: +rec.now().toFixed(2) };
  await sleep(1400);
  await moveTo(page, 460, 440, 500); await sleep(400);
  await moveTo(page, 640, 440, 500); await sleep(400);
  await moveTo(page, 880, 440, 500); await sleep(400);
  const insp = await centerOfText(page, 'Inspect Nexus Reporting Agent');
  await moveTo(page, insp.x, insp.y, 650); await sleep(120); await mouseClick(page);
  actions.inspect = +rec.now().toFixed(2);
  await sleep(1100);
  await moveTo(page, 1550, 480, 700); await sleep(700);
  await moveTo(page, 1550, 570, 700); await sleep(650);
  for (const [label, k] of [['MCP Warehouse Bridge', 'clickMcp'], ['svc-etl-legacy-sync', 'clickSvc'], ['Production Customer Records', 'clickProd']]) {
    const n = await nodeCenter(page, label);
    await moveTo(page, n.x, n.y, 650); await sleep(110); await mouseClick(page);
    actions[k] = +rec.now().toFixed(2);
    await sleep(750);
  }
  await moveTo(page, 1500, 500, 800);
  await waitTo(rec, 15.7);
  await finish(browser, rec, 's3_threadmap', 15.6, actions);
}
// 6. exposure paths
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Exposure Paths');
  const rec = await startRec(page, `${OUT}/frames-s4-exposure`);
  await waitTo(rec, 0.25); await moveTo(page, 660, 400, 650); await sleep(120); await mouseClick(page);
  const actions = { clickSecondFinding: +rec.now().toFixed(2) };
  await sleep(1100);
  await moveTo(page, 1450, 390, 800); await sleep(800);
  await moveTo(page, 1450, 500, 800); await sleep(700);
  await moveTo(page, 1400, 720, 800); await sleep(650);
  await waitTo(rec, 5.9);
  await finish(browser, rec, 's4_exposure', 5.8, actions);
}
// 7. counterfactual lab
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Counterfactual Lab');
  for (let i = 0; i < 5; i++) { await page.evaluate(() => document.querySelector('button[aria-label="Step back one hop"]')?.click()); await sleep(80); }
  await sleep(700);
  const rec = await startRec(page, `${OUT}/frames-s4-counterfactual`);
  const actions = {};
  await waitTo(rec, 0.35);
  let pb = await centerOfText(page, 'Play Propagation');
  await moveTo(page, pb.x, pb.y, 600); await sleep(120); await mouseClick(page);
  actions.play = +rec.now().toFixed(2);
  await sleep(5500);
  await waitTo(rec, 6.2);
  const cb = await centerOfText(page, 'Sever MCP Warehouse Bridge', 'label, button, [role="button"]');
  await moveTo(page, cb.x, cb.y, 800); await sleep(140); await mouseClick(page);
  actions.severBridge = +rec.now().toFixed(2);
  await sleep(1700);
  await waitTo(rec, 9.6); await moveTo(page, 1165, 140, 800);
  await waitTo(rec, 11.4); await moveTo(page, 1620, 140, 800);
  await waitTo(rec, 12.9); await moveTo(page, pb.x, pb.y, 700);
  await waitTo(rec, 13.8); await mouseClick(page);
  actions.replay = +rec.now().toFixed(2);
  await sleep(2700);
  await moveTo(page, 1100, 490, 800);
  await waitTo(rec, 17.9);
  await finish(browser, rec, 's4_counterfactual', 18.0, actions);
}
// 8. pathspec baseline
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'PathSpec Studio');
  const rec = await startRec(page, `${OUT}/frames-s5-pathspec-baseline`);
  const actions = {};
  await waitTo(rec, 0.3); await moveTo(page, 1180, 380, 800);
  await waitTo(rec, 2.0); await moveTo(page, 590, 300, 800);
  await waitTo(rec, 3.3); await moveTo(page, 590, 650, 800);
  await waitTo(rec, 4.7); await moveTo(page, 1280, 400, 800);
  await waitTo(rec, 6.2); const run = await centerOfText(page, 'Run All Suite'); await moveTo(page, run.x, run.y, 750);
  await waitTo(rec, 8.55); await mouseClick(page); actions.runSuite = +rec.now().toFixed(2);
  await sleep(1200);
  await waitTo(rec, 10.2); await moveTo(page, 720, 120, 700);
  await waitTo(rec, 11.1); await moveTo(page, 1200, 660, 800);
  await waitTo(rec, 12.3);
  await finish(browser, rec, 's5_pathspec_baseline', 12.5, actions);
}
// 9. pathspec after mitigation
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Counterfactual Lab');
  const cb = await centerOfText(page, 'Sever MCP Warehouse Bridge', 'label, button, [role="button"]');
  await page.mouse.click(cb.x, cb.y); await sleep(900);
  await prepNav(page, 'PathSpec Studio');
  await sleep(500);
  const rec = await startRec(page, `${OUT}/frames-s5-pathspec-after`);
  const actions = {};
  await waitTo(rec, 0.3); const run = await centerOfText(page, 'Run All Suite'); await moveTo(page, run.x, run.y, 650);
  await waitTo(rec, 0.95); await mouseClick(page); actions.runSuite = +rec.now().toFixed(2);
  await sleep(1300);
  await waitTo(rec, 2.5); await moveTo(page, 590, 300, 750);
  await waitTo(rec, 3.6); await moveTo(page, 700, 120, 700);
  await waitTo(rec, 4.6); await moveTo(page, 590, 475, 800);
  await waitTo(rec, 5.8); await moveTo(page, 1300, 800, 800);
  await waitTo(rec, 6.8);
  await finish(browser, rec, 's5_pathspec_after', 6.7, actions);
}
// 10. remediation studio
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Remediation Studio');
  const rec = await startRec(page, `${OUT}/frames-s6-remediation`);
  const actions = {};
  await waitTo(rec, 0.3); await moveTo(page, 906, 211, 650);
  await waitTo(rec, 1.4); await moveTo(page, 1160, 211, 650);
  await waitTo(rec, 2.5); await moveTo(page, 1730, 211, 750);
  await waitTo(rec, 3.7); await moveTo(page, 1160, 305, 750);
  await waitTo(rec, 5.5); let b = await centerOfText(page, '1. Simulate & Verify Preservation'); await moveTo(page, b.x, b.y, 650);
  await waitTo(rec, 6.25); await mouseClick(page); actions.simulate = +rec.now().toFixed(2);
  await sleep(1300);
  await waitTo(rec, 8.4); await moveTo(page, 1100, 655, 800);
  await waitTo(rec, 11.0); await moveTo(page, 1300, 745, 700);
  await waitTo(rec, 13.3); b = await centerOfText(page, 'Switch to Marcus Vance'); await moveTo(page, b.x, b.y, 800);
  await waitTo(rec, 14.25); await mouseClick(page); actions.switchCiso = +rec.now().toFixed(2);
  await sleep(900);
  b = await centerOfText(page, '2. Approve (CISO/Owner)'); await moveTo(page, b.x, b.y, 700); await sleep(120); await mouseClick(page); actions.approve = +rec.now().toFixed(2);
  await sleep(1100);
  b = await centerOfText(page, '3. Apply to Simulation & Re-Verify'); await moveTo(page, b.x, b.y, 700); await sleep(120); await mouseClick(page); actions.apply = +rec.now().toFixed(2);
  await sleep(1700);
  await moveTo(page, 1300, 588, 800);
  await waitTo(rec, 21.6); await moveTo(page, 1580, 588, 700);
  await waitTo(rec, 22.8); await moveTo(page, 1300, 772, 800);
  await waitTo(rec, 24.0); await moveTo(page, 1320, 604, 800);
  await waitTo(rec, 25.7);
  await finish(browser, rec, 's6_remediation', 25.8, actions);
}
// 11. evidence vault
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Evidence Vault');
  const rec = await startRec(page, `${OUT}/frames-s7-evidence`);
  const actions = {};
  await waitTo(rec, 0.25); const b = await centerOfText(page, 'Re-Verify Chain'); await moveTo(page, b.x, b.y, 650);
  await waitTo(rec, 0.9); await mouseClick(page); actions.reverify = +rec.now().toFixed(2);
  await sleep(1600);
  await waitTo(rec, 2.9); await moveTo(page, 850, 225, 800);
  await waitTo(rec, 4.3);
  await finish(browser, rec, 's7_evidence', 4.4, actions);
}
// 12. reports
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Reports');
  const rec = await startRec(page, `${OUT}/frames-s7-reports`);
  const actions = {};
  await waitTo(rec, 0.25); const tab = await centerOfText(page, 'PathSpec Invariant Compliance'); await moveTo(page, tab.x, tab.y, 650);
  await waitTo(rec, 0.9); await mouseClick(page); actions.selectReport = +rec.now().toFixed(2);
  await sleep(800);
  await waitTo(rec, 1.8); await moveTo(page, 570, 160, 600); await sleep(550);
  await moveTo(page, 660, 160, 500); await sleep(500);
  await moveTo(page, 735, 160, 500); await sleep(500);
  await waitTo(rec, 3.65);
  await finish(browser, rec, 's7_reports', 3.6, actions);
}
// 13. AI analyst (two parts)
{
  const { browser, page } = await fresh();
  await prepEnter(page);
  await clickText(page, 'Ask AI Analyst', { move: 350, after: 1050 });
  await sleep(500);
  const recA = await startRec(page, `${OUT}/frames-s7-ai-prompt`);
  const promptBtn = await centerOfText(page, 'Why can Maya Chen reach Production Customer Records');
  await moveTo(page, promptBtn.x, promptBtn.y, 500); await sleep(120); await mouseClick(page);
  const clickAtSec = +recA.now().toFixed(2);
  await sleep(1400);
  const outA = await recA.stop();
  encodeRec(outA, `${OUT}/s7_ai_prompt.mp4`);
  console.log('DONE s7_ai_prompt', JSON.stringify({ rec: +outA.dur.toFixed(2), enc: probe(`${OUT}/s7_ai_prompt.mp4`).format?.duration, frames: outA.frames.length, actions: { promptClick: clickAtSec } }));
  used.push({ name: 's7_ai_prompt', recordedSec: +outA.dur.toFixed(2), encodedSec: probe(`${OUT}/s7_ai_prompt.mp4`).format?.duration, usedDur: 2.0, frames: outA.frames.length, actions: { promptClick: clickAtSec } });
  const tWait = Date.now();
  await page.waitForFunction(() => document.body.innerText.includes('Executive Summary') && document.body.innerText.includes('Confirmed Evidence'), { timeout: 120000 });
  const aiWait = +((Date.now() - tWait) / 1000).toFixed(2);
  await sleep(700);
  const recB = await startRec(page, `${OUT}/frames-s7-ai-result`);
  const actionsB = { aiWait };
  await waitTo(recB, 0.4); await moveTo(page, 1520, 360, 800); await sleep(900);
  await smoothDrawerScroll(page, 300, 900); await sleep(500);
  await moveTo(page, 1510, 420, 700); await sleep(900);
  await smoothDrawerScroll(page, 340, 900); await sleep(500);
  await moveTo(page, 1510, 480, 700); await sleep(900);
  await smoothDrawerScroll(page, 430, 1000); await sleep(600);
  await moveTo(page, 1520, 600, 800); await sleep(1400);
  actionsB.scrollDone = +recB.now().toFixed(2);
  await smoothDrawerScroll(page, -1000, 1100); await sleep(500);
  await moveTo(page, 1510, 390, 800); await sleep(900);
  await moveTo(page, 1510, 310, 700);
  await waitTo(recB, 15.0);
  const outB = await recB.stop();
  encodeRec(outB, `${OUT}/s7_ai_result.mp4`);
  console.log('DONE s7_ai_result', JSON.stringify({ rec: +outB.dur.toFixed(2), enc: probe(`${OUT}/s7_ai_result.mp4`).format?.duration, frames: outB.frames.length, actions: actionsB }));
  used.push({ name: 's7_ai_result', recordedSec: +outB.dur.toFixed(2), encodedSec: probe(`${OUT}/s7_ai_result.mp4`).format?.duration, usedDur: 14.2, frames: outB.frames.length, actions: actionsB });
  await browser.close();
}
// 14. telemetry
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, '3D Telemetry Hub'); await sleep(900);
  const rec = await startRec(page, `${OUT}/frames-s8-telemetry`);
  await waitTo(rec, 0.35); await moveTo(page, 1000, 650, 750);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) { const p = i / 24; await page.mouse.move(1000 + 200 * p, 650 - 70 * p); await sleep(40); }
  await page.mouse.up();
  await sleep(900);
  await waitTo(rec, 3.0); const cc = await centerOfText(page, 'Crown Core'); await moveTo(page, cc.x, cc.y, 650);
  await waitTo(rec, 3.7); await mouseClick(page);
  await sleep(1000);
  await moveTo(page, 1000, 650, 700);
  await waitTo(rec, 5.45);
  await finish(browser, rec, 's8_telemetry', 4.8, { dragStart: 0.9, clickCrownCore: 3.8 });
}
// 15. integrations
{
  const { browser, page } = await fresh();
  await prepEnter(page); await prepNav(page, 'Integrations');
  const rec = await startRec(page, `${OUT}/frames-s8-integrations`);
  await waitTo(rec, 0.3); await moveTo(page, 590, 270, 750);
  await waitTo(rec, 1.3); await moveTo(page, 590, 650, 800);
  await waitTo(rec, 2.5); await moveTo(page, 600, 745, 700);
  await waitTo(rec, 3.4); await moveTo(page, 960, 880, 800);
  await waitTo(rec, 4.6);
  await finish(browser, rec, 's8_integrations', 4.5);
}
fs.writeFileSync(`${OUT}/capture-summary.json`, JSON.stringify(used, null, 2));
console.log('ALL CAPTURES DONE');
