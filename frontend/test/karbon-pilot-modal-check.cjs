// Isolated component test using the actual NewTaskModal function and a minimal
// synthetic JSX tree. No React runtime or live API is required.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
let ts;try{ts=require('typescript')}catch{ts=require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript')}
const source=fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const ast=ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
const component=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='NewTaskModal');
assert.ok(component);
const {outputText}=ts.transpileModule(component.getText(ast),{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020},fileName:'modal.jsx'});
const ctx=vm.createContext({React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},useState:init=>[typeof init==='function'?init():init,()=>{}],useEffect:()=>{},Date,X:'X',SearchableSelect:'SearchableSelect',taskNamePlaceholder:()=>'',isAdminRole:()=>false,BUILTIN_HELPING_TASK_TYPE:'Helping'});
vm.runInContext(outputText+'\nthis.modal=NewTaskModal;',ctx);
function walk(n){return n&&typeof n==='object'?[n,...(Array.isArray(n)?n:n.children||[]).flatMap(walk)]:[];}
function text(n){return typeof n==='string'?n:Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):'';}
(async()=>{
 let writes=0;const props={clients:[{id:'client1',code:'TEST01',name:'Synthetic'}],templates:[],members:[],bankAccounts:[],roles:[],taskTypes:[],currentUser:{id:'member1',name:'Synthetic',role:'staff'},onClose:()=>{},onCreate:async()=>writes++,onAddClient:async()=>writes++};
 const preview=ctx.modal({...props,karbonPreview:{clientId:'client1',title:'Synthetic work'}}),nodes=walk(preview);
 assert.equal(nodes.find(n=>n.type==='SearchableSelect').props.value,'client1');
 assert.ok(nodes.some(n=>n.type==='input'&&n.props.value==='Synthetic work'));
 assert.ok(!nodes.some(n=>n.type==='button'&&/Add & Start|Add to dashboard/.test(text(n))));
 await nodes.find(n=>n.type==='form').props.onSubmit({preventDefault(){}},true);
 assert.equal(writes,0);
 const normal=walk(ctx.modal(props));
 assert.equal(normal.find(n=>n.type==='SearchableSelect').props.value,'');
 assert.ok(normal.some(n=>n.type==='button'&&text(n)==='Add & Start'));
 assert.ok(normal.some(n=>n.type==='button'&&text(n)==='Add to dashboard'));
 console.log('PASS: actual modal prefill, no preview submission, normal create/start controls preserved (synthetic JSX)');
})().catch(e=>{console.error(e);process.exitCode=1});
