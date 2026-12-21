const fs = require('fs');
const j = JSON.parse(fs.readFileSync('../check1.utf8.json','utf8').replace(/^\uFEFF/, ''));
console.log('ok', j.ok, 'lint', j.lint?.ok, j.lint?.errorCount, 'warnings', j.lint?.warningCount);
for (const f of (j.lint?.findings||[])) console.log('LINT', f.severity, f.code, f.selector||'', (f.message||'').slice(0,240), 'FIX:', (f.fixHint||'').slice(0,160));
for (const k of Object.keys(j)) { if (!['lint','ok','strict','browserSkipped'].includes(k)) { const v = j[k]; console.log('\nKEY', k, Array.isArray(v)? 'array '+v.length : typeof v); if (Array.isArray(v)) v.slice(0,15).forEach(x=>console.log('  ', JSON.stringify(x).slice(0,500))); else if (v && typeof v==='object') console.log(JSON.stringify(v).slice(0,1600)); } }
