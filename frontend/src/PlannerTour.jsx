import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {placeTourPanel} from './plannerTourPosition.js';
import './plannerTour.css';

export function plannerTourSteps({karbonEnabled=false,plannedView=false}={}) {
  return [
    {target:'.ww-week-tabs',title:'Plan your work',body:'Use This week and Next week to organise your workload. Today returns you to the current week.'},
    ...(!plannedView?[{target:'.ww-available .ww-lane-heading',title:'Available work',body:'Unplanned tasks appear here. Drag a task or work group into a working day, or select tasks and use the Move controls.'},{target:'.ww-calendar .ww-lane-heading',title:'Your working days',body:'Move unstarted work between eligible days. Work planned for today appears in your Dashboard To-Do. Moving work does not change its deadline.'}]:[]),
    {target:'.ww-week-tabs',title:'Planned and missed work',body:'Planned work shows outstanding dated tasks, including missed work. Reschedule outstanding tasks to an eligible day; past days cannot receive new work.'},
    {target:'.ww-search',title:'Find your tasks',body:'Search by client or task name. Expand a client or work group to see its individual tasks.'},
    {target:'[data-tour-new-task]',title:'Create a task',body:'New task opens the usual task form with Plan for later selected. Leave it selected to add the task to Available work.'},
    ...(karbonEnabled?[{target:'[data-tour-karbon-tab]',title:'Work from Karbon',body:'Next opens Karbon work and continues this tour with the actions you are authorised to use. No work will be changed.'}]:[]),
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

export default function PlannerTour({active,karbonView,karbonEnabled,plannedView,info,onViewChange,onFinish}) {
  const [index,setIndex]=useState(0),[rect,setRect]=useState(null),[position,setPosition]=useState(null);
  const dialog=useRef(null),panel=useRef(null),wasActive=useRef(false);
  const plannerSteps=plannerTourSteps({karbonEnabled,plannedView});
  const pending={target:'.kw-header',title:info?.error?'Karbon work unavailable':'Opening Karbon work',body:info?.error?'Karbon work could not be loaded. You can finish the tour or go back to Planner.':'Your assigned work is loading. The tour will continue when the available controls are ready.'};
  const waiting=karbonView&&!info?.ready;
  const runSteps=karbonView?(waiting?[pending]:karbonTourSteps(info)):plannerSteps;
  const step=runSteps[Math.min(index,runSteps.length-1)];
  const last=index>=runSteps.length-1;
  function next(){if(waiting){if(info?.error)onFinish();return;}if(!last){setIndex(i=>i+1);return;}if(!karbonView&&karbonEnabled){setIndex(0);onViewChange(true);}else onFinish();}
  function back(){if(index>0)setIndex(i=>i-1);else if(karbonView){setIndex(plannerSteps.length-1);onViewChange(false);}}
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(active&&el&&!el.open){el.showModal();wasActive.current=true;}
    if(!active&&wasActive.current){wasActive.current=false;el?.close();setIndex(0);setRect(null);setPosition(null);document.querySelector('.ww-page [data-tour-launch]')?.focus({preventScroll:true});}
  },[active]);
  useEffect(()=>{if(active&&karbonView&&!karbonEnabled)onFinish();},[active,karbonView,karbonEnabled,onFinish]);
  useEffect(()=>{if(index>=runSteps.length)setIndex(Math.max(0,runSteps.length-1));},[index,runSteps.length]);
  useLayoutEffect(()=>{
    if(!active||!step)return;
    const root=dialog.current?.closest('.ww-page');
    const measure=()=>{
      const target=root?.querySelector(step.target),p=panel.current;
      if(!p)return;
      const w=window.innerWidth,h=window.innerHeight;
      const r=target?.getBoundingClientRect();
      const left=Math.max(4,(r?.left??0)-5),top=Math.max(4,(r?.top??0)-5),right=Math.min(w-4,(r?.right??0)+5),bottom=Math.min(h-4,(r?.bottom??0)+5);
      const spot=r&&r.width>0&&r.height>0&&right>left&&bottom>top?{left,top,width:right-left,height:bottom-top}:null;
      const bounds=p.getBoundingClientRect(),nextPosition=placeTourPanel(spot,bounds.width,bounds.height,w,h);
      setRect(old=>JSON.stringify(old)===JSON.stringify(spot)?old:spot);
      setPosition(old=>JSON.stringify(old)===JSON.stringify(nextPosition)?old:nextPosition);
    };
    measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    const target=root?.querySelector(step.target);if(target)observer?.observe(target);if(panel.current)observer?.observe(panel.current);
    return()=>{window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);observer?.disconnect();};
  },[active,step?.target,step?.title,karbonView,waiting]);
  const phase=karbonView?'Karbon work':'Planner';
  return <dialog ref={dialog} className="pt-dialog" aria-label="Guided tour" onCancel={e=>{e.preventDefault();onFinish();}}>{active&&step&&<><div aria-hidden="true" className="pt-shade"/>{rect&&<div aria-hidden="true" className="pt-spot" style={rect}/>}<section ref={panel} className="pt-panel" style={position?{left:position.left,top:position.top}:{visibility:'hidden'}}>{position?.arrow&&<span aria-hidden="true" className={`pt-arrow pt-arrow-${position.side}`} style={position.arrow}/>}<div className="pt-meta"><span>{phase} guided tour</span><span>{waiting?'Loading':`${Math.min(index+1,runSteps.length)} of ${runSteps.length}`}</span></div><div className="pt-progress" aria-hidden="true"><span style={{width:`${waiting?0:Math.min(index+1,runSteps.length)/runSteps.length*100}%`}}/></div><div aria-live="polite"><h2>{step.title}</h2><p>{step.body}</p></div><div className="pt-actions"><button type="button" className="cb-btn" onClick={onFinish}>Skip tour</button><span/><button type="button" className="cb-btn" disabled={!index&&!karbonView} onClick={back}>Back</button><button type="button" className="cb-btn cb-btn-primary" disabled={waiting&&!info?.error} onClick={next}>{waiting?(info?.error?'Finish':'Loading…'):last?(karbonView||!karbonEnabled?'Finish':'Continue to Karbon'):'Next'}</button></div></section></>}</dialog>;
}
