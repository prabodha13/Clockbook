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
  const {meetingPopupsBlocked,myRunningTask,trackMeetingAsTask,meetingUrl}=props;
  const currentUser={timezone_name:'Asia/Colombo'};
  const [meetingAlert,setMeetingAlert]=useState({summary:'Synthetic meeting',meetUrl:meetingUrl,startsAt:'2099-12-21T09:00:00Z',endsAt:'2099-12-21T10:00:00Z'});
  const [meetingTrackPrompt,setMeetingTrackPrompt]=useState(null);
  const staleMeetingAlert=false;
  const clients=[];
  const runningTaskRef={current:myRunningTask};
  const clearMeetingAlert=()=>setMeetingAlert(null);
  const pauseTask=async()=>{};
  return <>${fragment}</>;
}
`,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'test.jsx'}).outputText;
const scope=vm.createContext({React,useState:React.useState,X:()=>null,Clock:()=>null,Video:()=>null,SearchableSelect:()=>null,Date,Error});
vm.runInContext(compiled+'\nthis.Harness=Harness;',scope);
(async()=>{
  const helpers=await import('../src/meetingPromptPriority.js');
  const {meetingPromptBlocked}=helpers;
  Object.assign(scope,helpers,await import('../src/calendarView.js'));
  const meet='https://meet.google.com/abc-defg-hij';
  let popups=[],blocked=false;
  scope.window={open(url){assert.equal(url,'about:blank');if(blocked)return null;const tab={opener:{},closed:false,destination:null,close(){this.closed=true},location:{replace(url){tab.destination=url}}};popups.push(tab);return tab;}};
  // Imported helpers use their own global scope, so explicitly inject the fake browser.
  scope.reserveMeetingTab=href=>helpers.reserveMeetingTab(href,scope.window);
  const ready={recoveryGap:null};
  let writes=[],release;
  const onConfirm=p=>{writes.push(p);return new Promise(resolve=>release=resolve)};
  const currentTask={id:'current',name:'Current task',client_name:'Synthetic client'};
  const props=(blockers={},myRunningTask=null)=>({meetingPopupsBlocked:meetingPromptBlocked({...ready,...blockers}),myRunningTask,trackMeetingAsTask:onConfirm,meetingUrl:meet});
  let root;
  act(()=>{root=create(React.createElement(scope.Harness,props({away:true})))});
  const hidden=()=>root.root.findAll(n=>n.type==='div'&&n.props.style?.display==='none').length;
  const overlay=()=>root.root.findAll(n=>n.type==='div'&&n.props.className==='cb-overlay');
  const button=label=>root.root.findAllByType('button').find(n=>n.children.filter(x=>typeof x==='string').join('').trim()===label);
  const update=(blockers={},running=null)=>act(()=>root.update(React.createElement(scope.Harness,props(blockers,running))));
  assert.equal(hidden(),1);assert.equal(overlay().length,1);
  update({recoveryAlert:true});assert.equal(hidden(),1);
  update({recoveryDialog:true,recoveryGap:600000});assert.equal(hidden(),1);
  update({resumeCount:true});assert.equal(hidden(),1);
  update({timerPending:true});assert.equal(hidden(),1);
  update({},currentTask);assert.equal(hidden(),0);assert.ok(button('Track & join meeting'));assert.ok(button('Keep it running'));assert.ok(button('Just pause'));assert.equal(root.root.findAllByType('button').length,3);
  assert.ok(JSON.stringify(root.toJSON()).includes('Current task'));
  act(()=>button('Track & join meeting').props.onClick());
  assert.equal(hidden(),0);assert.ok(button('Track & join meeting'));
  act(()=>button('Internal meeting').props.onClick());
  update({away:true});assert.equal(hidden(),1);
  update({recoveryAlert:true});assert.equal(hidden(),1);
  update();assert.equal(hidden(),0);
  assert.ok(button('Internal meeting').props.className.includes('active'));
  let pending;
  act(()=>{pending=button('Track & join meeting').props.onClick()});
  assert.equal(writes.length,1);assert.equal(writes[0].internal,true);
  update({timerPending:true});assert.equal(hidden(),1);
  update();assert.equal(hidden(),0);assert.equal(button('Starting...').props.disabled,true);
  assert.equal(popups.length,1);assert.equal(popups[0].opener,null);assert.equal(popups[0].destination,null);
  await act(async()=>{release(true);await pending});
  assert.equal(popups[0].destination,meet);assert.equal(overlay().length,0);
  act(()=>root.unmount());
  // No running timer; popup denied, fallback is a link and never creates another timer.
  blocked=true;
  act(()=>{root=create(React.createElement(scope.Harness,props()))});
  assert.ok(button('Not now'));assert.equal(root.root.findAllByType('button').length,2);
  act(()=>button('Track & join meeting').props.onClick());
  act(()=>{pending=button('Track & join meeting').props.onClick()});
  await act(async()=>{release(true);await pending});
  const fallback=root.root.findByType('a');
  assert.equal(fallback.props.href,meet);assert.equal(fallback.props.rel,'noopener noreferrer');
  assert.equal(button('Track & join meeting'),undefined);
  act(()=>root.unmount());
  // Failed timer start closes the reserved empty tab without joining.
  blocked=false;
  act(()=>{root=create(React.createElement(scope.Harness,props()))});
  act(()=>button('Track & join meeting').props.onClick());
  act(()=>{pending=button('Track & join meeting').props.onClick()});
  await act(async()=>{release(false);await pending});
  assert.equal(popups.at(-1).closed,true);assert.equal(popups.at(-1).destination,null);
  act(()=>root.unmount());
  // Missing/unsafe URL preserves existing tracking action without opening a tab.
  act(()=>{root=create(React.createElement(scope.Harness,{...props(),meetingUrl:'https://meet.google.com.example.org/unsafe'}))});
  assert.ok(button('Track this meeting'));assert.equal(button('Track & join meeting'),undefined);
  act(()=>button('Track this meeting').props.onClick());
  act(()=>{pending=button('Start tracking').props.onClick()});
  await act(async()=>{release(true);await pending});
  assert.equal(overlay().length,0);
  act(()=>root.unmount());
  console.log('PASS: mounted meeting UI defers across Away/recovery/resume and preserves selection and busy state');
})().catch(err=>{console.error(err);process.exitCode=1});
