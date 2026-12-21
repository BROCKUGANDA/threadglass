const fs = require('fs'), path = require('path');
const dir = 'compositions';
for (const f of fs.readdirSync(dir).filter(x=>x.endsWith('.html'))) {
  const t = fs.readFileSync(path.join(dir,f),'utf8');
  const lines = t.split(/\r?\n/);
  const hits = [];
  lines.forEach((line,i)=>{ if (/[^\x00-\x7F]/.test(line)) hits.push(`${i+1}: ${line.trim().slice(0,200)}`); });
  console.log('\n###', f, hits.length);
  hits.slice(0,40).forEach(h=>console.log(h));
}
