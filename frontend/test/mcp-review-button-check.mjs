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
assert.match(review,/onDragOver=\{onListDragOver\} onDrop=\{onListDrop\}/);
assert.match(css,/\.mcp-proposal-count\{[^}]*width:24px/);
console.log('PASS: dedicated authorized list, stable count, drag/drop wiring');
// Both weeks share one scrollable vertical list; neither days nor headings may shrink.
assert.match(css,/\.mcp-day-list\{[^}]*display:flex;flex-direction:column;[^}]*min-height:120px;overflow:auto/);
assert.match(css,/\.mcp-day-list > \*\{flex:none\}/);
assert.match(css,/\.mcp-review-page > :not\(\.mcp-day-list\)\{flex:none\}/);
console.log('PASS: scrollable proposal list with non-shrinking days and headings');
// Initial loading uses skeletons; subsequent refreshes leave the existing list mounted.
assert.match(review,/const firstLoad=busy&&!loaded/);
assert.match(review,/firstLoad\?skeletonLane\(day\):lane/);
assert.match(review,/loaded&&!rows.length&&<p className="cb-hint">No pending proposals/);
assert.match(review,/setSelected\(\[\]\);setLoaded\(true\)/);
assert.match(review,/className=\{refreshing\?"mcp-refresh-spin":undefined\}/);
assert.doesNotMatch(review,/busy&&!rows.length\?<p/);
assert.match(css,/prefers-reduced-motion:reduce/);
console.log('PASS: initial shimmer, in-place refresh and reduced-motion support');
assert.match(review,/Existing available work/);
assert.match(review,/api\.stageMcpPlan\(\{request_id,moves\}\)/);
assert.match(review,/else if\(existingKeys.length\)stageAvailable\(existingKeys,day\)/);
assert.match(review,/returnedAvailableKeys\(g.all/);
assert.doesNotMatch(review,/api\.moveWorkweek\(/);
assert.match(workweek,/groupingReady=\{groupingReady\}/);
console.log('PASS: existing backlog drops create pending drafts, not operational moves');

assert.match(review,/data-mcp-day=\{key\}/);
assert.match(review,/canDropOnDay\(day,today,kind,dragCanReturn\(\)\)/);
assert.match(review,/scroller.current\?\.track\(e.clientX,e.clientY\)/);
assert.match(review,/Past date · cannot drop/);
assert.match(css,/mcp-drop-pulse/);
console.log('PASS: whole-list drop handling, visible past days, continuous scroll and destination feedback');
assert.match(review,/const clientGroups=groupReviewClients\(visible,day\?\[\]:visibleAvailable,context\)/);
assert.match(review,/clientGroups\.map\(client=>clientSection\(client,day\)\)/);
assert.match(review,/onDragStart=\{e=>startDragKeys\(e,draftKeys,availableKeys\)\}/);
assert.match(review,/moveClientWork\(keys,existingKeys,day\)/);
assert.match(review,/Existing planned work/);
assert.match(review,/plannedWork\.map\(g=>existingPlannedRow\(g.items\[0\],g.linked\?g.items:null\)\)/);
assert.doesNotMatch(review,/<strong>\{row\.client_name\}<\/strong>/);
assert.match(css,/\.mcp-client-head\{/);
console.log('PASS: unified collapsible clients, compact task rows, mixed draft drag and visible existing planned work');

assert.match(review,/existingMoveByTask/);
assert.match(review,/canReturnExisting/);
assert.match(review,/packAvailableMoves\(existingGroups,keys,destination\)/);
assert.match(review,/onDragStart=\{e=>startAvailableDrag\(e,group\)\}/);
console.log('PASS: existing planned work uses the approval-only draft path');

assert.match(review,/linkedTaskList\(group.members,group.members.length/);
assert.match(review,/linkedTaskList\(linkedRows,allLinked.length/);
assert.match(review,/linkedTaskList\(linkedRows,group.members.length/);
assert.match(review,/open=\{query.trim\(\)\?true:undefined\}/);
assert.match(review,/dayCollapsed=collapsed\[key\]\?\?\(!enabled&&!query.trim\(\)\)/);
assert.match(review,/aria-expanded=\{!dayCollapsed\}/);
assert.match(css,/\.mcp-client-body \.mcp-draft-row,\.mcp-client-body \.mcp-available-row\{[^}]*align-items:start/);
assert.match(css,/\.mcp-client-body \.mcp-grip\{height:20px\}/);
console.log('PASS: consistent linked work disclosures, heading-aligned controls and collapsed past days');
