const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
let ts;try{ts=require('typescript')}catch{ts=require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8'),ast=ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
function find(name){let found;function visit(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)found=n;else ts.forEachChild(n,visit)}visit(ast);assert.ok(found,name);return found.getText(ast);}
const metadata={match:'matched',client_code:'TEST',clockbook_client_name:'Synthetic'},ctx={writable:true,mapping_blocked:false,mapped_tasks:[{id:'task1',status:'todo'}]};
let currentTask={id:'task1',owner_id:'member1',client_id:'client1',name:'Synthetic',status:'todo',segments:[]},token='synthetic',permission='granted',ready=true,guard=true,modal=false,fetches=0,actions=[],pending=null,afterFetch=()=>{},openForms=0;
const ref={current:null},formRef={current:{requestStart:t=>actions.push(['start',t.id]),pauseTask:async id=>actions.push(['pause',id]),setCompletingTask:t=>actions.push(['complete',t.id])}};
const sandbox={Date,Error,Math,window:{},currentUser:{id:'member1'},activeWorkspaceId:'tenant1',clients:[{id:'client1',code:'TEST',name:'Synthetic'}],tasks:[currentTask],karbonFormBlocked:false,karbonFormPreview:null,sleepAlertRef:{current:null},idleNoTrackAlertRef:{current:null},forgotToTrackGapMsRef:{current:null},timerActionPendingRef:{current:null},karbonFormSubmitBusyRef:{current:false},karbonControlsRef:ref,karbonFormActionRef:formRef,karbonFormOpenRef:{current:()=>{openForms++;return true}},clockOffsetRef:{current:0},document:{querySelector:()=>modal?{}:null},navigator:{permissions:{query:async()=>({state:permission})}},getToken:()=>token,elapsedSeconds:()=>100,api:{getTasksForTimerReconcile:async()=>{fetches++;afterFetch();return [currentTask]}},setTasks:()=>{},setKarbonReturnAvailable:()=>{},setView:()=>{}};
ref.current={memberId:'member1',workspaceId:'tenant1',ready:true};
const c=vm.createContext(sandbox);vm.runInContext(['karbonControlsClient','readKarbonControls','runKarbonControlAction'].map(find).join('\n')+'\nthis.read=readKarbonControls;this.act=runKarbonControlAction;',c);
const req=(action='start',expectedStatus='todo',taskId='task1')=>({action,expectedStatus,taskId});
const act=(r=req(),context=ctx)=>c.act(metadata,'TestWork',context,r,()=>guard);
(async()=>{
 assert.equal(c.read(metadata,'TestWork',ctx).tasks[0].elapsed,100);
 assert.equal(c.read(metadata,'TestWork',{...ctx,writable:false}).writable,false);
 assert.equal(await act(req('pause','todo')),false);assert.equal(fetches,0);
 assert.equal(await act(req('start','todo','other')),false);assert.equal(fetches,0);
 assert.equal(await act(), 'requested');assert.deepEqual(actions,[['start','task1']]);
 currentTask={...currentTask,owner_id:'other'};assert.equal(await act(),false);assert.equal(actions.length,1);currentTask={...currentTask,owner_id:'member1'};
 permission='denied';assert.equal(await act(),false);permission='granted';
 afterFetch=()=>{token='changed'};assert.equal(await act(),false);token='synthetic';afterFetch=()=>{};
 afterFetch=()=>{ref.current.ready=false};assert.equal(await act(),false);ref.current.ready=true;afterFetch=()=>{};
 guard=false;assert.equal(await act(),false);guard=true;
 modal=true;assert.equal(await act(),false);modal=false;
 currentTask={...currentTask,status:'running'};ctx.mapped_tasks[0].status='running';
 assert.equal(await act(req('pause','running')),'requested');assert.deepEqual(actions.at(-1),['pause','task1']);
 currentTask={...currentTask,status:'paused'};ctx.mapped_tasks[0].status='paused';
 assert.equal(await act(req('resume','paused')),'requested');assert.deepEqual(actions.at(-1),['start','task1']);
 assert.equal(await act(req('complete','paused')),'form');assert.deepEqual(actions.at(-1),['complete','task1']);
 currentTask={...currentTask,status:'todo',tracks_number_label:'Transactions',start_count:null};ctx.mapped_tasks[0].status='todo';
 assert.equal(await act(),'form');assert.deepEqual(actions.at(-1),['start','task1']);
 currentTask={...currentTask,tracks_number_label:null};c.window.Notification={};c.Notification={permission:'default'};
 assert.equal(await act(),'form');assert.equal(openForms,1);assert.equal(c.karbonFormSubmitBusyRef.current,false);
 console.log('PASS: actual app control functions reuse existing handlers; rejects wrong task/status/owner, changed session, lost permission, recovery/blocker, notification prompt and count-required form paths');
})().catch(e=>{console.error(e);process.exitCode=1});
