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
