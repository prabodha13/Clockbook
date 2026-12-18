// Mount the real meeting popup/picker JSX in isolation, using synthetic tasks.
// Run with React, react-test-renderer and TypeScript available to Node.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const React=require('module').createRequire(require.resolve('react-test-renderer'))('react');
const {act,create}=require('react-test-renderer');
const ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const components=source.slice(source.indexOf('function MeetingClientPickerModal('),source.indexOf('function todaysPromptedMeetingsKey('));
const fragment=source.slice(source.indexOf('{meetingAlert && !staleMeetingAlert && ('),source.indexOf('<LocalSpellcheckAssist />',source.indexOf('{meetingAlert && !staleMeetingAlert && (')));
assert.ok(components.length>100 && fragment.length>100);
const compiled=ts.transpileModule(components+`
function Harness(props) {
  const {meetingPopupsBlocked,myRunningTask,trackMeetingAsTask}=props;
  const [meetingAlert,setMeetingAlert]=useState({summary:'Synthetic meeting'});
  const [meetingTrackPrompt,setMeetingTrackPrompt]=useState(null);
  const staleMeetingAlert=false;
  const clients=[];
  const runningTaskRef={current:myRunningTask};
  const clearMeetingAlert=()=>setMeetingAlert(null);
  const pauseTask=async()=>{};
  return <>${fragment}</>;
}
`,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'test.jsx'}).outputText;
const scope=vm.createContext({React,useState:React.useState,X:()=>null,SearchableSelect:()=>null,Date,Error});
vm.runInContext(compiled+'\nthis.Harness=Harness;',scope);
(async()=>{
  const {meetingPromptBlocked}=await import('../src/meetingPromptPriority.js');
  const ready={recoveryGap:null};
  let writes=[],release;
  const onConfirm=p=>{writes.push(p);return new Promise(resolve=>release=resolve)};
  const currentTask={id:'current',name:'Current task',client_name:'Synthetic client'};
  const props=(blockers={},myRunningTask=null)=>({meetingPopupsBlocked:meetingPromptBlocked({...ready,...blockers}),myRunningTask,trackMeetingAsTask:onConfirm});
  let root;
  act(()=>{root=create(React.createElement(scope.Harness,props({away:true})))});
  const hidden=()=>root.root.findAll(n=>n.type==='div'&&n.props.style?.display==='none').length;
  const overlay=()=>root.root.findAll(n=>n.type==='div'&&n.props.className==='cb-overlay');
  const button=label=>root.root.findAllByType('button').find(n=>n.children.join('')===label);
  const update=(blockers={},running=null)=>act(()=>root.update(React.createElement(scope.Harness,props(blockers,running))));
  assert.equal(hidden(),1);assert.equal(overlay().length,1);
  update({recoveryAlert:true});assert.equal(hidden(),1);
  update({recoveryDialog:true,recoveryGap:600000});assert.equal(hidden(),1);
  update({resumeCount:true});assert.equal(hidden(),1);
  update({timerPending:true});assert.equal(hidden(),1);
  update({},currentTask);assert.equal(hidden(),0);assert.ok(button('Track this meeting instead'));
  assert.ok(JSON.stringify(root.toJSON()).includes('Current task'));
  act(()=>button('Track this meeting instead').props.onClick());
  assert.equal(hidden(),0);assert.ok(button('Start tracking'));
  act(()=>button('Internal meeting').props.onClick());
  update({away:true});assert.equal(hidden(),1);
  update({recoveryAlert:true});assert.equal(hidden(),1);
  update();assert.equal(hidden(),0);
  assert.ok(button('Internal meeting').props.className.includes('active'));
  let pending;
  act(()=>{pending=button('Start tracking').props.onClick()});
  assert.equal(writes.length,1);assert.equal(writes[0].internal,true);
  update({timerPending:true});assert.equal(hidden(),1);
  update();assert.equal(hidden(),0);assert.equal(button('Start tracking').props.disabled,true);
  await act(async()=>{release();await pending});
  act(()=>root.unmount());
  console.log('PASS: mounted meeting UI defers across Away/recovery/resume and preserves selection and busy state');
})().catch(err=>{console.error(err);process.exitCode=1});
