import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {CircleHelp} from 'lucide-react';
import './plannerTour.css';

export function plannerTourSteps({karbonEnabled=false,plannedView=false}={}) {
  return [
    {target:'.ww-week-tabs',title:'Plan your work',body:'Use This week and Next week to organise your workload. Today returns you to the current week.'},
    ...(!plannedView?[{target:'.ww-available .ww-lane-heading',title:'Available work',body:'Unplanned tasks appear here. Drag a task or work group into a working day, or select tasks and use the Move controls.'},{target:'.ww-calendar .ww-lane-heading',title:'Your working days',body:'Move unstarted work between eligible days. Work planned for today appears in your Dashboard To-Do. Moving work does not change its deadline.'}]:[]),
    {target:'.ww-week-tabs',title:'Planned and missed work',body:'Planned work shows outstanding dated tasks, including missed work. Reschedule outstanding tasks to an eligible day; past days cannot receive new work.'},
    {target:'.ww-search',title:'Find your tasks',body:'Search by client or task name. Expand a client or work group to see its individual tasks.'},
    {target:'[data-tour-new-task]',title:'Create a task',body:'New task opens the usual task form with Plan for later selected. Leave it selected to add the task to Available work.'},
    ...(karbonEnabled?[{target:'[data-tour-karbon-tab]',title:'Work from Karbon',body:'Open Karbon work to see your assigned work items. Use Take a tour there for a guided walkthrough of importing, planning and your permitted actions.'}]:[]),
  ];
}
export function karbonTourSteps({allowStatus=false,allowClose=false}={}) {
  return [
    {target:'.kw-header',title:'Your assigned Karbon work',body:'Search by client or task. Sync now retrieves updated work from Karbon when you need it.'},
    {target:'.kw-status',title:'Find priority work',body:'Use the status cards and filters to narrow your work. Overdue items are highlighted in red.'},
    {target:'.kw-filter-row',title:'Narrow your list',body:'Filter by deadline, work type or start date. Clear filters to see the full list again.'},
    {target:'.kw-planning-controls',title:'Plan selected work',body:'Select up to 10 work items, choose Available work or a date, then select Plan selected work.'},
    {target:'.kw-planning-controls',title:'Templates and periods',body:'During import, choose the template tasks you need. Mandatory mappings apply automatically. Select bank accounts when required; use Select later for periods that can be entered at completion.'},
    {target:'.kw-secondary-toolbar',title:'Return work if needed',body:'Include imported or linked work to find previously imported items. Return to Karbon removes the entire imported group only if its tasks have no protected activity or recorded time. You can also return eligible groups directly from Planner.'},
    ...(allowStatus?[{target:'.kw-action-mode',title:'Update Karbon status',body:'Use individual status dropdowns or Bulk status / close to update selected items. Bulk updates offer statuses shared by all selected work types; review the confirmation before applying.'}]:[]),
    ...(allowClose?[{target:'.kw-header',title:'Complete Karbon work',body:'Where available, Submit & Close completes linked Karbon work subject to its completion requirements. Complete required tasks and enter required periods first.'}]:[]),
  ];
}

export default function PlannerTour({steps,scope,label='Take a tour',disabled=false}) {
  const [active,setActive]=useState(false),[index,setIndex]=useState(0),[rect,setRect]=useState(null);
  const [runSteps,setRunSteps]=useState([]);
  const dialog=useRef(null),button=useRef(null),panel=useRef(null);
  const step=runSteps[index];
  function start(){const root=button.current?.closest(scope);if(!root)return;const available=steps.filter(s=>root.querySelector(s.target));if(!available.length)return;setRunSteps(available);setIndex(0);setActive(true);}
  function finish(){setActive(false);setRect(null);}
  useLayoutEffect(()=>{const el=dialog.current;if(active&&el&&!el.open)el.showModal();if(!active&&el?.open){el.close();button.current?.focus({preventScroll:true});}},[active]);
  // If permission or view changes, end the tour rather than displaying obsolete instructions.
  useEffect(()=>{if(active&&runSteps.some(s=>!steps.some(x=>x.title===s.title)))finish();},[active,runSteps,steps]);
  useLayoutEffect(()=>{
    if(!active||!step)return;
    const root=button.current?.closest(scope),target=root?.querySelector(step.target);
    if(!target){setRect(null);return;}
    // Only measure; never click controls or alter the employee's selections or scroll position.
    const measure=()=>{const r=target.getBoundingClientRect();const left=Math.max(4,r.left-5),top=Math.max(4,r.top-5),right=Math.min(window.innerWidth-4,r.right+5),bottom=Math.min(window.innerHeight-4,r.bottom+5);setRect(right>left&&bottom>top?{left,top,width:right-left,height:bottom-top}:null);};
    measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;observer?.observe(target);return()=>{window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);observer?.disconnect();};
  },[active,step,scope]);
  return <><button ref={button} type="button" className="cb-btn cb-btn-sm pt-launch" disabled={disabled} onClick={start}><CircleHelp size={15}/>{label}</button><dialog ref={dialog} className="pt-dialog" aria-label="Guided tour" onCancel={e=>{e.preventDefault();finish();}}>{active&&step&&<><div aria-hidden="true" className="pt-shade"/>{rect&&<div aria-hidden="true" className="pt-spot" style={rect}/>}<section ref={panel} className={`pt-panel ${rect&&rect.top>window.innerHeight/2?'pt-top':'pt-bottom'}`}><div className="pt-meta"><span>Guided tour</span><span>{index+1} of {runSteps.length}</span></div><div className="pt-progress" aria-hidden="true"><span style={{width:`${(index+1)/runSteps.length*100}%`}}/></div><div aria-live="polite"><h2>{step.title}</h2><p>{step.body}</p></div><div className="pt-actions"><button type="button" className="cb-btn" onClick={finish}>Skip tour</button><span/><button type="button" className="cb-btn" disabled={!index} onClick={()=>setIndex(i=>i-1)}>Back</button><button type="button" className="cb-btn cb-btn-primary" onClick={()=>index===runSteps.length-1?finish():setIndex(i=>i+1)}>{index===runSteps.length-1?'Finish':'Next'}</button></div></section></>}</dialog></>;
}
