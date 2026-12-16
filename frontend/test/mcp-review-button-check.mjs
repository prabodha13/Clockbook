// Source-wiring regression: Planner must not mount an initially hidden MCP
// button that performs its own asynchronous access check.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const app=source('App.jsx'), workweek=source('Workweek.jsx'), review=source('McpProposalReview.jsx'), css=source('mcpProposalReview.css');
assert.match(app,/mcp_proposals_available: result\?\.mcp_proposals_available === true/);
assert.match(app,/view === "workweek" && integrationStatus\.loaded && <Workweek mcpProposalsAvailable=\{integrationStatus\.mcp_proposals_available === true && effectiveCurrentUser\.id === currentUser\.id\}/);
assert.match(workweek,/mcpProposalsAvailable&&member\.id===currentUser\.id&&<McpProposalReview/);
assert.doesNotMatch(review,/getMcpProposalAccess\(/);
assert.match(review,/if\(!available\)return null/);
assert.match(review,/\[opened,setOpened\]=useState\(false\)/);
assert.match(review,/onClick=\{\(\)=>\{reset\(\);setCode\(''\);setOpened\(true\);refreshPending\(true\);\}\}/);
assert.match(review,/visibility:pending\.length\?"visible":"hidden"/);
assert.match(css,/\.mcp-proposal-count\{[^}]*width:24px/);
console.log('PASS: preloaded access, own Planner only, stable badge space, and click-to-open dialog');
