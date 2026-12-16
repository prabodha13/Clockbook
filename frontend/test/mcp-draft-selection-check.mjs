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
