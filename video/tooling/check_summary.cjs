const fs = require('fs');
const j = JSON.parse(fs.readFileSync('../check2.json','utf8').replace(/^\uFEFF/, ''));
console.log('CHECK2 ok', j.ok, 'lint', j.lint?.ok, j.lint?.errorCount, 'warn', j.lint?.warningCount, 'runtime', JSON.stringify(j.runtime), 'layout', j.layout?.ok, j.layout?.errorCount, j.layout?.warningCount, 'contrast', j.contrast?.ok, 'craftWarn', j.craft?.warningCount);
for (const f of (j.lint?.findings||[])) console.log('LINT', f.severity, f.code, f.selector||'', (f.message||'').slice(0,180));
for (const f of (j.layout?.findings||[]).filter(x=>x.severity==='error')) console.log('LAYOUT-ERR', f.code, f.time, f.selector, (f.message||'').slice(0,120), (f.text||'').slice(0,40), (f.sourceFile||'').split('/').pop());
