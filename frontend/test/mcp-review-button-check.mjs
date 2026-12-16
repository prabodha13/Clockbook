// Planner mounts the authorized tab immediately, and never opens a review dialog.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const app=source('App.jsx'), workweek=source('Workweek.jsx'), review=source('McpProposalReview.jsx'), css=source('mcpProposalReview.css');
assert.match(app,/mcp_proposals_available: result\?\.mcp_proposals_available === true/);
assert.match(app,/view === "workweek" && integrationStatus\.loaded && <Workweek mcpProposalsAvailable=\{integrationStatus\.mcp_proposals_available === true && effectiveCurrentUser\.id === currentUser\.id\}/);
assert.match(workweek,/Karbon work<\/button>\}\{mcpProposalsAvailable&&member\.id===currentUser\.id&&<McpProposalNav/);
assert.match(workweek,/if\(proposalView&&mcpProposalsAvailable&&member\.id===currentUser\.id\)return/);
assert.doesNotMatch(review,/getMcpProposalAccess\(|showModal\(|<dialog/);
assert.match(review,/visibility:count\?"visible":"hidden"/);
assert.match(review,/onDragStart=\{e=>startDrag\(e,row\)\}/);
assert.match(review,/onDrop:e=>drop\(e,day\)/);
assert.match(css,/\.mcp-proposal-count\{[^}]*width:24px/);
console.log('PASS: dedicated authorized list, stable count, drag/drop wiring');
