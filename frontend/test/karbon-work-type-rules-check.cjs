// Exercise the actual components with synthetic data and React hook stubs.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
let ts;try{ts=require('typescript')}catch{ts=require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const ast=ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
function find(name){let found;function visit(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)found=n;else ts.forEachChild(n,visit)}visit(ast);assert.ok(found,name);return found.getText(ast)}
function walk(n){return n&&typeof n==='object'?[n,...(Array.isArray(n)?n:n.children||[]).flatMap(walk)]:[]}
function text(n){return typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):''}
let index=0,overrides={},writes=[],state={},setup=[];
const scope=vm.createContext({React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},useState:init=>{const i=index++;return [Object.hasOwn(overrides,i)?overrides[i]:typeof init==='function'?init():init,x=>state[i]=x]},useEffect:()=>{},useMemo:f=>f(),useRef:init=>({current:init}),api:{saveKarbonWorkTypeRules:async(rules,revision)=>{scope.saved={rules,revision};return {rules,revision};}},Date,X:'X',Plus:'Plus',Search:'Search',FileSpreadsheet:'FileSpreadsheet',ClientRow:'ClientRow',ClientImportModal:'ClientImportModal',SearchableSelect:'SearchableSelect',taskNamePlaceholder:()=>'',isAdminRole:()=>false,BUILTIN_HELPING_TASK_TYPE:'Helping',PERIOD_TYPE_OPTIONS:[]});
vm.runInContext(ts.transpileModule(find('NewTaskModal')+'\n'+find('Clients')+'\n'+find('KarbonWorkTypeRules'),{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'modal.jsx'}).outputText+'\nthis.modal=NewTaskModal;this.clients=Clients;this.rules=KarbonWorkTypeRules;',scope);
const sub={id:'sub1',name:'Bank reconciliation',requires_bank_account:true,role:'Reviewer',task_type:'Bookkeeping',tracks_number_label:'Transactions',period_types:[]};
const t1={id:'tpl1',name:'Standard bookkeeping',field:'Accounting',tasks:[sub]},t2={id:'tpl2',name:'Other template',field:'Accounting',tasks:[]};
const props={clients:[{id:'client1',name:'Synthetic',code:'TEST01'}],templates:[t1,t2],bankAccounts:[],members:[],roles:[{id:'r',name:'Reviewer'}],taskTypes:[{id:'t',name:'Bookkeeping'}],currentUser:{id:'member1',name:'Synthetic user',role:'staff'},onClose:()=>{},onCreate:async(...args)=>writes.push(args),onAddClient:async()=>{throw Error('unexpected create')},onKarbonSetup:k=>setup.push(k)};
const preview={clientId:'client1',title:'Synthetic work',writable:true,setupAllowed:true,clientName:'Synthetic',clientCode:'TEST01',clientMatch:'matched',templatePolicy:{mode:'mandatory',work_type:'Bookkeeping',template_id:'tpl1'},mappedTasks:[]};
const render=(p,values={},extras={})=>{index=0;overrides=values;state={};return walk(scope.modal({...props,...extras,karbonPreview:p}));};
const button=(nodes,t)=>nodes.find(n=>n.type==='button'&&text(n)===t);
(async()=>{
 let nodes=render(preview);
 assert.equal(button(nodes,'Custom').props.disabled,true);
 const selector=nodes.find(n=>n.type==='SearchableSelect'&&n.props.placeholder==='Search templates...');
 assert.equal(selector.props.value,'tpl1');assert.equal(selector.props.options.length,1);
 assert.ok(nodes.some(n=>text(n)==='Bank reconciliation'));
 let selected={7:['sub1'],9:{sub1:'Reviewer'},10:{sub1:'Bookkeeping'}};
 nodes=render(preview,selected);
 assert.ok(button(nodes,'Set up bank accounts'));
 button(nodes,'Set up bank accounts').props.onClick();assert.deepEqual(setup,['bank']);
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(writes.length,0);assert.ok(Object.values(state).some(x=>typeof x==='string'&&x.includes('Select a bank account')));
 nodes=render(preview,{...selected,8:{sub1:'account1'}},{bankAccounts:[{id:'account1',client_id:'client1',name:'Test bank'}]});
 assert.ok(button(nodes,'Add another bank account'));
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(writes.length,1);assert.equal(writes[0][0][0].source_template_task_id,'sub1');assert.equal(writes[0][0][0].bank_account_id,'account1');
 nodes=render(preview,{5:'custom',15:'Reviewer',16:'Bookkeeping'});await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(writes.length,1);
 nodes=render({...preview,templatePolicy:{...preview.templatePolicy,mode:'blocked',reason:'Mapped template unavailable'}});assert.ok(!button(nodes,'Add & Start'));
 nodes=render({...preview,templatePolicy:{...preview.templatePolicy,mode:'suggested'}});assert.equal(button(nodes,'Custom').props.disabled,false);
 const cleanupTask={id:'clean1',name:'Cleanup review',requires_bank_account:false,role:'Reviewer',task_type:'Bookkeeping',period_types:[]};
 const cleanup={id:'tpl2',name:'Bookkeeping Cleanup',field:'Accounting',tasks:[cleanupTask]};
 const unrelated={id:'tpl3',name:'Unmapped',field:'Accounting',tasks:[cleanupTask]};
 const choices={...preview,templatePolicy:{mode:'mandatory',work_type:'Bookkeeping',template_id:null,template_ids:['tpl1','tpl2']}};
 nodes=render(choices,{}, {templates:[t1,cleanup,unrelated]});
 const multiSelector=nodes.find(n=>n.type==='SearchableSelect'&&n.props.placeholder==='Search templates...');
 assert.equal(multiSelector.props.value,'');assert.equal(multiSelector.props.options.map(t=>t.id).join(','),'tpl1,tpl2');
 assert.equal(button(nodes,'Custom').props.disabled,true);
 nodes=render(choices,{6:'tpl2',7:['clean1'],9:{clean1:'Reviewer'},10:{clean1:'Bookkeeping'}},{templates:[t1,cleanup,unrelated]});
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(writes.length,2);assert.equal(writes[1][0][0].source_template_task_id,'clean1');
 nodes=render(choices,{6:'tpl3',7:['clean1'],9:{clean1:'Reviewer'},10:{clean1:'Bookkeeping'}},{templates:[t1,cleanup,unrelated]});
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});assert.equal(writes.length,2);
 nodes=render({...choices,templatePolicy:{...choices.templatePolicy,mode:'suggested'}},{},{templates:[t1,cleanup,unrelated]});
 assert.equal(button(nodes,'Custom').props.disabled,false);
 assert.equal(nodes.find(n=>n.type==='SearchableSelect'&&n.props.placeholder==='Search templates...').props.options.map(t=>t.id).join(','),'tpl1,tpl2');
 // Actual settings form: tick a second mapped template, save one rule, and reject empty choices.
 index=0;overrides={0:[{work_type:'Bookkeeping',mode:'mandatory',template_ids:['tpl1']}],1:true,2:1,3:'revision',6:['Bookkeeping']};state={};
 nodes=walk(scope.rules({templates:[t1,cleanup,unrelated]}));
 let option=nodes.find(n=>n.type==='label'&&text(n).includes('Bookkeeping Cleanup'));
 const checkbox=walk(option).find(n=>n.type==='input');assert.equal(checkbox.props.checked,false);checkbox.props.onChange();
 const next=state[0](overrides[0]);assert.equal(next[0].template_ids.join(','),'tpl1,tpl2');
 index=0;overrides={...overrides,0:next};state={};
 nodes=walk(scope.rules({templates:[t1,cleanup,unrelated]}));
 assert.ok(nodes.some(n=>text(n)==='2 templates selected'));
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(scope.saved.rules.length,1);assert.equal(scope.saved.rules[0].template_ids.join(','),'tpl1,tpl2');
 index=0;overrides={...overrides,0:[{work_type:'Bookkeeping',mode:'mandatory',template_ids:[]}]};
 nodes=walk(scope.rules({templates:[t1,cleanup,unrelated]}));assert.ok(button(nodes,'Save mappings').props.disabled);
 nodes=render(null);assert.equal(button(nodes,'Custom').props.disabled,false);assert.equal(nodes.find(n=>n.type==='SearchableSelect'&&n.props.placeholder==='Search templates...').props.options.length,2);
 const missing={...preview,clientId:'',writable:false,clientMatch:'not_found',clientName:'New synthetic client',clientCode:'NEW01'};
 nodes=render(missing);assert.ok(button(nodes,'Set up client'));assert.ok(!button(nodes,'Add & Start'));button(nodes,'Set up client').props.onClick();assert.deepEqual(setup,['bank','client']);
 nodes=render({...missing,setupAllowed:false});assert.ok(!button(nodes,'Set up client'));
 index=0;overrides={};nodes=walk(scope.clients({clients:[],tasks:[],bankAccounts:[],karbonSetup:{kind:'client',code:'NEW01',name:'New synthetic client'}}));
 assert.equal(nodes.find(n=>n.type==='input'&&n.props.placeholder==='New client name').props.value,'New synthetic client');assert.equal(nodes.find(n=>n.type==='input'&&n.props.placeholder==='Client code').props.value,'NEW01');
 index=0;nodes=walk(scope.clients({clients:props.clients,tasks:[],bankAccounts:[],karbonSetup:{kind:'bank',code:'TEST01'}}));assert.equal(nodes.find(n=>n.type==='ClientRow').props.initialExpanded,true);
 index=0;nodes=walk(scope.clients({clients:props.clients,tasks:[],bankAccounts:[]}));assert.equal(nodes.find(n=>n.type==='input'&&n.props.placeholder==='Client code').props.value,'');assert.equal(nodes.find(n=>n.type==='ClientRow').props.initialExpanded,false);
 console.log('PASS: mandatory/suggested template selection, guarded submissions, bank and client setup prompts, existing Clients workflow and normal form isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
