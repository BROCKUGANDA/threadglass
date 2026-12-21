const fs=require('fs'); const j=JSON.parse(fs.readFileSync('../check5.json','utf8').replace(/^\uFEFF/,''));
for (const f of j.craft.findings) console.log('-', f.code, '|', f.message.slice(0, 240), '|', (f.elements||[]).slice(0,6).map(e=>`${e.selector.split('>').pop().trim()}(${e.fontPx}px)`).join(', '));

