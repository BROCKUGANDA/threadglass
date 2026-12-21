import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const CHROME = process.env.CHROME_PATH || 'C:/Users/HP/.cache/puppeteer/chrome/win64-158.0.8127.91/chrome-win64/chrome.exe';
export const FFMPEG = ffmpegPath;
export const FFPROBE = ffprobeStatic.path;

export async function launchApp({ url = 'http://localhost:3344', width = 1920, height = 1080 } = {}) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--force-device-scale-factor=1', '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
    defaultViewport: { width, height, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2600);
  return { browser, page };
}

export async function injectCursor(page) {
  await page.evaluate(() => {
    if (document.getElementById('__cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #__cursor { position: fixed; left: 0; top: 0; width: 30px; height: 30px; z-index: 2147483647; pointer-events: none; filter: drop-shadow(0 3px 4px rgba(0,0,0,.55)); will-change: transform; }
      #__cursor svg { width: 30px; height: 30px; display: block; }
      #__cursor.down svg { transform: scale(.88); transform-origin: 6px 5px; }
      #__ripple { position: fixed; left: 0; top: 0; width: 52px; height: 52px; margin-left: -26px; margin-top: -26px; border-radius: 50%; border: 3px solid #E99A65; box-shadow: 0 0 0 1px rgba(11,16,18,.7) inset; z-index: 2147483646; pointer-events: none; opacity: 0; }
      #__ripple.click { animation: __rip .5s ease-out; }
      @keyframes __rip { 0% { transform: scale(.28); opacity: 1; } 100% { transform: scale(2.0); opacity: 0; } }
    `;
    document.head.appendChild(style);
    const c = document.createElement('div');
    c.id = '__cursor';
    c.innerHTML = `<svg viewBox="0 0 30 30" xmlns="http://www.w3.org/2000/svg"><path d="M3.2 2.2 L3.2 24.2 L8.9 18.7 L13.1 27.0 L16.7 25.3 L12.5 17.1 L20.9 17.1 Z" fill="#FAF6EC" stroke="#0B1012" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
    const r = document.createElement('div'); r.id = '__ripple';
    document.documentElement.appendChild(c);
    document.documentElement.appendChild(r);
    const init = { x: window.innerWidth * 0.62, y: window.innerHeight * 0.52 };
    c.dataset.pos = JSON.stringify(init);
    const set = (x, y) => { c.dataset.pos = JSON.stringify({ x, y }); c.style.transform = `translate(${x - 3}px, ${y - 2}px)`; };
    set(init.x, init.y);
    window.__moveCursor = (x, y, dur) => { c.style.transition = 'transform ' + dur + 'ms cubic-bezier(.42,0,.2,1)'; c.style.transform = 'translate(' + (x - 3) + 'px,' + (y - 2) + 'px)'; c.dataset.pos = JSON.stringify({ x, y }); };
    window.addEventListener('mousedown', (e) => { c.classList.add('down'); r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; r.classList.remove('click'); void r.offsetWidth; r.classList.add('click'); }, true);
    window.addEventListener('mouseup', () => c.classList.remove('down'), true);
  });
}

export async function moveTo(page, x, y, duration = 550) {
  await page.evaluate(({ x, y, duration }) => { if (window.__moveCursor) window.__moveCursor(x, y, duration); }, { x, y, duration });
  await sleep(duration + 60);
  await page.mouse.move(x, y);
}

export async function clickAt(page, x, y, { move = 550, after = 500 } = {}) {
  await moveTo(page, x, y, move);
  await sleep(120);
  await page.mouse.down(); await sleep(80); await page.mouse.up();
  await sleep(after);
}

export async function clickText(page, text, opts = {}) {
  const pt = await page.evaluate((t) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], label, summary'));
    const el = els.find((e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim().includes(t));
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, text);
  if (!pt) throw new Error('clickText not found: ' + text);
  await clickAt(page, pt.x, pt.y, opts);
  return pt;
}

export async function navTo(page, label, { move = 480, after = 950 } = {}) {
  const pt = await page.evaluate((t) => {
    const btns = Array.from(document.querySelectorAll('aside nav button'));
    const el = btns.find((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === t) || btns.find((b) => (b.innerText || '').includes(t));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, label);
  if (!pt) throw new Error('navTo not found: ' + label);
  await clickAt(page, pt.x, pt.y, { move, after });
}

export async function startRec(page, outDir) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const client = await page.createCDPSession();
  const frames = [];
  let seq = 0;
  let startedAt = 0;
  const pending = [];
  client.on('Page.screencastFrame', (ev) => {
    const idx = ++seq;
    const now = Date.now();
    const t = startedAt ? (now - startedAt) / 1000 : 0;
    const file = path.join(outDir, `f-${String(idx).padStart(6, '0')}.jpg`);
    pending.push(fs.promises.writeFile(file, Buffer.from(ev.data, 'base64')).then(() => { frames.push({ idx, file, t }); }));
    client.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 84, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 2 });
  startedAt = Date.now();
  return {
    now: () => (Date.now() - startedAt) / 1000,
    async stop() {
      const dur = (Date.now() - startedAt) / 1000;
      await client.send('Page.stopScreencast').catch(() => {});
      await sleep(350);
      await Promise.allSettled(pending);
      await client.detach().catch(() => {});
      frames.sort((a, b) => a.idx - b.idx);
      return { dir: outDir, dur, frames };
    },
  };
}

export function encodeRec(rec, outFile, fps = 30) {
  const { frames, dir } = rec;
  if (!frames.length) throw new Error('no frames captured');
  const listFile = path.join(dir, 'frames.txt');
  const lines = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const nextT = i + 1 < frames.length ? frames[i + 1].t : f.t + 0.12;
    const d = Math.max(0.008, nextT - f.t);
    lines.push(`file '${path.resolve(f.file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`);
    lines.push(`duration ${d.toFixed(5)}`);
  }
  const last = frames[frames.length - 1];
  lines.push(`file '${path.resolve(last.file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listFile, lines.join('\n'));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-vf', `fps=${fps},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-movflags', '+faststart', '-an', outFile];
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ffmpeg encode failed: ' + r.stderr.slice(-1000));
  return outFile;
}

export function probe(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,size:stream=width,height,r_frame_rate,codec_name', '-of', 'json', file], { encoding: 'utf8' });
  if (r.status !== 0) return { error: r.stderr };
  return JSON.parse(r.stdout);
}

