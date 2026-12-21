import assert from 'node:assert/strict';
import { dashboardDemoScope } from '../src/dashboardDemoScope.js';

const me={id:'me',role:'admin',pod_id:'a',additional_permissions:[]};
const members=[{...me,role:'super_admin'},{id:'a',role:'member',pod_id:'a'},
  {id:'b',role:'admin',pod_id:'b'},{id:'unassigned',role:'member'},
  {id:'privileged',role:'super_admin',pod_id:'b'}];
const tasks=[{id:'own',owner_id:'me',status:'running'},{id:'same',owner_id:'a',status:'paused'},
  {id:'other',owner_id:'b',status:'running'},{id:'unknown',owner_id:'missing',status:'todo'},
  {id:'none',owner_id:'unassigned',status:'todo'},{id:'hidden',owner_id:'privileged',status:'todo'},
  {id:'history-a',owner_id:'a',status:'submitted',submitted_pod_id:'a'},
  {id:'history-b',owner_id:'a',status:'submitted',submitted_pod_id:'b'},
  {id:'history-unknown',owner_id:'a',status:'submitted'}];
const ids=items=>items.map(item=>item.id);
const scoped=dashboardDemoScope(tasks,members,me,true);
assert.deepEqual(ids(scoped.members),['me','a']);
assert.equal(scoped.members[0].role,'admin');
assert.deepEqual(ids(scoped.tasks),['own','same','history-a']);
assert.deepEqual(ids(dashboardDemoScope(tasks,members,{...me,pod_id:null},true).tasks),['own','same','other','none','history-a','history-b','history-unknown']);
assert.deepEqual(ids(dashboardDemoScope(tasks,members,{...me,additional_permissions:['manage_super_admins']},true).tasks),['own','same','hidden','history-a']);
assert.strictEqual(dashboardDemoScope(tasks,members,me,false).tasks,tasks);
assert.strictEqual(dashboardDemoScope(tasks,members,{...me,role:'member'},false).members,members);
assert.strictEqual(dashboardDemoScope(tasks,members,{...me,role:'super_admin'},false).tasks,tasks);
assert.equal(members[0].role,'super_admin','source data is unchanged');
console.log('PASS: demo admin owner/pod, submitted history, permission exception, unassigned admin, hidden and unknown owners, non-demo paths');
