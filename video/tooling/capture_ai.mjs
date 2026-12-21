import { launchApp, injectCursor, startRec, encodeRec, probe, sleep, moveTo } from './capture_lib_fast.mjs';
import fs from 'node:fs';
const OUT = '../raw-footage';
const { browser, page } = await launchApp(); await injectCursor(page);
await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Open Workspace/i.test(x.innerText || '')); if (b) b.click(); }); await sleep(1500);
const ask = await page.evaluate(() => { const el = [...document.querySelectorAll('button')].find(e => /Ask AI Analyst/i.test(e.innerText||'')); if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; });
if (ask) { await page.mouse.move(ask.x, ask.y); await page.mouse.click(ask.x, ask.y); }
await sleep(900);
const prompt = await page.evaluate(() => { const el = [...document.querySelectorAll('[role="dialog"] button')].find(e => /Why can Maya Chen reach Production Customer Records/i.test(e.innerText||'')); if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; });
console.log('prompt center', prompt);
let ok = false;
for (let attempt = 1; attempt <= 6 && !ok; attempt++) {
  await page.mouse.click(prompt.x, prompt.y);
  console.log('attempt', attempt, 'started', new Date().toISOString());
  const t0 = Date.now();
  let state = 'none';
  while (Date.now() - t0 < 75000) {
    state = await page.evaluate(() => {
      const txt = document.querySelector('[role="dialog"]')?.innerText || '';
      if (txt.includes('Executive Summary') && txt.includes('Confirmed Evidence')) return 'ok';
      if (txt.includes('AI Analysis Unavailable')) return 'error';
      return 'loading';
    });
    if (state === 'ok' || state === 'error') break;
    await sleep(500);
  }
  console.log('attempt', attempt, 'state', state, 'after', Math.round((Date.now()-t0)/1000)+'s');
  if (state === 'ok') { ok = true; break; }
  await sleep(1200);
}
if (!ok) { console.log('AI RESULT FAILED AFTER RETRIES'); await browser.close(); process.exit(1); }
await sleep(700);
async function smoothDrawerScroll(page, dy, durationMs) { await page.evaluate(({ dy, durationMs }) => new Promise((resolve) => { const dlg = document.querySelector('[role="dialog"]'); const el = dlg?.querySelector('.overflow-y-auto'); if (!el) return resolve(); const start = el.scrollTop, t0 = performance.now(); const tick = (now) => { const p = Math.min(1, (now - t0) / durationMs); const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; el.scrollTop = start + dy * e; if (p < 1) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); }), { dy, durationMs }); }
const rec = await startRec(page, `${OUT}/frames-s7-ai-result`);
const waitTo = async (t) => { const d = t - rec.now(); if (d > 0) await sleep(d * 1000); };
await waitTo(0.35); await moveTo(page, 1520, 360, 650); await sleep(800);
await smoothDrawerScroll(page, 300, 850); await sleep(350);
await moveTo(page, 1510, 420, 550); await sleep(700);
await smoothDrawerScroll(page, 360, 850); await sleep(350);
await moveTo(page, 1510, 470, 550); await sleep(700);
await smoothDrawerScroll(page, 430, 900); await sleep(450);
await moveTo(page, 1520, 600, 650); await sleep(1100);
await smoothDrawerScroll(page, -1200, 1000); await sleep(300);
await moveTo(page, 1510, 390, 650); await sleep(700);
await moveTo(page, 1500, 300, 550); await sleep(500);
await smoothDrawerScroll(page, 240, 700); await sleep(400);
await moveTo(page, 1510, 430, 600); await sleep(700);
await waitTo(14.4);
const out = await rec.stop(); encodeRec(out, `${OUT}/s7_ai_result.mp4`); const pr = probe(`${OUT}/s7_ai_result.mp4`);
console.log('DONE s7_ai_result', JSON.stringify({ rec: +out.dur.toFixed(2), enc: pr.format?.duration, frames: out.frames.length }));
await browser.close();
