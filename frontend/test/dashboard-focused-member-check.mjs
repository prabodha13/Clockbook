import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dashboardDemoScope, resolveFocusedDashboardMember} from '../src/dashboardDemoScope.js';
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
const self = {id:'me',role:'admin',pod_id:'A'};
const same = {id:'same',role:'member',pod_id:'A'};
const other = {id:'other',role:'member',pod_id:'B'};
const hidden = {id:'hidden',role:'super_admin',pod_id:'A'};
const base = {focusTasks:true, canPickFocusedMember:true, scope:'workspace-a', choice:{scope:'workspace-a',memberId:'same'},pickableMembers:[same]};
assert.equal(resolveFocusedDashboardMember(base),same);
for (const changed of [{focusTasks:false},{canPickFocusedMember:false},{scope:'workspace-b'},{choice:null},{pickableMembers:[]},{choice:{scope:'workspace-a',memberId:'hidden'}},{choice:{scope:'workspace-a',memberId:'other'}}]) {
  assert.equal(resolveFocusedDashboardMember({...base,...changed}),null);
}
const tasks = [self,same,other,hidden].map(m=>({id:m.id,owner_id:m.id,status:'paused'}));
const demo = dashboardDemoScope(tasks,[self,same,other,hidden],self,true);
assert.deepEqual(demo.members.map(m=>m.id),['me','same']);
assert.deepEqual(demo.tasks.map(t=>t.id),['me','same']);
// Execute the real Dashboard task and group-owner selectors against the same fixture.
const visible = app.slice(app.indexOf('  const visibleTasks = (() => {'),app.indexOf('  const todo = visibleTasks.filter'));
const owners = app.slice(app.indexOf('  const queueProgressOwners ='),app.indexOf('  const submittedToday = visibleTasks'));
const select = new Function('tasks','currentUser','focusedMember','forceSelfOnly','focusTasks','isAdmin','viewFilter','viewedMember','pickableMembers',visible+owners+'return {visibleTasks,queueProgressOwners}');
function result(member,forceSelfOnly=false) {
  return select(tasks,self,member,forceSelfOnly,true,true,'my-tasks',null,[same]);
}
assert.deepEqual(result(same),{visibleTasks:[tasks[1]],queueProgressOwners:['same']});
assert.deepEqual(result(null),{visibleTasks:[tasks[0]],queueProgressOwners:['me']});
assert.deepEqual(result(null,true),{visibleTasks:[tasks[0]],queueProgressOwners:['me']});
assert.match(app,/const canPickFocusedMember = canUseTeamView && isAdmin && !forceSelfOnly/);
assert.match(app,/const focusedMemberScope = JSON.stringify\(\[pageScope, teamUtilisationScope, forceSelfOnly, isAdmin\]\)/);
assert.match(app,/if \(focusedMemberChoice && !focusedMember\) setFocusedMemberChoice\(null\)/);
assert.match(app,/const viewedMember = focusTasks \? null : pickableMembers.find/);
assert.match(app,/dashboardView: viewFilter === "my-tasks" \? "my-tasks" : "mine"/);
assert.match(app,/\{\(!focusTasks \|\| focusedMember\) && <DashboardTodoGroups/);
assert.match(app,/\.{3}\(focusedMember \? \[focusedMember.id\] : \[\]\)/);
assert.match(app,/if \(task.owner_id !== currentUser.id \|\| timerActionPending\) return/);
assert.match(app,/disabled=\{!isMine \|\| Boolean\(timerActionPending\)\}/);
console.log('Focused employee scope, ownership, permission loss, navigation restore, task groups and timer guards passed');
