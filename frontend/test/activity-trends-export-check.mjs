import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../src/activityTrendExport.js',import.meta.url),'utf8');
const {activityTrendCsv}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const csv=activityTrendCsv([{member_id:'a',date:'2026-12-02',capacity_seconds:28800,recorded_seconds:24351.41,inactivity_seconds:null,locked_seconds:0,observed:true,partial_leave:false,utilisation:87.5},{member_id:'a',date:'2026-12-05',capacity_seconds:0,recorded_seconds:3600}], [{id:'a',name:'=Formula'}]);
assert.match(csv,/Working capacity \(hours\)/); assert.match(csv, /"'=Formula","2026-12-02",87.5,8.00,,6.76/); assert.match(csv,/0.00,Yes,No,"Scheduled working day"/); assert.match(csv,/Non-working day/);
const jsx=fs.readFileSync(new URL('../src/ActivityTimeTrends.jsx',import.meta.url),'utf8');
assert.match(jsx,/\[barsOpen,setBarsOpen\]=useState\(false\)/);assert.match(jsx,/Target achieved \(%\)/);assert.match(jsx,/onClick=\{printReport\}>Export PDF/);assert.match(source,/cloneNode\(true\)/);assert.match(source,/A4 landscape/);
console.log('Export and default visibility checks passed');
