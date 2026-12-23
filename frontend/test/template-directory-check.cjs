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
let ix=0, ri=0, values={}, writes={}, refSlots=[];
const scope=vm.createContext({
  React:{createElement:(type,props,...children)=>({type,props:props||{},children}),Fragment:'fragment'},
  useState:init=>{const i=ix++;return [Object.hasOwn(values,i)?values[i]:typeof init==='function'?init():init,x=>writes[i]=x]},
  useMemo:f=>f(),useEffect:f=>f(),useLayoutEffect:f=>f(),useRef:init=>refSlots[ri++] || {current:init},
  TemplateEditor:'TemplateEditor',TemplateTaskEditor:'TemplateTaskEditor',WorkPeriodTypePicker:'WorkPeriodTypePicker',
  Plus:'Plus',Search:'Search',ChevronDown:'ChevronDown',ChevronUp:'ChevronUp',ChevronLeft:'ChevronLeft',ChevronRight:'ChevronRight',ListTree:'ListTree',Edit3:'Edit3',Trash2:'Trash2',
  TEMPLATE_CATEGORY_OPTIONS:['Tax','Payroll'],taskNamePlaceholder:()=> 'Task name',
});
const code=transformSync(find('Templates')+'\n'+find('TemplateEditor').replace('function TemplateEditor(','function EditorUnderTest(')+'\n'+find('TemplateTaskEditor').replace('function TemplateTaskEditor(','function TaskEditorUnderTest('),{loader:'jsx',format:'cjs'}).code;
vm.runInContext(code+'\nthis.directory=Templates;this.editor=EditorUnderTest;this.taskEditor=TaskEditorUnderTest;',scope);
const tax={id:'t',name:'Tax returns',field:'Income Tax',category:'Tax',tasks:[{id:'one',name:'Prepare',role:'Preparer',task_type:'Tax',requires_bank_account:true,period_types:['yearly'],period_required:true,tracks_number_label:'Returns'},{id:'two',name:'Review'}]};
const pay={id:'p',name:'Payroll',field:'Payroll',category:'Payroll',tasks:[]};
const admin={id:'a',name:'Client Admin',field:'CLIENT ADMIN',category:'',tasks:[]};
const calls=[];
const props={templates:[tax,pay,admin], roles:[],taskTypes:[],trackedMetrics:[],onAddTemplate:async(...args)=>calls.push(['create',...args]),onAddTask:async(...args)=>calls.push(['add',...args]),onRenameTemplate:async(...args)=>calls.push(['rename',...args]),onDeleteTemplate:(...args)=>calls.push(['delete',...args]),onUpdateTask:()=>{},onDeleteTask:()=>{},onMoveTask:()=>{}};
const render=(fn,p,v={},refs=[])=>{ix=0;ri=0;values=v;writes={};refSlots=refs;return nodes(fn(p));};
const editors=n=>n.filter(x=>x.type==='TemplateEditor');
const visible=n=>n.filter(x=>x.type==='tr'&&x.props.className==='cb-template-summary').map(x=>x.props.key);
const hasButton=(n,txt)=>n.some(x=>x.type==='button'&&text(x).trim()===txt);
(async()=>{
 let view=render(scope.directory,{...props,isAdmin:true});
 assert.deepEqual(visible(view),['a','p','t']);assert(hasButton(view,'New template'));
 assert.deepEqual(visible(render(scope.directory,props,{6:'desc'})),['t','p','a']);
 view=render(scope.directory,props,{4:'income tax'});assert.deepEqual(visible(view),['t']);assert.equal(editors(view).length,0,'directory does not mount unopened editors');
 assert.deepEqual(visible(render(scope.directory,props,{5:'category:Payroll'})),['p']);
 assert.deepEqual(visible(render(scope.directory,props,{5:'fallback'})),['a']);
 assert.deepEqual(visible(render(scope.directory,props,{4:'not found'})),[]);
 view=render(scope.directory,{...props,isAdmin:false},{0:true});
 assert(!hasButton(view,'New template'));assert(!view.some(x=>x.type==='form'));
 view=render(scope.directory,{...props,isAdmin:true},{0:true,1:' Field ',2:' Name ',3:'Tax'});
 await view.find(x=>x.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(JSON.stringify(calls.at(-1)),JSON.stringify(['create','Field','Name','Tax']));
 // Open a template without discarding directory filters, then restore scroll/focus.
 const scroller={scrollTop:420}, title={focused:false,focus(){this.focused=true}}, trigger={isConnected:true,focused:false,focus(){this.focused=true}};
 const refs=[{current:{closest:()=>scroller,querySelector:()=>title}},{current:0},{current:null},{current:''}];
 view=render(scope.directory,{...props,isAdmin:true},{4:'income tax',5:'category:Tax'},refs);
 view.find(x=>x.props?.['aria-label']==='View tasks for Tax returns').props.onClick({stopPropagation(){},currentTarget:trigger});
 assert.equal(writes[7],'t');assert.equal(writes[8]([]).join(','),'t');assert.equal(refs[1].current,420);
 view=render(scope.directory,{...props,isAdmin:true},{4:'income tax',5:'category:Tax',7:'t',8:['t','p']},refs);
 assert.equal(view.find(x=>x.props?.className==='cb-template-directory').props.hidden,true);
 assert.equal(editors(view).filter(x=>x.props.active).length,1);
 assert.equal(editors(view).find(x=>x.props.active).props.template.id,'t');
 assert.equal(scroller.scrollTop,0);assert.equal(title.focused,true);
 editors(view).find(x=>x.props.active).props.onBack();assert.equal(writes[7],'');
 view=render(scope.directory,{...props,isAdmin:true},{4:'income tax',5:'category:Tax',7:'',8:['t','p']},refs);
 assert.equal(view.find(x=>x.props?.className==='cb-template-directory').props.hidden,false);
 assert.deepEqual(visible(view),['t']);assert.equal(editors(view).length,2,'opened editors retained for unsaved drafts');
 assert(editors(view).every(x=>!x.props.active));assert.equal(scroller.scrollTop,420);assert.equal(trigger.focused,true);
 view=render(scope.directory,props,{7:'t',8:['t']});
 assert.equal(editors(view)[0].props.isAdmin,undefined);
 view=render(scope.directory,{...props,templates:[pay,admin]},{7:'t',8:['t']});
 assert.equal(view.find(x=>x.props?.className==='cb-template-directory').props.hidden,false);assert.equal(writes[7],'');
 const detail={...props,template:tax,active:true,onBack:()=>calls.push(['back'])};
 function assertOptionsAligned(view) {
   const optionRow=view.find(x=>x.props?.className==='cb-tmpl-task-options');
   const groups=optionRow.children.filter(x=>x && typeof x==='object');
   assert.equal(groups[0].props.className,'cb-template-task-checks');
   assert.equal(nodes(groups[0]).filter(x=>x.type==='input'&&x.props.type==='checkbox').length,2);
   assert.equal(groups[1].props.className,'cb-template-task-option-field');
   assert(nodes(groups[1]).some(x=>x.type==='WorkPeriodTypePicker'));
   assert.equal(groups[2].props.className,'cb-template-task-option-field');
   assert(nodes(groups[2]).some(x=>x.type==='select'&&x.props.className.includes('cb-tmpl-task-tracks-input')));
 }
 assertOptionsAligned(render(scope.taskEditor,{...detail,task:tax.tasks[0]}));
 view=render(scope.editor,{...detail,isAdmin:true});
 assert.equal(view.filter(x=>x.type==='TemplateTaskEditor').length,2);
 const taskEditors=view.filter(x=>x.type==='TemplateTaskEditor');
 assert.equal(taskEditors[0].props.task,tax.tasks[0]);
 assert.equal(taskEditors[0].props.canMoveUp,false);assert.equal(taskEditors[0].props.canMoveDown,true);
 assert.equal(taskEditors[1].props.canMoveUp,true);assert.equal(taskEditors[1].props.canMoveDown,false);
 assert.equal(taskEditors[0].props.onUpdateTask,props.onUpdateTask);
 assert.equal(taskEditors[0].props.onDeleteTask,props.onDeleteTask);
 assert.equal(taskEditors[0].props.onMoveTask,props.onMoveTask);
 assert(hasButton(view,'Add task'));assert(hasButton(view,'Edit details'));
 view.find(x=>x.props?.['aria-label']==='Delete template').props.onClick();assert.deepEqual(calls.at(-1),['delete','t']);
 view=render(scope.editor,{...detail,isAdmin:false},{0:true,5:true});
 assert(!view.some(x=>x.type==='TemplateTaskEditor'||x.type==='form'));
 assert(!view.some(x=>x.props?.['aria-label']==='Delete template'));assert(!hasButton(view,'Edit details'));
 assert(view.some(x=>text(x)==='Needs a bank account'));assert(view.some(x=>text(x)==='Period required at completion'));
 view=render(scope.editor,{...detail,template:pay,isAdmin:true});
 assert(!view.some(x=>x.type==='small'));assert(!view.some(x=>x.type==='TemplateTaskEditor'));
 view=render(scope.editor,{...detail,template:admin,isAdmin:true});
 assert(!view.some(x=>x.type==='small'));assert(view.some(x=>text(x)==='Use task types'));
 view=render(scope.editor,{...detail,isAdmin:true,active:false});
 assert(view.find(x=>x.type==='section').props.hidden);assert.equal(view.filter(x=>x.type==='TemplateTaskEditor').length,2);assert(view.filter(x=>x.type==='TemplateTaskEditor').every(x=>!x.props.active));
 view=render(scope.editor,{...detail,isAdmin:true},{0:true,1:' Revised field ',2:' Revised name ',3:'Payroll'});
 await view.find(x=>x.type==='button'&&text(x).trim()==='Save').props.onClick();
 assert.deepEqual(calls.at(-1),['rename','t','Revised field','Revised name','Payroll']);
 view=render(scope.editor,{...detail,isAdmin:true},{5:true,6:' New task ',7:' Reviewer ',8:' Tax ',9:true,10:['yearly'],11:true,13:' Returns '});
 assertOptionsAligned(view);
 await view.find(x=>x.type==='form').props.onSubmit({preventDefault(){}});
 assert.equal(JSON.stringify(calls.at(-1)),JSON.stringify(['add','t',{name:'New task',role:'Reviewer',task_type:'Tax',requires_bank_account:true,needs_pay_period:false,period_types:['yearly'],period_required:true,tracks_number_label:'Returns'}]));
 console.log('PASS: template sorting, category/name/field filters, dedicated view, preserved filters/scroll and editor state, read-only/admin permissions, unchanged create/rename/add/remove/move callbacks and task settings');
})().catch(e=>{console.error(e);process.exitCode=1});
