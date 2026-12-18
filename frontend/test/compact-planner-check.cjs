// Regression checks for the actual task-creation form; date is inherited from
// the selected slot and task-specific reminders are saved only for valid times.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
let ts;try{ts=require('typescript')}catch{ts=require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const ast=ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
let modal;function visit(node){if(ts.isFunctionDeclaration(node)&&node.name?.text==='NewTaskModal')modal=node.getText(ast);else ts.forEachChild(node,visit)}visit(ast);assert.ok(modal);
const code=ts.transpileModule(modal,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'modal.jsx'}).outputText;
function walk(n){return n&&typeof n==='object'?[n,...(Array.isArray(n)?n:n.children||[]).flatMap(walk)]:[]}
function text(n){return typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):''}
let index=0, overrides={},writes=[],state={};
const scope=vm.createContext({React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},useState:init=>{const i=index++;return [Object.hasOwn(overrides,i)?overrides[i]:typeof init==='function'?init():init,x=>state[i]=x]},useEffect:()=>{},Date,Intl,X:'X',SearchableSelect:'SearchableSelect',taskNamePlaceholder:()=>'',isAdminRole:()=>false,BUILTIN_HELPING_TASK_TYPE:'Helping',PERIOD_TYPE_OPTIONS:[],clockLabel:m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),parseClock:s=>/^\d\d:\d\d$/.test(s||'')?+s.slice(0,2)*60+ +s.slice(3):null,userLocalClock:()=>({dayKey:'2026-12-18'})});
vm.runInContext(code+'\nthis.modal=NewTaskModal;',scope);
const user={id:'me',name:'Employee',role:'staff',timezone_name:'Asia/Colombo'};
const props={clients:[{id:'c',code:'C',name:'Example'}],templates:[],bankAccounts:[],members:[user],roles:[{id:'r',name:'Bookkeeper'}],taskTypes:[{id:'t',name:'Bookkeeping'}],currentUser:user,onClose:()=>{},onCreate:async(...args)=>writes.push(args),onAddClient:async()=>{throw Error('Unexpected client creation')}};
const render=(context,more={})=>{index=0;state={};overrides={2:'c',14:'Review invoices',15:'Bookkeeper',16:'Bookkeeping',...more};return walk(scope.modal({...props,plannerContext:context}));};
async function submit(nodes){await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}})}
(async()=>{
  const helpers=await import('../src/workweekCalendar.js');
  Object.assign(scope,helpers,{PlannerDurationFields:'PlannerDurationFields',PlannerEstimatedEnd:'PlannerEstimatedEnd',window:{confirm:()=>true}});
  let nodes=render({day:'2026-12-21',minute:480,ownerId:'me'},{23:{hours:'1',minutes:'30'},24:true});
  assert.ok(!nodes.some(n=>n.type==='input'&&n.props.id==='new-planner-date'));
  assert.ok(nodes.some(n=>n.type==='div'&&n.props.className==='ww-planned-date-label'&&text(n).includes('Monday')));
  assert.ok(nodes.some(n=>n.type==='label'&&text(n).includes('Remind me at the scheduled start time')));
  assert.ok(!nodes.some(n=>n.type==='button'&&text(n)==='Add & Start'));
  const end=nodes.find(n=>n.type==='PlannerEstimatedEnd');
  assert.ok(end);assert.equal(end.props.start,480);assert.equal(end.props.duration,90);assert.equal(helpers.plannedEndLabel(end.props.start,end.props.duration),'09:30');
  await submit(nodes);assert.equal(writes.length,1,JSON.stringify(state));const payload=writes[0][0][0];
  assert.equal(payload.execution_date,'2026-12-21');assert.equal(payload.planned_start_minute,480);assert.equal(payload.estimated_minutes,90);assert.equal(payload.planned_reminder_enabled,true);assert.equal(writes[0][1],false);
  nodes=render({day:'2026-12-21',minute:null,ownerId:'me'},{24:true});await submit(nodes);
  assert.equal(writes[1][0][0].planned_start_minute,null);assert.equal(writes[1][0][0].planned_reminder_enabled,false);
  nodes=render(null);assert.ok(!nodes.some(n=>n.type==='PlannerEstimatedEnd'));await submit(nodes);assert.ok(!('execution_date' in writes[2][0][0]));assert.ok(!('planned_reminder_enabled' in writes[2][0][0]));
  const calendarBusy=[{start_minute:480,end_minute:540}];
  let confirmations=0;
  scope.window.confirm=()=>{confirmations++;return false};
  nodes=render({day:'2026-12-21',minute:480,ownerId:'me',calendarBusy},{23:{hours:'1',minutes:'15'}});
  assert.ok(nodes.some(n=>n.type==='PlannerDurationFields'));
  await submit(nodes);assert.equal(confirmations,1);assert.equal(writes.length,3);
  scope.window.confirm=()=>true;
  await submit(nodes);assert.equal(writes.length,4);assert.equal(writes[3][0][0].estimated_minutes,75);
  console.log('PASS: inherited date, optional time and reminder, no premature timer, legacy form isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
