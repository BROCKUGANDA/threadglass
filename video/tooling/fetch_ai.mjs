import fs from 'node:fs';
const url = 'http://localhost:3344/api/v1/ai/analyst';
const body = JSON.stringify({ tenantId: 'northstar-demo', query: 'Why can Maya Chen reach Production Customer Records, and which edge breaks the chain safely?', mitigatedEdgeIds: [] });
for (let i = 1; i <= 8; i++) {
  const t0 = Date.now();
  try {
    const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3344' }, body, signal: AbortSignal.timeout(100000) });
    const text = await resp.text();
    console.log('attempt', i, 'status', resp.status, 'sec', ((Date.now()-t0)/1000).toFixed(1), text.slice(0,120));
    if (resp.ok) { fs.writeFileSync('../raw-footage/ai-response.json', text); console.log('AI RESPONSE SAVED'); process.exit(0); }
  } catch (e) { console.log('attempt', i, 'ERR', e.name, e.message, 'sec', ((Date.now()-t0)/1000).toFixed(1)); }
  await new Promise(r => setTimeout(r, 1500));
}
console.log('AI DIRECT FAILED'); process.exit(1);
