import assert from 'node:assert/strict';
import {placeTourPanel} from '../src/plannerTourPosition.js';
import {readFileSync} from 'node:fs';
const rect=(left,top,width,height)=>({left,top,width,height});
const size=[420,210,1792,829];
let p=placeTourPanel(rect(560,143,435,43),...size);
assert.equal(p.side,'below');assert.equal(p.top,200);assert.equal(p.left,567.5);
p=placeTourPanel(rect(560,730,435,43),...size);assert.equal(p.side,'above');assert.equal(p.top,506);
p=placeTourPanel(rect(10,110,200,300),420,210,1000,500);assert.equal(p.side,'right');
p=placeTourPanel(rect(790,110,200,300),420,210,1000,500);assert.equal(p.side,'left');
for(const [w,h] of [[1792,829],[1366,768],[1024,600],[360,640],[320,280]]){
 const pw=Math.min(420,w-24),ph=Math.min(240,h-24);
 for(const target of [rect(4,4,100,32),rect(w-110,h-50,100,35),rect(w/2-25,h/2-10,50,20),rect(4,4,w-8,h-8),null]){
  const v=placeTourPanel(target,pw,ph,w,h);
  assert(v.left>=12&&v.top>=12&&v.left+pw<=w-12&&v.top+ph<=h-12);
  if(v.side&&target){const separate=v.left>=target.left+target.width||v.left+pw<=target.left||v.top>=target.top+target.height||v.top+ph<=target.top;assert(separate);}
 }
}
const src=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
assert.match(src('Workweek.jsx'),/onViewChange=\{tourView\}/);
assert.match(src('Workweek.jsx'),/karbonEnabled&&member.id===currentUser.id/);
assert.match(src('Workweek.jsx'),/onTourInfo=\{tourActive\?setTourKarbonInfo:undefined\}/);
assert.equal((src('Workweek.jsx').match(/Take a tour/g)||[]).length,1);
assert.doesNotMatch(src('KarbonWorkPreview.jsx'),/<PlannerTour|Take a tour/);
assert.match(src('PlannerTour.jsx'),/setIndex\(0\);onViewChange\(true\)/);
assert.match(src('PlannerTour.jsx'),/setIndex\(plannerSteps.length-1\);onViewChange\(false\)/);
assert.match(src('KarbonWorkPreview.jsx'),/allowStatus:result\?\.allow_status_changes===true,allowClose:result\?\.allow_submit_close===true/);
assert.match(src('PlannerTour.jsx'),/\.\.\.\(allowStatus\?/);
assert.match(src('PlannerTour.jsx'),/\.\.\.\(allowClose\?/);
console.log('Placement cases and continuous-tour wiring checks passed.');
