const fs = require('fs');
const j = JSON.parse(fs.readFileSync('../check4.utf8.json','utf8').replace(/^\uFEFF/, ''));
console.log(JSON.stringify({ ok:j.ok, lint:{ok:j.lint?.ok, err:j.lint?.errorCount, warn:j.lint?.warningCount, findings:(j.lint?.findings||[]).map(f=>f.code+':'+(f.selector||''))}, runtime:j.runtime, layout:{ok:j.layout?.ok, err:j.layout?.errorCount, warn:j.layout?.warningCount, errs:(j.layout?.findings||[]).filter(f=>f.severity!=='info').map(f=>f.severity+' '+f.code+' '+f.selector)}, contrast:j.contrast?.ok, craftWarn:j.craft?.warningCount, craft:(j.craft?.findings||[]).map(f=>f.code+':'+f.message.slice(0,80)) }, null, 2));

