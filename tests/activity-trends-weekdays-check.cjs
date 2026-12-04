const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../src/ActivityTimeTrends.jsx'),'utf8');
const {partitionTrendRows,summarise,period} = vm.runInNewContext(source.slice(source.indexOf('const fields ='),source.indexOf('export function UtilisationField'))+'\n({partitionTrendRows,summarise,period})');
const row=(date,capacity,recorded,extra={})=>({date,capacity_seconds:capacity,target_seconds:capacity*0.9,recorded_seconds:recorded,observed:true,...extra});
const input=[row('2026-11-27',28800,21600),row('2026-11-28',0,14400),row('2026-11-29',0,0),row('2026-11-30',28800,25200),row('2026-12-01',0,7200),row('2026-12-02',14400,10000,{partial_leave:true}),row('2026-12-03',0,0),row('2026-12-05',28800,1000)];
const {scheduled,outside}=partitionTrendRows(input);
assert.equal(JSON.stringify(scheduled.map(r=>r.date)),JSON.stringify(['2026-11-27','2026-11-30','2026-12-02']));
assert.equal(outside.length,5);
assert.equal(summarise(scheduled).recorded_seconds,56800);
assert.equal(summarise(outside).recorded_seconds,22600);
assert.equal(summarise(scheduled).recorded_seconds+summarise(outside).recorded_seconds,summarise(input).recorded_seconds);
for(const group of ['day','week','month']){
 const buckets=new Map();for(const r of scheduled){const k=period(r.date,group);buckets.set(k,(buckets.get(k)||0)+r.recorded_seconds);}
 assert.equal([...buckets.values()].reduce((a,b)=>a+b,0),56800);
 assert.equal(buckets.has('2026-11-28'),false);
 assert.equal(buckets.has('2026-12-01'),false);
}
assert.equal(partitionTrendRows([input[1]]).scheduled.length,0);
assert.match(source,/for\(const r of rows\)\{const key=period/);
assert.match(source,/const total=summarise\(rows\)/);
assert.match(source,/\{table\(buckets,'Period'\)\}<TrendGraph buckets=\{buckets\} grouping=\{group\}\/>/);
assert.match(source,/activityTrendCsv\(allRows,people\)/);
assert.match(fs.readFileSync(path.join(__dirname,"../src/activityTrendExport.js"),"utf8"),/Day scope/);
assert.match(source,/Non-working-day activity/);
console.log('Activity trends weekday checks passed');
