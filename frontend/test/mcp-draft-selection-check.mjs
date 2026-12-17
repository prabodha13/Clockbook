import assert from 'node:assert/strict';
import {flattenDrafts,expandSelection,affectedProposals,selectionItems,karbonCloseRequest} from '../src/mcpProposalDrafts.js';
const a={proposal_id:'mcp_a',groups:[0,0,2],items:[{name:'a',planned_date:'2026-12-21'},{name:'b',planned_date:'2026-12-21'},{name:'c',planned_date:null}]};
const b={proposal_id:'mcp_b',groups:[0],items:[{name:'d',planned_date:'2026-12-22'}]};
const rows=flattenDrafts([a,b]);
assert.deepEqual(expandSelection(rows,['mcp_a:0']),['mcp_a:0','mcp_a:1']);
assert.deepEqual(expandSelection(rows,['mcp_b:0']),['mcp_b:0']);
const groups=affectedProposals(rows,['mcp_a:1','mcp_b:0']);
assert.equal(groups.length,2);
assert.deepEqual(selectionItems(groups[0].selected),[{index:0,planned_date:'2026-12-21'},{index:1,planned_date:'2026-12-21'}]);
assert.equal(groups[0].all.length,3);
assert.deepEqual(selectionItems(affectedProposals(rows,['mcp_a:2'])[0].selected),[{index:2,planned_date:null}]);
console.log('PASS: selected linked groups expand atomically and separate proposals retain their indices');

const fresh={available:true,allow_status_changes:true,items:[{work_key:'work3',status:'Ready To Start',secondary_status:'Waiting for client'}]};
assert.deepEqual(karbonCloseRequest(fresh,'work3'),{work_key:'work3',status:'Completed',expected_status:'Ready To Start',expected_secondary:'Waiting for client',secondary_status:null,confirm_clear_secondary:true});
assert.equal(karbonCloseRequest({...fresh,allow_status_changes:false},'work3'),null);
assert.equal(karbonCloseRequest(fresh,'unknown'),null);
console.log('PASS: Karbon closure requires refreshed assigned work and status-change permission');

const {availableWorkGroups,packAvailableMoves,returnedAvailableKeys}=await import('../src/mcpProposalDrafts.js');
const task=(id,date=null,extra={})=>({id,owner_id:'me',client_id:'c',client_name:'Client',name:id,status:'todo',execution_date:date,segments:[],...extra});
const parent={id:'w',clientId:'c',name:'Imported work',karbonWorkKey:'karbon',dueDate:'2026-12-30',links:[{id:'a',status:'todo'},{id:'b',status:'todo'}]};
const queued=[task('a'),task('b','2026-12-22'),task('c'),task('other',null,{owner_id:'other'}),task('running',null,{status:'running'}),task('help',null,{task_type:'Helping/Training'})];
const index=new Map([['a',parent],['b',parent]]);
const available=availableWorkGroups(queued,index,'me',[]);
assert.equal(available.length,3);
const linked=available.find(g=>g.key==='work:w');
assert.deepEqual(linked.available.map(t=>t.id),['a']);
assert.deepEqual(linked.scheduled.map(t=>t.id),['b']);
assert.equal(linked.reason,'');
assert.equal(available.find(g=>g.key==='task:help').reason,'Not eligible for proposal planning. Use My work.');
assert.deepEqual(packAvailableMoves(available,['work:w','task:c'],'2026-12-23').flat().sort((x,y)=>x.task_id.localeCompare(y.task_id)),[
  {task_id:'a',expected_planned_date:null,new_planned_date:'2026-12-23'},
  {task_id:'b',expected_planned_date:'2026-12-22',new_planned_date:'2026-12-23'},
  {task_id:'c',expected_planned_date:null,new_planned_date:'2026-12-23'}
]);
assert.deepEqual(packAvailableMoves(available,['task:help'],'2026-12-23'),[]);
assert(availableWorkGroups(queued,index,'me',[],false).every(g=>g.reason));
assert(!availableWorkGroups(queued,index,'me',[{operation:'move',task_id:'a'}]).some(g=>g.key==='work:w'));
assert(availableWorkGroups(queued,index,'me',[{operation:'move',task_id:'b'}]).find(g=>g.key==='work:w').reason);
assert(availableWorkGroups(queued,new Map([['a',null]]),'me',[]).find(g=>g.key==='task:a').reason);
const many=availableWorkGroups(Array.from({length:19},(_,i)=>task('task'+i)),new Map(),'me',[]);
assert.deepEqual(packAvailableMoves(many,many.map(g=>g.key),'2026-12-23').map(b=>b.length),[10,9]);
const original={proposal_id:'p',groups:[0,0,2],items:[{operation:'move',task_id:'a',previous_planned_date:null},{operation:'move',task_id:'b',previous_planned_date:null},{operation:'move',task_id:'c',previous_planned_date:'2026-12-20'}]};
assert.deepEqual([...returnedAvailableKeys(flattenDrafts([original]),['p:0','p:2'],'available')],['p:0','p:1']);
assert.equal(returnedAvailableKeys(flattenDrafts([original]),['p:0'],'2026-12-23').size,0);
console.log('PASS: existing available work, linked grouping, batching, no duplicate pending moves and returning a draft without deleting');

const {groupReviewClients,reviewClientSelection}=await import('../src/mcpProposalDrafts.js');
const groupedRows=flattenDrafts([
  {proposal_id:'grouped',groups:[0,0,2,3],items:[
    {client_id:'c',client_name:'Internal Admin',name:'First',planned_date:'2026-12-22'},
    {client_id:'c',client_name:'Internal Admin',name:'Linked',planned_date:'2026-12-23'},
    {client_id:'c',client_name:'Internal Admin',name:'Independent',planned_date:'2026-12-22'},
    {client_id:'distinct',client_name:'Internal Admin',name:'Other client',planned_date:'2026-12-22'}
  ]}
]);
const confirmed=task('approved','2026-12-22',{client_name:'Internal Admin'});
const dayRows=groupedRows.filter(r=>r.planned_date==='2026-12-22');
const clientGroups=groupReviewClients(dayRows,available,[confirmed]);
assert.equal(clientGroups.length,2); // same display name cannot merge distinct IDs
const client=clientGroups.find(g=>g.drafts.some(r=>r.client_id==='c'));
assert.deepEqual(client.drafts.map(r=>r.name),['First','Independent']);
assert.equal(client.existing[0].id,'approved');
assert.equal(client.available.length,3);
const selection=reviewClientSelection(client,groupedRows,['grouped:0','grouped:1'],[]);
assert.deepEqual(selection.draftKeys,['grouped:0','grouped:1','grouped:2']); // includes linked sibling on another date
assert.deepEqual(selection.availableKeys,['task:c','work:w']); // excludes the blocked training task
assert.equal(selection.partial,true);
assert.equal(selection.allChecked,false);
assert.equal(reviewClientSelection(client,groupedRows,selection.draftKeys,selection.availableKeys).allChecked,true);
assert.equal(reviewClientSelection({drafts:[],available:[],existing:[confirmed]},groupedRows,[],[]).eligible,false);
assert.equal(groupReviewClients([],[...available],[confirmed]).length,1); // once approved, actual row retains same client group
assert.equal(groupReviewClients([{key:'x',client_name:'Unknown'},{key:'y',client_name:'Unknown'}]).length,2);
console.log('PASS: stable client grouping across draft, available and existing tasks; linked selection and read-only exclusions preserved');

const {existingWorkGroups,indexExistingMoveGroups}=await import('../src/mcpProposalDrafts.js');
const datedTasks=[...queued,task('approved','2026-12-22'),task('runningDated','2026-12-22',{status:'running'}),task('otherDated','2026-12-22',{owner_id:'other'})];
const allExisting=existingWorkGroups(datedTasks,index,'me',[]);
assert(allExisting.some(g=>g.key==='task:approved'));
assert(!allExisting.some(g=>g.key==='task:runningDated'||g.key==='task:otherDated'));
const byTask=indexExistingMoveGroups(allExisting);
assert.equal(byTask.get('a'),byTask.get('b'));
assert.deepEqual(packAvailableMoves(allExisting,['task:approved'],'2026-12-24'),[[{task_id:'approved',expected_planned_date:'2026-12-22',new_planned_date:'2026-12-24'}]]);
assert.deepEqual(packAvailableMoves(allExisting,['task:approved'],'available'),[[{task_id:'approved',expected_planned_date:'2026-12-22',new_planned_date:null}]]);
assert.deepEqual(packAvailableMoves(allExisting,['task:approved'],'2026-12-22'),[]);
assert.deepEqual(packAvailableMoves(allExisting,['work:w'],'2026-12-22').flat().sort((a,b)=>a.task_id.localeCompare(b.task_id)),[
  {task_id:'a',expected_planned_date:null,new_planned_date:'2026-12-22'},
  {task_id:'b',expected_planned_date:'2026-12-22',new_planned_date:'2026-12-22'}
]);
assert.equal(packAvailableMoves(allExisting,['work:w'],'available').flat().length,2);
assert(!existingWorkGroups(datedTasks,index,'me',[{operation:'move',task_id:'approved'}]).some(g=>g.key==='task:approved'));
assert.equal(indexExistingMoveGroups(existingWorkGroups(datedTasks,index,'me',[{operation:'move',task_id:'b'}])).get('a').reason,'Linked work already has a pending draft.');
assert.deepEqual(reviewClientSelection(client,groupedRows,[],[],byTask).availableKeys.sort(),['task:approved','task:c','work:w']);
assert.deepEqual(reviewClientSelection({drafts:[],available:[linked],existing:[task('b','2026-12-22'),task('runningDated','2026-12-22')]},[],[],[],byTask).availableKeys,['work:w']);
assert.equal(indexExistingMoveGroups([linked,{...linked,key:'duplicate'}]).get('a'),null);
console.log('PASS: approved dates can be revised or cleared; full linked groups, no-op exclusion, exact dates, selection and pending safety');

const {groupReviewWorkRows}=await import('../src/mcpProposalDrafts.js');
const draftSections=groupReviewWorkRows(groupedRows,r=>r.group);
assert.equal(draftSections.length,3);
assert.deepEqual(draftSections[0].items.map(r=>r.key),['grouped:0','grouped:1']);
assert.deepEqual(groupReviewWorkRows(dayRows,r=>r.group).map(g=>g.items.length),[1,1,1]);
assert.deepEqual(expandSelection(groupedRows,draftSections[0].items.map(r=>r.key)),['grouped:0','grouped:1']);
const confirmedSections=groupReviewWorkRows([task('a'),task('b','2026-12-22'),task('approved','2026-12-22'),task('runningDated','2026-12-22')],t=>byTask.get(t.id)?.parent?byTask.get(t.id).key:null);
assert.equal(confirmedSections.length,3);
assert.deepEqual(confirmedSections[0].items.map(t=>t.id),['a','b']);
assert.equal(confirmedSections[1].linked,false);
assert.equal(confirmedSections[2].linked,false);
assert.equal(groupReviewWorkRows([{id:'same',name:'Same title'},{id:'other',name:'Same title'}],()=>null).length,2);
console.log('PASS: presentation groups only verified IDs and never change row keys or linked selection');

const {reviewCalendar,reviewDraftCounts,isReviewWeekend}=await import('../src/mcpProposalDrafts.js');
const weekdays=reviewCalendar('2026-12-17');
assert.deepEqual(weekdays.shownDays,['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18']);
assert.deepEqual(weekdays.hiddenWeekendDays,['2026-12-19','2026-12-20']);
assert.equal(weekdays.calendarDays.length,7);
const withWeekend=reviewCalendar('2026-12-17',false,true);
assert.equal(withWeekend.shownDays.length,7);
assert.deepEqual(withWeekend.hiddenWeekendDays,[]);
const twoWeeks=reviewCalendar('2026-12-17',true,false);
assert.equal(twoWeeks.shownDays.length,10);
assert.deepEqual(twoWeeks.hiddenWeekendDays,['2026-12-19','2026-12-20','2026-12-26','2026-12-27']);
assert.equal(twoWeeks.calendarDays.length,14);
assert.equal(reviewCalendar('2026-12-17',true,true).shownDays.length,14);
assert.deepEqual(reviewCalendar('2026-12-30',true,false).hiddenWeekendDays,['2027-01-02','2027-01-03','2027-01-09','2027-01-10']);
assert(!isReviewWeekend(null)&&!isReviewWeekend('2026-12-18')&&isReviewWeekend('2026-12-19')&&isReviewWeekend('2026-12-20'));
const screenshotRows=flattenDrafts([
  {proposal_id:'linked',groups:[0,0,0,0,0,0],items:Array.from({length:6},()=>({planned_date:'2026-12-17'}))},
  {proposal_id:'rynb',items:[{planned_date:'2026-12-18'}]},
  {proposal_id:'other',items:[{planned_date:'2026-12-18'},{planned_date:'2026-12-18'}]},
  {proposal_id:'weekend',items:[{planned_date:'2026-12-19'}]}
]);
assert.deepEqual(reviewDraftCounts(screenshotRows,screenshotRows.map(r=>r.key)),{tasks:10,selectedTasks:10,proposals:4});
const visibleWeekendOff=screenshotRows.filter(r=>!r.planned_date||weekdays.shownDays.includes(r.planned_date)).map(r=>r.key);
assert.equal(visibleWeekendOff.length,9);
assert.equal(expandSelection(screenshotRows,visibleWeekendOff).length,9);
assert.equal(screenshotRows.filter(r=>r.planned_date&&!weekdays.calendarDays.includes(r.planned_date)).length,0);
assert.deepEqual(reviewDraftCounts(screenshotRows,visibleWeekendOff),{tasks:10,selectedTasks:9,proposals:4});
console.log('PASS: weekdays by default, weekend visibility across two weeks and year boundary, hidden weekend distinct from other weeks, correct task/proposal counts');
