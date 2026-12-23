// Exercise the actual directory and editor renderings with synthetic data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {transformSync} = require('esbuild');
let ts; try { ts = require('typescript'); } catch { ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript'); }
const source = fs.readFileSync(path.join(__dirname,'../src/App.jsx'),'utf8');
const ast = ts.createSourceFile('App.jsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JSX);
assert.equal(ast.parseDiagnostics.length,0);
function find(name) {
  let result;
  function walk(n) { if(ts.isFunctionDeclaration(n)&&n.name?.text===name) result=n; else ts.forEachChild(n,walk); }
  walk(ast); assert.ok(result,name);return result.getText(ast);
}
function nodes(n) { return n && typeof n === 'object' ? [n,...(Array.isArray(n)?n:n.children||[]).flatMap(nodes)] : []; }
function text(n) { return typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(text).join(' '):n?.children?text(n.children):''; }
let ix=0, values={}, writes={};
const scope=vm.createContext({
  React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},
  useState:init=>{const i=ix++;return [Object.hasOwn(values,i)?values[i]:typeof init==='function'?init():init,x=>writes[i]=x]},
  useMemo:f=>f(),
  TemplateEditor:'TemplateEditor',TemplateTaskEditor:'TemplateTaskEditor',WorkPeriodTypePicker:'WorkPeriodTypePicker',
  Plus:'Plus',Search:'Search',ChevronDown:'ChevronDown',ChevronUp:'ChevronUp',ListTree:'ListTree',Edit3:'Edit3',Trash2:'Trash2',
  TEMPLATE_CATEGORY_OPTIONS:['Tax','Payroll'],taskNamePlaceholder:()=> 'Task name',
});
const code=transformSync(find('Templates')+'\n'+find('TemplateEditor').replace('function TemplateEditor(','function EditorUnderTest('),{loader:'jsx',format:'cjs'}).code;
vm.runInContext(code+'\nthis.directory=Templates;this.editor=EditorUnderTest;',scope);
const tax={id:'t',name:'Tax returns',field:'Income Tax',category:'Tax',tasks:[{id:'one',name:'Prepare',role:'Preparer',task_type:'Tax',requires_bank_account:true,period_types:['yearly'],period_required:true,tracks_number_label:'Returns'},{id:'two',name:'Review'}]};
const pay={id:'p',name:'Payroll',field:'Payroll',category:'Payroll',tasks:[]};
const admin={id:'a',name:'Client Admin',field:'CLIENT ADMIN',category:'',tasks:[]};
const calls=[];
const props={templates:[tax,pay,admin], roles:[],taskTypes:[],trackedMetrics:[],onAddTemplate:async(...args)=>calls.push(['create',...args]),onAddTask:async(...args)=>calls.push(['add',...args]),onRenameTemplate:async(...args)=>calls.push(['rename',...args]),onDeleteTemplate:(...args)=>calls.push(['delete',...args]),onUpdateTask:()=>{},onDeleteTask:()=>{},onMoveTask:()=>{}};
const render=(fn,p,v={})=>{ix=0;values=v;writes={};return nodes(fn(p));};
const editors=n=>n.filter(x=>x.type==='TemplateEditor');
const visible=n=>editors(n).filter(x=>x.props.visible).map(x=>x.props.template.id);
const hasButton=(n,txt)=>n.some(x=>x.type==='button'&&text(x).trim()===txt);
(async()=>{
 let view=render(scope.directory,{...props,isAdmin:true});
 assert.deepEqual(visible(view),['a','p','t']);assert(hasButton(view,'New template'));
 assert.deepEqual(visible(render(scope.directory,props,{6:'desc'})),['t','p','a']);
 view=render(scope.directory,props,{4:'income tax'});assert.deepEqual(visible(view),['t']);assert.equal(editors(view).length,3,'filter keeps editor state mounted');
 assert.deepEqual(visible(render(scope.directory,props,{5:'category:Payroll'})),['p']);
 assert.deepEqual(visible(render(scope.directory,props,{5:'fallback'})),['a']);
 assert.deepEqual(visible(render(scope.directory,props,{4:'not found'})),[]);
 view=render(scope.directory,{...props,isAdmin:false},{0:true});
 assert(!hasButton(view,'New template'));assert(!view.some(x=>x.type==='form'));
 view=render(scope.directory,{...props,isAdmin:true},{0:true,1:' Field ',2:' Name ',3:'Tax'});
 await view.find(x=>x.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(JSON.stringify(calls.at(-1)),JSON.stringify(['create','Field','Name','Tax']));
 const detail={...props,template:tax,visible:true};
 view=render(scope.editor,{...detail,isAdmin:true},{5:true});
 assert.equal(view.filter(x=>x.type==='TemplateTaskEditor').length,2);
 const taskEditors=view.filter(x=>x.type==='TemplateTaskEditor');
 assert.equal(taskEditors[0].props.task,tax.tasks[0]);
 assert.equal(taskEditors[0].props.canMoveUp,false);assert.equal(taskEditors[0].props.canMoveDown,true);
 assert.equal(taskEditors[1].props.canMoveUp,true);assert.equal(taskEditors[1].props.canMoveDown,false);
 assert.equal(taskEditors[0].props.onUpdateTask,props.onUpdateTask);
 assert.equal(taskEditors[0].props.onDeleteTask,props.onDeleteTask);
 assert.equal(taskEditors[0].props.onMoveTask,props.onMoveTask);
 assert(hasButton(view,'Add task'));assert(view.some(x=>x.props?.['aria-label']==='Edit template Tax returns'));
 view.find(x=>x.props?.['aria-label']==='Delete template').props.onClick();assert.deepEqual(calls.at(-1),['delete','t']);
 view=render(scope.editor,{...detail,isAdmin:false},{0:true,5:true,6:true});
 assert(!view.some(x=>x.type==='TemplateTaskEditor'||x.type==='form'));
 assert(!view.some(x=>x.props?.['aria-label']==='Delete template'||x.props?.['aria-label']==='Edit template Tax returns'));
 assert(view.some(x=>text(x)==='Needs a bank account'));assert(view.some(x=>text(x)==='Period required at completion'));
 view=render(scope.editor,{...detail,template:pay,isAdmin:true});
 assert(!view.some(x=>x.type==='small'));assert(!view.some(x=>x.type==='TemplateTaskEditor'));
 view=render(scope.editor,{...detail,template:admin,isAdmin:true});
 assert(!view.some(x=>x.type==='small'));assert(view.some(x=>text(x)==='Use task types'));
 view=render(scope.editor,{...detail,isAdmin:true,visible:false},{5:true});
 assert(view.filter(x=>x.type==='tr').every(x=>x.props.hidden));assert.equal(view.filter(x=>x.type==='TemplateTaskEditor').length,2);
 view=render(scope.editor,{...detail,isAdmin:true},{0:true,1:' Revised field ',2:' Revised name ',3:'Payroll'});
 await view.find(x=>x.type==='button'&&text(x).trim()==='Save').props.onClick();
 assert.deepEqual(calls.at(-1),['rename','t','Revised field','Revised name','Payroll']);
 view=render(scope.editor,{...detail,isAdmin:true},{5:true,6:true,7:' New task ',8:' Reviewer ',9:' Tax ',10:true,11:['yearly'],12:true,14:' Returns '});
 await view.find(x=>x.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(JSON.stringify(calls.at(-1)),JSON.stringify(['add','t',{name:'New task',role:'Reviewer',task_type:'Tax',requires_bank_account:true,needs_pay_period:false,period_types:['yearly'],period_required:true,tracks_number_label:'Returns'}]));
 console.log('PASS: template sorting, category/name/field filters, retained editor state, read-only/admin permissions, unchanged create/rename/add/remove/move callbacks and task settings');
})().catch(e=>{console.error(e);process.exitCode=1});
