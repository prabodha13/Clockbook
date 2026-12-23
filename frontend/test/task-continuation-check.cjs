// Mount the actual completion form and exercise the actual submit handlers.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const React=require('module').createRequire(require.resolve('react-test-renderer'))('react');
const {create,act}=require('react-test-renderer');
const esbuild=require('esbuild');
const app=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const apiSource=fs.readFileSync(path.join(__dirname,'../src/api.js'),'utf8');
function fn(name){
 const boundaries={CompleteTaskForm:'function InviteMemberModal(',workDateKeyInTimeZone:'function isToday(',submitCompletion:'async function deleteTask('};
 const start=app.indexOf((name==='submitCompletion'?'async ':'')+'function '+name+'(');
 const end=app.indexOf(boundaries[name],start);
 assert.ok(start>=0&&end>start,name);return app.slice(start,end);
}
const formCode=esbuild.transformSync(fn('CompleteTaskForm')+'\n'+fn('workDateKeyInTimeZone'),{loader:'jsx',jsx:'transform',target:'es2020'}).code;
const Stub=()=>null;
const env={React,useState:React.useState,useMemo:React.useMemo,Date,Intl,Number,
  X:Stub,StickyNote:Stub,CheckCircle2:Stub,SearchableSelect:Stub,LearningReferenceEditor:Stub,
  UNASSIGNED_CLIENT_ID:'unassigned',BUILTIN_LEARNING_TASK_TYPE:'Learning & Development',
  MIN_LEARNING_NOTE_WORDS:10,MAX_LEARNING_NOTE_WORDS:150,PERIOD_TYPE_OPTIONS:[],
  formatHM:()=>'',decimalHours:()=>'',isBookkeepingWork:()=>false,window:{confirm:()=>true}};
const sandbox=vm.createContext(env);
vm.runInContext(formCode+'\nthis.Form=CompleteTaskForm;',sandbox);
const now=Date.parse('2026-12-18T10:00:00Z');
const task={id:'old',status:'paused',client_id:'client',client_name:'Client',name:'Synthetic work',role:'Reviewer',task_type:'Review',
    segments:[{start:'2026-12-17T10:00:00Z',end:'2026-12-17T11:00:00Z'}]};
const text=n=>typeof n==='string'?n:Array.isArray(n)?n.map(text).join(''):n?.children?text(n.children):'';
const buttons=root=>root.root.findByProps({className:'cb-modal-foot'}).findAllByType('button');
async function runForm(){
 let calls=[];
 const props={task,now,roles:[],taskTypes:[],clients:[],currentUser:{timezone_name:'UTC'},initialTrackedTotal:3600,
  canClose:true,onClose:()=>{},onSubmit:async(...args)=>calls.push(args)};
 let root;
 act(()=>{root=create(React.createElement(sandbox.Form,props));});
 const labels=()=>buttons(root).map(text);
 assert.deepEqual(labels(),['Submit & close','Cancel','Submit & continue','Submit']);
 assert.ok(buttons(root)[0].props.style.marginRight==='auto');
 assert.ok(buttons(root)[3].props.className.includes('cb-btn-primary'));
 assert.ok(JSON.stringify(root.toJSON()).includes('today’s task in To Do'));
 assert.ok(JSON.stringify(root.toJSON()).includes('Start it when you are ready'));
 await act(async()=>buttons(root)[2].props.onClick());
 assert.equal(calls.length,1);assert.equal(calls[0][10],false);assert.equal(calls[0][11],true);
 await act(async()=>buttons(root)[3].props.onClick());
 assert.equal(calls.length,2);assert.equal(calls[1].length,10);
 await act(async()=>buttons(root)[0].props.onClick());
 assert.equal(calls[2][10],true);assert.equal(calls[2].length,11);
 act(()=>root.unmount());
 act(()=>{root=create(React.createElement(sandbox.Form,{...props,canClose:false,task:{...task,status:'running'}}))});
 assert.deepEqual(labels(),['Cancel','Submit & continue','Submit']);
 assert.ok(JSON.stringify(root.toJSON()).includes('next working day'));
 act(()=>root.unmount());
 act(()=>{root=create(React.createElement(sandbox.Form,{...props,task:{...task,tracks_number_label:'Bills'}}))});
 assert.equal(buttons(root)[2].props.disabled,true);assert.equal(buttons(root)[3].props.disabled,true);
 act(()=>root.unmount());
 act(()=>{root=create(React.createElement(sandbox.Form,{...props,canClose:false,task:{...task,source_calendar_event_id:'meeting'}}))});
 assert.deepEqual(labels(),['Cancel','Submit']);act(()=>root.unmount());
}
async function runHandler(){
 const submitted={...task,status:'submitted'}, continuation={id:'new',status:'todo',execution_date:'2026-12-18',segments:[]};
 let writes=[],starts=[],merged=[],toasts=[],closes=[],items=[task],startToday=true,token='token';
 const scope=vm.createContext({getToken:()=>token,currentUserRef:{current:{id:'member'}},tasks:[task],
   api:{submitTask:async(...args)=>{writes.push(args);return args[10]===true?{submitted,continuation,start_today:startToday}:submitted},
        closeKarbonTask:async id=>closes.push(id)},
   mergeTask:t=>merged.push(t),setTasks:f=>items=f(items),setCompletingTask:()=>{},
   startNoTrackCountdownFromClosedTask:()=>{},showToast:(...args)=>toasts.push(args),requestStart:t=>starts.push(t),
   sleepAlertRef:{current:null},idleNoTrackAlertRef:{current:null},forgotToTrackGapMsRef:{current:null},
   isScreenLockedRef:{current:false},timerActionPendingRef:{current:null}});
 vm.runInContext(fn('submitCompletion')+'\nthis.submit=submitCompletion;',scope);
 const call=(close=false,cont=false)=>scope.submit('old','note',null,null,null,null,null,null,null,null,close,cont);
 await call(false,true);
 assert.equal(writes[0][10],true);assert.equal(starts.length,0); // even with legacy start_today=true
 assert.equal(merged[0].id,'old');assert.equal(items.filter(t=>t.id==='new').length,1);assert.equal(closes.length,0);
 assert.equal(items.find(t=>t.id==='new').status,'todo');assert.deepEqual(items.find(t=>t.id==='new').segments,[]);
 scope.idleNoTrackAlertRef.current={since:1};await call(false,true);assert.equal(starts.length,0);assert.equal(items.filter(t=>t.id==='new').length,1);
 scope.idleNoTrackAlertRef.current=null;startToday=false;await call(false,true);assert.equal(starts.length,0);
 await call(true,false);assert.equal(writes.at(-1).length,10);assert.deepEqual(closes,['old']);
 assert.ok(apiSource.includes('continueWork ? "submit-continue" : "submit"'));
 assert.ok(!app.includes('karbonCloseEnabled={!completingTask.previousDaySubmissionOnly'));
}
(async()=>{await runForm();await runHandler();console.log('PASS: actual submission buttons, ordinary validation, Karbon close, continuation remains To Do, no automatic timer start');})().catch(e=>{console.error(e);process.exitCode=1});
