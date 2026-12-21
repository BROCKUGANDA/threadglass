import { launchApp, injectCursor, startRec, encodeRec, probe, sleep, moveTo } from './capture_lib_fast.mjs';
import fs from 'node:fs';
const OUT = '../raw-footage';
async function fresh() { const { browser, page } = await launchApp(); await injectCursor(page); return { browser, page }; }
async function prepEnter(page) { await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Open Workspace/i.test(x.innerText || '')); if (b) b.click(); }); await sleep(1500); }
async function prepNav(page, label) { await page.evaluate((t) => { const b = [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').replace(/\s+/g, ' ').trim() === t) || [...document.querySelectorAll('aside nav button')].find((x) => (x.innerText || '').includes(t)); if (b) b.click(); }, label); await sleep(950); }
async function centerOfText(page, text) { return await page.evaluate((t) => { const el = [...document.querySelectorAll('button, a, [role="button"]')].find((e) => (e.innerText || '').includes(t)); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, text); }
const waitTo = async (rec, t) => { const d = t - rec.now(); if (d > 0) await sleep(d * 1000); };
const click = async (page) => { await page.mouse.down(); await sleep(65); await page.mouse.up(); };
async function finish(browser, rec, name, usedDur, actions) { const out = await rec.stop(); const mp4 = `${OUT}/${name}.mp4`; encodeRec(out, mp4); const pr = probe(mp4); console.log('DONE', name, JSON.stringify({ rec: +out.dur.toFixed(2), enc: pr.format?.duration, frames: out.frames.length, actions })); await browser.close(); }
// telemetry
{
  const { browser, page } = await fresh(); await prepEnter(page); await prepNav(page, '3D Telemetry Hub'); await sleep(900);
  const rec = await startRec(page, `${OUT}/frames-s8-telemetry`); const actions = {};
  await waitTo(rec, 0.3); await moveTo(page, 1000, 650, 650);
  await page.mouse.down();
  for (let i = 1; i <= 16; i++) { const p = i / 16; await page.evaluate(({ x, y }) => { const c = document.getElementById('__cursor'); if (c) { c.style.transition = 'transform 40ms linear'; c.style.transform = `translate(${x - 3}px, ${y - 2}px)`; } }, { x: 1000 + 200 * p, y: 650 - 70 * p }); await page.mouse.move(1000 + 200 * p, 650 - 70 * p); await sleep(35); }
  await page.mouse.up(); await sleep(850);
  await waitTo(rec, 2.9); const cc = await centerOfText(page, 'Crown Core'); await moveTo(page, cc.x, cc.y, 600);
  await waitTo(rec, 3.65); await click(page); actions.clickCrownCore = +rec.now().toFixed(2);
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
