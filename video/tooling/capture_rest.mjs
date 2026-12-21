import { launchApp, injectCursor, clickText, startRec, encodeRec, probe, sleep, moveTo } from './capture_lib_fast.mjs';
import fs from 'node:fs';
const OUT = '../raw-footage';
const used = [];

async function fresh() { const { browser, page } = await launchApp(); await injectCursor(page); return { browser, page }; }
async function prepEnter(page) { await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Open Workspace/i.test(x.innerText || '')); if (b) b.click(); }); await sleep(1500); }
async function prepNav(page, label) { await page.evaluate((t) => { const b = [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').replace(/\s+/g, ' ').trim() === t) || [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').includes(t)); if (b) b.click(); }, label); await sleep(950); }
async function centerOfText(page, text, sel = 'button, a, [role="button"], label, summary') {
  const pt = await page.evaluate(({ t, s }) => { const els = Array.from(document.querySelectorAll(s)); const el = els.find((e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().includes(t)) || els.find((e) => (e.getAttribute('aria-label') || '').includes(t)); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, { t: text, s: sel });
  if (!pt) throw new Error('centerOfText not found: ' + text); return pt;
}
async function waitTo(rec, t) { const d = t - rec.now(); if (d > 0) await sleep(d * 1000); }
async function mouseClick(page) { await page.mouse.down(); await sleep(65); await page.mouse.up(); }
async function clickNow(page, moveDur = 550, settle = 100) { await sleep(settle); await mouseClick(page); }
async function smoothDrawerScroll(page, dy, durationMs) {
  await page.evaluate(({ dy, durationMs }) => new Promise((resolve) => { const dlg = document.querySelector('[role="dialog"]'); const el = dlg?.querySelector('.overflow-y-auto'); if (!el) return resolve(); const start = el.scrollTop, t0 = performance.now(); const tick = (now) => { const p = Math.min(1, (now - t0) / durationMs); const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; el.scrollTop = start + dy * e; if (p < 1) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); }), { dy, durationMs });
}
async function finish(browser, rec, name, usedDur, actions = {}) {
  const out = await rec.stop(); const mp4 = `${OUT}/${name}.mp4`; encodeRec(out, mp4); const pr = probe(mp4);
  const info = { name, recordedSec: +out.dur.toFixed(2), encodedSec: pr.format?.duration, usedDur, frames: out.frames.length, actions };
  used.push(info); fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(info, null, 2));
  console.log('DONE', name, JSON.stringify({ rec: +out.dur.toFixed(2), enc: pr.format?.duration, frames: out.frames.length, actions })); await browser.close();
}

// pathspec baseline
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'PathSpec Studio');
  const rec = await startRec(page, `${OUT}/frames-s5-pathspec-baseline`); const actions = {};
  await waitTo(rec, 0.2); await moveTo(page, 1180, 380, 750);
  await waitTo(rec, 1.9); await moveTo(page, 590, 300, 600);
  await waitTo(rec, 3.1); await moveTo(page, 590, 650, 600);
  await waitTo(rec, 4.5); await moveTo(page, 1280, 420, 650);
  await waitTo(rec, 6.1); const run = await centerOfText(page, 'Run All Suite'); await moveTo(page, run.x, run.y, 650);
  await waitTo(rec, 8.35); await clickNow(page); actions.runSuite = +rec.now().toFixed(2);
  await sleep(1100);
  await waitTo(rec, 10.2); await moveTo(page, 880, 120, 600);
  await waitTo(rec, 11.1); await moveTo(page, 1200, 660, 650);
  await waitTo(rec, 12.45); await finish(browser, rec, 's5_pathspec_baseline', 12.5, actions);
}
// pathspec after mitigation
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'Counterfactual Lab');
  const cb = await centerOfText(page, 'Sever MCP Warehouse Bridge', 'label, button, [role="button"]'); await page.mouse.click(cb.x, cb.y); await sleep(700); await prepNav(page, 'PathSpec Studio'); await sleep(400);
  const rec = await startRec(page, `${OUT}/frames-s5-pathspec-after`); const actions = {};
  await waitTo(rec, 0.2); const run = await centerOfText(page, 'Run All Suite'); await moveTo(page, run.x, run.y, 600);
  await waitTo(rec, 0.95); await clickNow(page); actions.runSuite = +rec.now().toFixed(2);
  await sleep(1100);
  await waitTo(rec, 2.5); await moveTo(page, 590, 300, 650);
  await waitTo(rec, 3.5); await moveTo(page, 800, 120, 550);
  await waitTo(rec, 4.45); await moveTo(page, 590, 475, 600);
  await waitTo(rec, 5.55); await moveTo(page, 1300, 800, 650);
  await waitTo(rec, 6.75); await finish(browser, rec, 's5_pathspec_after', 6.7, actions);
}
// remediation
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'Remediation Studio');
  const rec = await startRec(page, `${OUT}/frames-s6-remediation`); const actions = {};
  await waitTo(rec, 0.2); await moveTo(page, 906, 211, 650);
  await waitTo(rec, 1.35); await moveTo(page, 1160, 211, 550);
  await waitTo(rec, 2.45); await moveTo(page, 1730, 211, 650);
  await waitTo(rec, 3.7); await moveTo(page, 1160, 305, 650);
  await waitTo(rec, 5.45); let b = await centerOfText(page, '1. Simulate & Verify Preservation'); await moveTo(page, b.x, b.y, 600);
  await waitTo(rec, 6.2); await clickNow(page); actions.simulate = +rec.now().toFixed(2);
  await sleep(1200);
  await waitTo(rec, 8.3); await moveTo(page, 1100, 650, 650);
  await waitTo(rec, 11.1); b = await centerOfText(page, '2. Approve (CISO/Owner)'); await moveTo(page, b.x, b.y, 650);
  await waitTo(rec, 13.35); b = await centerOfText(page, 'Switch to Marcus Vance'); await moveTo(page, b.x, b.y, 700);
  await waitTo(rec, 14.25); await clickNow(page); actions.switchCiso = +rec.now().toFixed(2);
  await sleep(850);
  b = await centerOfText(page, '2. Approve (CISO/Owner)'); await moveTo(page, b.x, b.y, 600);
  await waitTo(rec, 15.95); await clickNow(page); actions.approve = +rec.now().toFixed(2);
  await sleep(1000);
  b = await centerOfText(page, '3. Apply to Simulation & Re-Verify'); await moveTo(page, b.x, b.y, 600);
  await waitTo(rec, 17.85); await clickNow(page); actions.apply = +rec.now().toFixed(2);
  await sleep(1600);
  await waitTo(rec, 20.2); await moveTo(page, 1300, 588, 650);
  await waitTo(rec, 21.4); await moveTo(page, 1580, 588, 550);
  await waitTo(rec, 22.6); await moveTo(page, 1300, 772, 650);
  await waitTo(rec, 23.8); await moveTo(page, 1320, 604, 650);
  await waitTo(rec, 25.55); await finish(browser, rec, 's6_remediation', 25.5, actions);
}
// evidence
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'Evidence Vault');
  const rec = await startRec(page, `${OUT}/frames-s7-evidence`); const actions = {};
  await waitTo(rec, 0.2); const b = await centerOfText(page, 'Re-Verify Chain'); await moveTo(page, b.x, b.y, 600);
  await waitTo(rec, 0.9); await clickNow(page); actions.reverify = +rec.now().toFixed(2);
  await sleep(1500);
  await waitTo(rec, 2.85); await moveTo(page, 850, 225, 650);
  await waitTo(rec, 4.35); await finish(browser, rec, 's7_evidence', 4.4, actions);
}
// reports
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'Reports');
  const rec = await startRec(page, `${OUT}/frames-s7-reports`); const actions = {};
  await waitTo(rec, 0.2); const tab = await centerOfText(page, 'PathSpec Invariant Compliance'); await moveTo(page, tab.x, tab.y, 600);
  await waitTo(rec, 0.9); await clickNow(page); actions.selectReport = +rec.now().toFixed(2);
  await sleep(700);
  await waitTo(rec, 1.75); await moveTo(page, 570, 160, 450);
  await waitTo(rec, 2.3); await moveTo(page, 660, 160, 450);
  await waitTo(rec, 2.85); await moveTo(page, 740, 160, 450);
  await waitTo(rec, 3.75); await finish(browser, rec, 's7_reports', 3.8, actions);
}
// AI analyst
{
  const { browser, page } = await fresh(); await prepEnter(page);
  await clickText(page, 'Ask AI Analyst', { move: 350, after: 950 }); await sleep(350);
  const recA = await startRec(page, `${OUT}/frames-s7-ai-prompt`);
  await waitTo(recA, 0.15); const pb = await centerOfText(page, 'Why can Maya Chen reach Production Customer Records'); await moveTo(page, pb.x, pb.y, 500);
  await waitTo(recA, 0.82); await clickNow(page); const promptClick = +recA.now().toFixed(2);
  await sleep(1300);
  const outA = await recA.stop(); encodeRec(outA, `${OUT}/s7_ai_prompt.mp4`); let prA = probe(`${OUT}/s7_ai_prompt.mp4`);
  console.log('DONE s7_ai_prompt', JSON.stringify({ rec: +outA.dur.toFixed(2), enc: prA.format?.duration, frames: outA.frames.length, promptClick }));
  used.push({ name: 's7_ai_prompt', recordedSec: +outA.dur.toFixed(2), encodedSec: prA.format?.duration, usedDur: 2.0, frames: outA.frames.length, actions: { promptClick } });
  const tWait = Date.now();
  await page.waitForFunction(() => document.body.innerText.includes('Executive Summary') && document.body.innerText.includes('Confirmed Evidence'), { timeout: 150000 });
  const aiWait = +((Date.now() - tWait) / 1000).toFixed(2); await sleep(600);
  const recB = await startRec(page, `${OUT}/frames-s7-ai-result`); const actionsB = { aiWait };
  await waitTo(recB, 0.35); await moveTo(page, 1520, 360, 650); await sleep(800);
  await smoothDrawerScroll(page, 300, 850); await sleep(350);
  await moveTo(page, 1510, 420, 550); await sleep(700);
  await smoothDrawerScroll(page, 360, 850); await sleep(350);
  await moveTo(page, 1510, 470, 550); await sleep(700);
  await smoothDrawerScroll(page, 430, 900); await sleep(450);
  await moveTo(page, 1520, 600, 650); await sleep(1100);
  actionsB.scrollDone = +recB.now().toFixed(2);
  await smoothDrawerScroll(page, -1200, 1000); await sleep(300);
  await moveTo(page, 1510, 390, 650); await sleep(700);
  await moveTo(page, 1500, 300, 550); await sleep(500);
  await smoothDrawerScroll(page, 240, 700); await sleep(400);
  await moveTo(page, 1510, 430, 600); await sleep(700);
  await waitTo(recB, 14.4);
  const outB = await recB.stop(); encodeRec(outB, `${OUT}/s7_ai_result.mp4`); const prB = probe(`${OUT}/s7_ai_result.mp4`);
  console.log('DONE s7_ai_result', JSON.stringify({ rec: +outB.dur.toFixed(2), enc: prB.format?.duration, frames: outB.frames.length, actions: actionsB }));
  used.push({ name: 's7_ai_result', recordedSec: +outB.dur.toFixed(2), encodedSec: prB.format?.duration, usedDur: 14.2, frames: outB.frames.length, actions: actionsB });
  await browser.close();
}
// telemetry
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, '3D Telemetry Hub'); await sleep(900);
  const rec = await startRec(page, `${OUT}/frames-s8-telemetry`); const actions = {};
  await waitTo(rec, 0.3); await moveTo(page, 1000, 650, 650);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) { const p = i / 16; await page.evaluate(({ x, y }) => { const c = document.getElementById('__cursor'); if (c) { c.style.transition = 'transform 40ms linear'; c.style.transform = `translate(${x - 3}px, ${y - 2}px)`; } }, { x: 1000 + 200 * p, y: 650 - 70 * p }); await page.mouse.move(1000 + 200 * p, 650 - 70 * p); await sleep(35); }
  await page.mouse.up(); await sleep(850);
  await waitTo(rec, 3.0); const cc = await centerOfText(page, 'Crown Core'); await moveTo(page, cc.x, cc.y, 600);
  await waitTo(rec, 3.72); await clickNow(page); actions.clickCrownCore = +rec.now().toFixed(2);
  await sleep(1000); await moveTo(page, 1000, 650, 600);
  await waitTo(rec, 5.35); await finish(browser, rec, 's8_telemetry', 4.8, actions);
}
// integrations
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, 'Integrations');
  const rec = await startRec(page, `${OUT}/frames-s8-integrations`);
  await waitTo(rec, 0.25); await moveTo(page, 590, 270, 650);
  await waitTo(rec, 1.25); await moveTo(page, 590, 650, 650);
  await waitTo(rec, 2.45); await moveTo(page, 600, 745, 550);
  await waitTo(rec, 3.35); await moveTo(page, 960, 880, 650);
  await waitTo(rec, 4.55); await finish(browser, rec, 's8_integrations', 4.5, {});
}
fs.writeFileSync(`${OUT}/capture-rest-summary.json`, JSON.stringify(used, null, 2));
console.log('REST CAPTURES DONE');
