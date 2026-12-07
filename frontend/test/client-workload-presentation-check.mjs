import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterWorkload,workloadTotals,workloadPeriods,workloadHours,workloadAverage,workloadRate,workloadLabelIndices,workloadRange,workloadCsv} from '../src/clientWorkloadReport.js';
const s=(n,t,d=0,dt=0)=>({bank_count:n,bank_seconds:t,dext_count:d,dext_seconds:dt,ap_seconds:0,ar_seconds:0,total_seconds:t+dt,bank_minutes_per_item:n>0?t/60/n:null,dext_minutes_per_item:d>0?dt/60/d:null});
const a={id:'a',name:'=Alpha',code:'A',pod_id:'p1',summary:s(100,600,10,120),periods:[{period:'2026-11',...s(100,600,10,120),bank_accounts:[{name:'AIB',processed:100,seconds:600,minutes_per_item:.1}]}]};
const b={id:'b',name:'Beta',code:'B',pod_id:'p2',summary:s(5,1200),periods:[{period:'2026-11',...s(5,1200),bank_accounts:[]}]};
const c={id:'c',name:'Idle',pod_id:null,summary:s(0,0),periods:[]};
assert.deepEqual(filterWorkload([a,b,c],'p1','',false),[a]);
assert.deepEqual(filterWorkload([a,b,c],'__unassigned__','',false),[c]);
assert.deepEqual(filterWorkload([a,b,c],'','a',true),[a,b]);
assert.deepEqual(filterWorkload([a,b,c],'','B',true),[b]);
assert.deepEqual(filterWorkload([a,b,c],'','',true),[a,b]);
assert.equal(workloadTotals([a.summary,b.summary]).bank_minutes_per_item,1800/60/105);
assert.equal(workloadPeriods([a,b])[0].bank_count,105);
assert.equal(workloadTotals([s(-1,60)]).bank_minutes_per_item,null);
assert.equal(workloadAverage(0,10),0);assert.equal(workloadRate(0,10),null);
assert.equal(workloadRate(600,100),600);assert.equal(workloadHours(24590),'6h 50m');
assert.deepEqual(workloadRange('this_week',new Date(2026,11,1)),['2026-11-30','2026-12-01']);
assert.deepEqual(workloadRange('last_week',new Date(2026,11,1)),['2026-11-23','2026-11-29']);
assert.deepEqual(workloadRange('last_month',new Date(2026,0,1)),['2025-12-01','2025-12-31']);
for(const n of [1,2,5,21,52])for(const w of [362,800,1200]){const x=workloadLabelIndices(n,w);assert.equal(x[0],0);assert.equal(x.at(-1),n-1);assert.equal(new Set(x).size,x.length);}
const csv=workloadCsv([a],{from:'2026-11-01',to:'2026-11-30',grouping:'monthly',podNames:{p1:'Core'}});
assert.ok(csv.includes("'=Alpha"));assert.ok(csv.includes('Bank account period'));assert.ok(csv.includes('AIB'));assert.ok(!csv.includes('Beta'));assert.ok(csv.includes('Core'));
const src=readFileSync(new URL('../src/ClientWorkloadReport.jsx',import.meta.url),'utf8');
assert.ok(src.includes("api.getClientWorkload(grouping,'',dateFrom,dateTo)"));assert.ok(src.includes('result?.key===requestKey'));assert.ok(src.includes('unavailableSelection'));assert.ok(src.includes('workloadCsv(reportClients,meta)'));assert.ok(src.includes('data-workload-chart'));assert.ok(src.includes('minutes_per_item:b?.minutes_per_item??null'));
const print=readFileSync(new URL('../src/clientWorkloadPrint.js',import.meta.url),'utf8');assert.ok(print.includes('printLabelLayout(points,1040,320)'));assert.ok(print.includes('start+=7'));assert.ok(print.includes('textContent'));assert.ok(!print.includes('innerHTML'));
console.log('Client workload presentation, scoped filtering, weighted averages, dates, CSV and export contract checks passed');

const css=readFileSync(new URL('../src/clientWorkloadReport.css',import.meta.url),'utf8');
assert.ok(src.includes('cb-workload-comparison-head'));
assert.equal((src.match(/className="cb-workload-sort-field"/g)||[]).length,2);
assert.ok(src.includes('className="cb-workload-sort-check"'));
assert.match(css,/\.cb-workload-sort\{[^}]*align-items:flex-end/);
assert.match(css,/\.cb-workload-sort-field\{[^}]*flex-direction:column/);
assert.match(css,/\.cb-workload-sort-check\{[^}]*align-items:center[^}]*min-height:38px/);
assert.match(css,/\.cb-workload-sort-field > select\{[^}]*height:38px/);
console.log('Client comparison toolbar alignment contract checks passed');

assert.match(css,/\.cb-workload-report \.cb-trends-metric-group > h3\{[^}]*margin:0 0 12px[^}]*font-size:13px/);
console.log("Metric group heading spacing contract passed");

assert.ok(src.includes("['Review',[['AP review'"));
assert.ok(!src.includes('Review workload'));
console.log('Review heading contract passed');
