import assert from 'node:assert/strict';
import {placeTourPanel} from '../src/plannerTourPosition.js';
import {plannerTourSteps,radarTourSteps,karbonTourSteps,studioTourSteps,tourPhases,adjacentTourPhase,tourPhaseLabel} from '../src/plannerTourSteps.js';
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
assert.match(src('PlannerTour.jsx'),/setIndex\(0\);onViewChange\(nextPhase\)/);
assert.match(src('PlannerTour.jsx'),/setIndex\(null\);onViewChange\(previousPhase\)/);
assert.match(src('KarbonWorkPreview.jsx'),/allowStatus:result\?\.allow_status_changes===true,allowClose:result\?\.allow_submit_close===true/);
assert.match(src('plannerTourSteps.js'),/\.\.\.\(allowStatus\?/);
assert.match(src('plannerTourSteps.js'),/\.\.\.\(allowClose\?/);
console.log('Placement cases and continuous-tour wiring checks passed.');

// A single continuous tour with exactly the permitted sections in either direction.
for(const karbonEnabled of [false,true])for(const studioEnabled of [false,true]){
  const options={karbonEnabled,studioEnabled};
  const expected=['planner','radar',...(karbonEnabled?['karbon']:[]),...(studioEnabled?['studio']:[])];
  assert.deepEqual(tourPhases(options),expected);
  for(let i=0;i<expected.length;i++){
    assert.equal(adjacentTourPhase(expected,expected[i],1),expected[i+1]??null);
    assert.equal(adjacentTourPhase(expected,expected[i],-1),expected[i-1]??null);
  }
  const steps=plannerTourSteps(options);
  assert.equal(steps.length,4);
  assert.ok(!steps.some(s=>s.target==='[data-tour-new-task]'||s.target==='[data-tour-studio-tab]'||s.target==='[data-tour-karbon-tab]'));
}
assert.equal(tourPhaseLabel('studio'),'Plan Studio');
assert.equal(tourPhaseLabel('radar'),'Work Radar');
assert.equal(adjacentTourPhase(['planner'],'studio',1),null);
assert.equal(karbonTourSteps().some(s=>s.title==='Update Karbon status'),false);
assert.equal(karbonTourSteps({allowStatus:true,allowClose:true}).length,karbonTourSteps().length+2);
assert.equal(studioTourSteps().length,3);
const review=src('McpProposalReview.jsx'),week=src('Workweek.jsx'),tour=src('PlannerTour.jsx');
assert.match(review,/data-tour-studio-tab onClick=\{onClick\}>Plan Studio/);
assert.match(review,/data-tour-studio-heading=\{active\?'':undefined\}/);
assert.doesNotMatch(review,/>Review proposals</);
for(const step of studioTourSteps()){
  if(step.target.startsWith('[data-'))assert(review.includes(step.target.slice(1,-1)));
  else for(const cls of step.target.split(' '))assert(review.includes(cls.slice(1)));
}
assert.match(week,/studioEnabled=\{mcpProposalsAvailable&&member.id===currentUser.id\}/);
assert.match(week,/\{tour\}\{commonHead\}<div className="ww-dedicated-content kw-dedicated-page mcp-dedicated-page"><McpProposalReview/);
assert.match(week,/setProposalView\(next==='studio'&&mcpProposalsAvailable&&member.id===currentUser.id\)/);
assert.match(week,/if\(karbonView\|\|proposalView\|\|plannedView\)tourView\('planner'\)/);
assert.match(week,/setPlannedView\(next==='radar'\)/);
assert.match(tour,/plannedView\?'radar':'planner'/);
assert.match(tour,/phase==='radar'\?radarTourSteps\(\)/);
assert.equal(radarTourSteps().length,2);
for(const step of radarTourSteps()) assert(week.includes(step.target.slice(1,-1)));
assert.ok(plannerTourSteps({calendarView:false}).some(step=>step.target==='.ww-calendar'));
assert.ok(plannerTourSteps({calendarView:true}).some(step=>step.target==='.ww-time-calendar'));
assert.equal(karbonTourSteps().length,3);
assert.doesNotMatch(week,/data-tour-new-task/);
assert.match(week,/Add task to Available work/);
assert.match(tour,/index===null\?runSteps.length-1/);
assert.doesNotMatch(tour,/api\.|stageMcpPlan|approveMcpProposal/);
console.log('PASS: Plan Studio branding and guided tour, conditional access, forward/back navigation and no work mutations');
