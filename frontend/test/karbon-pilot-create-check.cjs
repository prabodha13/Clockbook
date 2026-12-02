// Exercise the actual pilot form submit function, without a live API or React runtime.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
let ts;try{ts=require('typescript')}catch{ts=require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const ast=ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
function find(name){let found;function visit(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)found=n;else ts.forEachChild(n,visit)}visit(ast);assert.ok(found);return found.getText(ast)}
const formCode=ts.transpileModule(find('NewTaskModal'),{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'modal.jsx'}).outputText;
function walk(n){return n&&typeof n==='object'?[n,...(Array.isArray(n)?n:n.children||[]).flatMap(walk)]:[]}
function text(n){return typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):''}
async function testForm(){
 let index=0,overrides={},writes=[],state={};
 const scope=vm.createContext({React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},useState:init=>{const i=index++;return [Object.hasOwn(overrides,i)?overrides[i]:typeof init==='function'?init():init,x=>state[i]=x]},useEffect:()=>{},Date,X:'X',SearchableSelect:'SearchableSelect',taskNamePlaceholder:()=>'',isAdminRole:()=>false,BUILTIN_HELPING_TASK_TYPE:'Helping'});
 vm.runInContext(formCode+'\nthis.modal=NewTaskModal;',scope);
 const props={clients:[{id:'client1',code:'TEST01',name:'Synthetic'},{id:'client2',code:'TEST02',name:'Other'}],templates:[],members:[],bankAccounts:[],roles:[{id:'r',name:'Reviewer'}],taskTypes:[{id:'t',name:'Review',is_billable:false}],currentUser:{id:'member1',name:'Synthetic',role:'staff'},onClose:()=>{},onCreate:async(...args)=>writes.push(args),onAddClient:async()=>{throw Error('not permitted')}};
 const preview={clientId:'client1',title:'Synthetic work',writable:true,mappedTasks:[{id:'task-old',name:'Existing work',status:'paused'},{id:'task-history',name:'Earlier work',status:'submitted'}]};
 const render=(p,values={})=>{index=0;overrides=values;return walk(scope.modal({...props,karbonPreview:p}));};
 const nodes=render(preview,{14:'Reviewer',15:'Review'});
 assert.equal(nodes.find(n=>n.type==='SearchableSelect').props.options.length,1);
 assert.ok(nodes.some(n=>n.type==='input'&&n.props.value==='Synthetic work'&&n.props.readOnly===true));
 assert.ok(nodes.some(n=>n.type==='button'&&text(n)==='Add & Start'));
 assert.ok(nodes.some(n=>n.type==='button'&&text(n)==='Add to dashboard'));
 assert.ok(nodes.some(n=>n.type==='button'&&text(n)==='Open dashboard'));
 assert.ok(nodes.some(n=>n.type==='details'&&text(n).includes('Submitted task history')));
 const onlyHistory=render({...preview,mappedTasks:[{id:'past',name:'Earlier work',status:'submitted'}]});
 assert.ok(onlyHistory.some(n=>n.type==='button'&&text(n)==='Add & Start'));
 assert.ok(!onlyHistory.some(n=>n.type==='button'&&text(n)==='Open dashboard'));
 assert.ok(nodes.some(n=>n.type==='button'&&text(n)==='New'&&n.props.disabled===true));
 // The actual form state has role and task type at hook indexes 14 and 15.
 await nodes.find(n=>n.type==='button'&&text(n)==='Add & Start').props.onClick({preventDefault(){}});
 assert.equal(writes.length,1,JSON.stringify(state));
 assert.equal(writes[0][0][0].client_id,'client1');assert.equal(writes[0][0][0].name,'Synthetic work');assert.equal(writes[0][1],true);
 const wrong=render(preview,{1:'client2',14:'Reviewer',15:'Review'});
 await wrong.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(writes.length,1);
 const readOnly=render({...preview,writable:false});
 assert.ok(!readOnly.some(n=>n.type==='button'&&/Add & Start|Add to dashboard/.test(text(n))));
 await readOnly.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(writes.length,1);
 const normal=render(null);
 assert.ok(normal.some(n=>n.type==='button'&&text(n)==='Add & Start'));
 assert.equal(normal.find(n=>n.type==='SearchableSelect').props.options.length,2);
}
async function testAction(){
 const ctx={writable:true,expires:Date.now()+60000,memberId:'member1',workspaceId:'tenant1',workKey:'Synthetic123',mappingRevision:'a'.repeat(64)};
 const task={id:'task-new',name:'Synthetic',tracks_number_label:'Transactions',start_count:null,status:'todo'};
 let token='synthetic-token',permission='granted',local='ready',writes=0,starts=[],toasts=[],dashboard=[],refreshed=0,view='',after=()=>{},deny=false;
 const live={context:ctx,ready:true,memberId:ctx.memberId,workspaceId:ctx.workspaceId,requestStart:t=>starts.push(t)};
 const scope=vm.createContext({Date,Error,karbonFormPreview:ctx,karbonFormActionRef:{current:live},karbonFormSubmitBusyRef:{current:false},karbonLocalStatusRef:{current:()=>local},getToken:()=>token,
 navigator:{permissions:{query:async()=>({state:permission})}},api:{createKarbonPilotTasks:async(key,payloads,revision)=>{writes++;assert.equal(key,ctx.workKey);assert.equal(revision,ctx.mappingRevision);after();if(deny)throw Error('Conflict');return [task]},getTasks:async()=>{refreshed++;return [task]}},
 setTasks:f=>dashboard=typeof f==='function'?f(dashboard):f,setKarbonFormPreview:()=>{},setView:v=>view=v,showToast:t=>toasts.push(t),});
 vm.runInContext(find('createKarbonTasks')+'\nthis.submit=createKarbonTasks;',scope);
 const submit=(p=[{}],start=true)=>scope.submit(p,start);
 await submit();assert.equal(writes,1);assert.equal(starts.length,1);assert.equal(starts[0],task);assert.equal(view,'dashboard');assert.equal(dashboard[0],task);
 await submit([{}],false);assert.equal(starts.length,1);assert.equal(dashboard.length,1);
 local='local_lease';await assert.rejects(submit(),/no longer ready/);assert.equal(writes,2);local='ready';
 permission='denied';await assert.rejects(submit(),/monitoring is unavailable/);assert.equal(writes,2);permission='granted';
 await assert.rejects(submit([{},{}]),/Select one task/);assert.equal(writes,2);
 live.ready=false;await assert.rejects(submit(),/no longer ready/);live.ready=true;
 after=()=>{live.ready=false};await submit();assert.equal(starts.length,1);assert.ok(toasts.some(t=>t.includes('Task added. Start it')));live.ready=true;
 after=()=>{token='other-token'};dashboard=[];await submit();assert.equal(dashboard.length,0);assert.equal(starts.length,1);token='synthetic-token';
 after=()=>{};deny=true;const count=writes;await assert.rejects(submit(),/Conflict/);assert.equal(writes,count+1);assert.equal(refreshed,1);assert.equal(scope.karbonFormSubmitBusyRef.current,false);
}
async function testReturn(){
 let calls=0,blocked=false,available=true,busy=false,overlay=false,form=null,ok=true,toasts=[];
 const bridge={returnToKarbon:async()=>{calls++;return ok;}};
 const scope=vm.createContext({karbonReturnAvailable:available,karbonReturnBusy:busy,karbonFormPreview:form,karbonFormBlocked:blocked,
  karbonFormSubmitBusyRef:{current:false},timerActionPendingRef:{current:null},sleepAlertRef:{current:null},idleNoTrackAlertRef:{current:null},forgotToTrackGapMsRef:{current:null},
  document:{querySelector:()=>overlay?{}:null},karbonPilotBridgeRef:{current:bridge},setKarbonReturnBusy:x=>{busy=x;},setKarbonReturnAvailable:x=>{available=x;},showToast:t=>toasts.push(t)});
 vm.runInContext(find('returnFromKarbonPilot')+'\nthis.go=returnFromKarbonPilot;',scope);
 const gesture={nativeEvent:{isTrusted:true}};
 await scope.go({nativeEvent:{isTrusted:false}});assert.equal(calls,0);
 scope.karbonFormBlocked=true;await scope.go(gesture);assert.equal(calls,0);scope.karbonFormBlocked=false;
 overlay=true;await scope.go(gesture);assert.equal(calls,0);overlay=false;
 scope.timerActionPendingRef.current={};await scope.go(gesture);assert.equal(calls,0);scope.timerActionPendingRef.current=null;
 scope.karbonFormPreview={};await scope.go(gesture);assert.equal(calls,0);scope.karbonFormPreview=null;
 ok=false;await scope.go(gesture);assert.equal(calls,1);assert.equal(available,true);assert.ok(toasts.at(-1).includes('Keep this ClockBook tab open'));
 ok=true;await scope.go(gesture);assert.equal(calls,2);assert.equal(available,false);assert.equal(busy,false);
}
(async()=>{await testForm();await testAction();await testReturn();console.log('PASS: writable modal, history, revision-bound submission, normal form isolation, readiness gates, existing start path, delayed account change, error reconciliation and guarded return navigation')})().catch(e=>{console.error(e);process.exitCode=1});
