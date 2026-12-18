import {useEffect,useRef,useState} from 'react';
import {Calendar,ChevronDown,ChevronLeft,ChevronRight} from 'lucide-react';
import {mondayOf,shiftDay} from './workweekDates.js';

// The trigger stays mounted at a fixed width as the selected view changes.
export default function PlannerDropdown({label,children,className='',disabled=false,tour=false}){
  const [open,setOpen]=useState(false);const ref=useRef(null),trigger=useRef(null);
  useEffect(()=>{if(!open)return;const outside=e=>{if(!ref.current?.contains(e.target))setOpen(false);};const key=e=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);};},[open]);
  useEffect(()=>{if(disabled)setOpen(false);},[disabled]);
  const close=()=>{setOpen(false);trigger.current?.focus({preventScroll:true});};
  return <div className={'ww-dropdown '+className} ref={ref} {...(tour?{'data-tour-calendar-switch':''}:{})}><button ref={trigger} type="button" className="cb-btn ww-dropdown-trigger" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(v=>!v)}>{label}<ChevronDown size={13}/></button>{open&&<div className="ww-dropdown-menu">{children(close)}</div>}</div>;
}
// Identical date navigation in My week, Work Radar and Plan Studio.
const dateLabel=(day,options)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
export function PlannerWeekNavigation({week,today,onNavigate}){
  const current=mondayOf(today),next=shiftDay(current,7),last=shiftDay(week,6);
  const range=week.slice(0,7)===last.slice(0,7)?Number(week.slice(-2))+'–'+dateLabel(last,{day:'numeric',month:'short',year:'numeric'}):dateLabel(week,{day:'numeric',month:'short',...(week.slice(0,4)!==last.slice(0,4)?{year:'numeric'}:{})})+' – '+dateLabel(last,{day:'numeric',month:'short',year:'numeric'});
  const relativeRange=week.slice(0,7)===last.slice(0,7)?Number(week.slice(-2))+'–'+dateLabel(last,{day:'numeric',month:'short'}):dateLabel(week,{day:'numeric',month:'short'})+' – '+dateLabel(last,{day:'numeric',month:'short'});
  const display=week===current?'This week · '+relativeRange:week===next?'Next week · '+relativeRange:range;
  return <div className="ww-week-nav" aria-label="Week date navigation">
    <button type="button" className="cb-btn ww-date-arrow" aria-label="Previous week" onClick={()=>onNavigate(shiftDay(week,-7))}><ChevronLeft size={16}/></button>
    <PlannerDropdown className="ww-date-dropdown" label={<span className="ww-date-text" title={range}>{display}</span>}>{close=><><button type="button" className="ww-menu-choice" onClick={()=>{onNavigate(current);close();}}>This week{week===current&&<span>✓</span>}</button><button type="button" className="ww-menu-choice" onClick={()=>{onNavigate(next);close();}}>Next week{week===next&&<span>✓</span>}</button></>}</PlannerDropdown>
    <button type="button" className="cb-btn ww-date-arrow" aria-label="Next week" onClick={()=>onNavigate(shiftDay(week,7))}><ChevronRight size={16}/></button>
    <button type="button" className="cb-btn" onClick={()=>onNavigate(current)}><Calendar size={14}/>Today</button>
  </div>;
}
