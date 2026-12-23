// Mount the actual recovery modal to check the visible task options and submission.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const React = require('module').createRequire(require.resolve('react-test-renderer'))('react');
const {create,act} = require('react-test-renderer');
const esbuild = require('esbuild');
const app = fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
function extract(start,end) {
  const a=app.indexOf(start),b=app.indexOf(end,a);
  assert(a>=0&&b>a);return app.slice(a,b);
}
const code=esbuild.transformSync(
  extract('function workDateKeyInTimeZone(', 'function isToday(') +
  extract('function taskEligibleForRecovery(', 'function MeetingClientPickerModal('),
  {loader:'jsx',jsx:'transform'}).code;
const Stub=()=>null;
const Select=()=>null;
const sandbox=vm.createContext({React,useState:React.useState,useRef:React.useRef,
  useEffect:React.useEffect,useMemo:React.useMemo,Intl,Date,
  SearchableSelect:Select,NewTaskModal:Stub,X:Stub,Trash2:Stub,Plus:Stub,
  niceDuration:n=>String(n),formatHM:n=>String(n),taskDisplayHeading:t=>t.name,taskPeriodContext:()=>''});
vm.runInContext(code+'\nthis.Modal=ForgottenTimeRecoveryModal;',sandbox);
const owner='member',zone='Asia/Colombo';
const now=Date.parse('2026-12-21T20:00:00Z'); // 22 December in Colombo
const day='2026-12-22',previous='2026-12-21',future='2026-12-23';
const base={owner_id:owner,status:'todo',segments:[],created_at:'2026-12-21T10:00:00Z'};
const task=(id,changes={})=>({...base,id,name:id,...changes});
const tasks=[
  task('continuation',{execution_date:day}),
  task('planner-task',{execution_date:day}),
  task('legacy-today',{created_at:'2026-12-21T20:00:00Z'}),
  task('worked-today',{status:'paused',execution_date:previous,segments:[{start:'2026-12-21T19:00:00Z'}]}),
  task('old-untouched'),
  task('missed',{execution_date:previous}),
  task('future',{execution_date:future,created_at:'2026-12-21T20:00:00Z'}),
  task('backlog',{plan_for_later:true,created_at:'2026-12-21T20:00:00Z'}),
  task('previous-time',{status:'paused',execution_date:day,segments:[{start:'2026-12-21T10:00:00Z'}]}),
  task('submitted',{status:'submitted',execution_date:day}),
  task('running',{status:'running',execution_date:day}),
  task('other-owner',{owner_id:'other',execution_date:day}),
];
let root,calls=[];
const props={now,gapMs:300000,tasks,currentUser:{id:owner,timezone_name:zone},
  onRecoverSplit:async(...args)=>calls.push(args)};
const render=next=>act(()=>{const item=React.createElement(sandbox.Modal,next);if(root)root.update(item);else root=create(item)});
(async()=>{
  render(props);
  const select=()=>root.root.findByType(Select);
  assert.deepEqual(Array.from(select().props.options,t=>t.id).sort(),['continuation','legacy-today','planner-task','worked-today']);
  act(()=>select().props.onChange('continuation'));
  const submit=()=>root.root.findAllByType('button').find(b=>b.props.className==='cb-btn cb-btn-primary');
  // Replanning after selection must not allow a stale selection to be submitted.
  render({...props,tasks:tasks.map(t=>t.id==='continuation'?{...t,execution_date:future}:t)});
  await act(async()=>submit().props.onClick());
  assert.equal(calls.length,0);
  assert.ok(JSON.stringify(root.toJSON()).includes('no longer available'));
  render(props);
  await act(async()=>submit().props.onClick());
  assert.equal(calls.length,1);
  assert.equal(calls[0][0][0].task_id,'continuation');
  assert.equal(calls[0][0][0].seconds,300);
  // On the following date, the old task is not eligible and the future task is.
  render({...props,now:now+86400000});
  assert.deepEqual(Array.from(select().props.options,t=>t.id),['future']);
  act(()=>root.unmount());
  console.log('PASS: actual recovery dropdown includes due continuation and Planner tasks; excludes future, missed, backlog, prior time, submitted and foreign tasks; rejects stale selection');
})().catch(e=>{console.error(e);process.exitCode=1});
