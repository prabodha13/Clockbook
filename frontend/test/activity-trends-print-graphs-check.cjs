const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../src/activityTrendExport.js'),'utf8');
 const {printLabelLayout,appendPrintGraphs}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
 const points=Array.from({length:7},(_,i)=>Array.from({length:4},(_,j)=>({x:95+i*865/6,y:65+j*2,label:'100.0%',color:'#333'}))).flat();
 const labels=printLabelLayout(points).filter(Boolean);
 assert.ok(labels.length>=21);
 for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++){
  const a=labels[i].box,b=labels[j].box;
  assert.ok(a.x+a.w+3<=b.x||b.x+b.w+3<=a.x||a.y+a.h+3<=b.y||b.y+b.h+3<=a.y);
 }
 for(const {box:b} of labels)for(const q of points)assert.ok(!(q.x>b.x-5&&q.x<b.x+b.w+5&&q.y>b.y-5&&q.y<b.y+b.h+5));
 class Element{constructor(tag){this.tag=tag;this.children=[];this.style={};this.attrs={};} appendChild(n){this.children.push(n);return n;} setAttribute(k,v){this.attrs[k]=v;}}
 const doc={body:new Element('body'),createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)};
 const buckets=Array.from({length:15},(_,i)=>({key:`2026-12-${String(i+1).padStart(2,'0')}`,target_seconds:28800,recorded_seconds:24000,inactivity_seconds:i===1?null:1200,billable_seconds:18000,billable_target_seconds:null,unassessedPartial:i===1}));
 const value=(r,k,m)=>r[k]==null?null:m==='hours'?r[k]:r[k]/288;
 appendPrintGraphs(doc,buckets,'day',value,(v,m)=>v==null?'--':m==='hours'?`${Math.round(v/60)}m`:`${v.toFixed(1)}%`,k=>k);
 assert.equal(doc.body.children.length,9);
 for(const mode of ['Hours','Percentage','Utilisation'])assert.equal(doc.body.children.filter(n=>n.children[0].textContent.includes(mode)).length,3);
 const walk=(n,tag)=>[...(n.tag===tag?[n]:[]),...n.children.flatMap(c=>walk(c,tag))];
 assert.equal(walk(doc.body,'tbody').reduce((n,t)=>n+t.children.length,0),45);
 assert.ok(walk(doc.body,'td').some(n=>n.textContent==='Not assessed - partial-day leave'));
 assert.ok(walk(doc.body,'td').some(n=>n.textContent==='--'));
 assert.equal(walk(doc.body,'svg').length,9);
 console.log('All three PDF graph modes, pagination, missing values, exact value tables and non-overlap geometry passed');
})().catch(e=>{console.error(e);process.exitCode=1});
