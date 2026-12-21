const fs = require('fs');
const j = JSON.parse(fs.readFileSync('../check1.utf8.json','utf8').replace(/^\uFEFF/, ''));
for (const sev of ['error','warning','info']) { const arr = (j.layout.findings||[]).filter(f=>f.severity===sev); console.log('\nLAYOUT', sev, arr.length); for (const f of arr) console.log(f.code, '|', f.time, '|', f.selector, '|', (f.message||'').slice(0,140), '|', (f.text||'').slice(0,50), '| src', (f.sourceFile||'').split('/').pop(), '| fix:', (f.fixHint||'').slice(0,140)); }
