import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Calendar as CalendarIcon,ChevronDown,ChevronUp,Plus,RotateCcw,Video} from 'lucide-react';
import {api,getToken} from './api.js';
import {PlannerWeekNavigation} from './PlannerDropdown.jsx';
import {mondayOf} from './workweekDates.js';
import {CALENDAR_HOUR_HEIGHT as hourHeight,CALENDAR_WORK_START,CALENDAR_WORK_END,ALL_DAY_PREVIEW_LIMIT,calendarDayKey,calendarDate,calendarMinute,calendarClock,calendarEventRange,calendarDayEvents,calendarSegment,calendarPosition,calendarSlotMinute,calendarLayout,calendarEventTone,googleMeetHref,calendarOutsideWorkingHours} from './calendarView.js';
import './googleCalendarPage.css';

export default function GoogleCalendarPage({onConnectCalendar,onQuickMeeting,onTrackMeeting,members,currentUser,EventModal}){
  const [week,setWeek]=useState(()=>mondayOf(calendarDayKey(new Date())));
  const [showWeekends,setShowWeekends]=useState(false),[workingHours,setWorkingHours]=useState(true);
  const [now,setNow]=useState(()=>new Date());
  const [state,setState]=useState({scope:'',loading:true,connected:false,events:[],error:''});
  const [editor,setEditor]=useState(null),[draggingId,setDraggingId]=useState(null),[resizePreview,setResizePreview]=useState(null);
  const [expanded,setExpanded]=useState([]);
  const scrollRef=useRef(null),requestId=useRef(0),resizeCleanup=useRef(null),scopeRef=useRef(''),scrollAnchor=useRef(null);
  const today=calendarDayKey(now),scope=JSON.stringify([currentUser?.id,week,getToken()]);
  scopeRef.current=scope;
  const matching=state.scope===scope;
  const events=matching?state.events:[];
  const loading=!matching||state.loading;
  const connected=matching&&state.connected;
  const initialLoading=loading&&(!matching||!state.connected);
  const weekDays=useMemo(()=>Array.from({length:7},(_,i)=>{const day=calendarDate(week);day.setDate(day.getDate()+i);return day;}),[week]);
  const days=showWeekends?weekDays:weekDays.slice(0,5);
  const eventsByDay=useMemo(()=>new Map(weekDays.map(day=>[calendarDayKey(day),calendarDayEvents(events,day)])),[weekDays,events]);
  const start=workingHours?CALENDAR_WORK_START:0,end=workingHours?CALENDAR_WORK_END:1440;
  const gridHeight=(end-start)*hourHeight/60;
  const hours=Array.from({length:(end-start)/60+1},(_,i)=>start+i*60);
  const nowTop=(calendarMinute(now)-start)*hourHeight/60;
  const expandedMode=days.some(day=>expanded.includes(calendarDayKey(day)));

  const load=useCallback(async()=>{
    if(scopeRef.current!==scope)return;
    const id=++requestId.current,token=getToken();
    const valid=()=>requestId.current===id&&scopeRef.current===scope&&getToken()===token;
    setState(previous=>previous.scope===scope?{...previous,loading:true,error:''}:{scope,loading:true,connected:false,events:[],error:''});
    try{
      const rangeStart=calendarDate(week),rangeEnd=new Date(rangeStart);rangeEnd.setDate(rangeEnd.getDate()+7);
      const data=await api.getCalendarEvents(rangeStart.toISOString(),rangeEnd.toISOString());
      if(!valid())return;
      setState(previous=>({scope,loading:false,connected:!!data.connected,events:data.connected&&data.error&&previous.scope===scope?previous.events:data.connected?(data.events||[]):[],error:data.error||''}));
    }catch(err){
      if(valid())setState(previous=>({scope,loading:false,connected:previous.scope===scope&&previous.connected,events:previous.scope===scope?previous.events:[],error:err.message||'Could not load your calendar'}));
    }
  },[scope,week]);
  useEffect(()=>{load();return()=>{requestId.current++;};},[load]);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),30000);return()=>window.clearInterval(timer);},[]);
  useLayoutEffect(()=>{setExpanded([]);setEditor(null);setDraggingId(null);setResizePreview(null);resizeCleanup.current?.();return()=>resizeCleanup.current?.();},[scope]);
  useLayoutEffect(()=>{
    const el=scrollRef.current;if(!el)return;
    const old=scrollAnchor.current;
    if(!old||old.scope!==scope){
      el.scrollTop=workingHours?0:CALENDAR_WORK_START*hourHeight/60;
      scrollAnchor.current={scope,start,expanded:false,savedMinute:null};
    }else if(expandedMode&&!old.expanded){
      scrollAnchor.current={scope,start,expanded:true,savedMinute:old.start+el.scrollTop/hourHeight*60};
      el.scrollTop=0;
    }else if(!expandedMode&&old.expanded){
      el.scrollTop=Math.max(0,(old.savedMinute-start)*hourHeight/60);
      scrollAnchor.current={scope,start,expanded:false,savedMinute:null};
    }else if(old.start!==start){
      el.scrollTop=expandedMode?0:Math.max(0,(old.start+el.scrollTop/hourHeight*60-start)*hourHeight/60);
      scrollAnchor.current={...old,start};
    }
  },[scope,start,expandedMode,initialLoading]);
  const outsideIds=new Set();
  for(const day of days)for(const event of eventsByDay.get(calendarDayKey(day))||[])if(calendarOutsideWorkingHours(event,day))outsideIds.add(event.id);
  const weekendIds=new Set(weekDays.slice(5).flatMap(day=>(eventsByDay.get(calendarDayKey(day))||[]).map(event=>event.id)));
  const ready=connected&&!loading;
  function navigate(value){
    if(value!==week){setWeek(value);return;}
    const el=scrollRef.current;
    if(el){
      const minute=calendarMinute(now),focus=minute>=start&&minute<end?Math.max(start,minute-60):Math.max(start,CALENDAR_WORK_START);
      el.scrollTop=Math.max(0,(focus-start)*hourHeight/60);
    }
  }
  function toggleAllDay(day){setExpanded(previous=>previous.includes(day)?previous.filter(value=>value!==day):[...previous,day]);}
  function openCreate(date,clientY,rect){
    if(!ready)return;
    const minute=calendarSlotMinute(clientY-rect.top,start,end);
    const initialStart=new Date(date);initialStart.setHours(Math.floor(minute/60),minute%60,0,0);
    setEditor({mode:'create',initialStart});
  }
  function showError(err,fallback){if(scopeRef.current===scope)setState(previous=>({...previous,error:err.message||fallback}));}
  async function handleDrop(date,e){
    e.preventDefault();
    const id=draggingId||e.dataTransfer.getData('text/calendar-event-id');
    const ev=events.find(x=>x.id===id);
    setDraggingId(null);
    if(!ready||!ev||ev.all_day)return;
    const range=calendarEventRange(ev);if(!range)return;
    const minute=calendarSlotMinute(e.clientY-e.currentTarget.getBoundingClientRect().top,start,end);
    const newStart=new Date(date);newStart.setHours(Math.floor(minute/60),minute%60,0,0);
    const newEnd=new Date(newStart.getTime()+Math.max(15*60000,range.end-range.start));
    try{await api.updateCalendarEvent(ev.id,{start:newStart.toISOString(),end:newEnd.toISOString(),all_day:false});await load();}
    catch(err){showError(err,'Could not move the event');}
  }
  function beginResize(ev,e){
    if(!ready||e.button!==0)return;
    e.preventDefault();e.stopPropagation();resizeCleanup.current?.();
    const range=calendarEventRange(ev);if(!range)return;
    const pointerStartY=e.clientY;
    let latestEnd=range.end;
    const onMove=moveEvent=>{
      const delta=Math.round((moveEvent.clientY-pointerStartY)/hourHeight*60/15)*15;
      latestEnd=new Date(Math.max(range.start.getTime()+15*60000,range.end.getTime()+delta*60000));
      setResizePreview({id:ev.id,end:latestEnd});
    };
    const cleanup=()=>{document.removeEventListener('pointermove',onMove);document.removeEventListener('pointerup',onUp);document.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);resizeCleanup.current=null;};
    const cancel=()=>{cleanup();setResizePreview(null);};
    const onUp=async()=>{
      cancel();
      if(scopeRef.current!==scope||latestEnd.getTime()===range.end.getTime())return;
      try{await api.updateCalendarEvent(ev.id,{start:range.start.toISOString(),end:latestEnd.toISOString(),all_day:false});await load();}
      catch(err){showError(err,'Could not resize the event');}
    };
    resizeCleanup.current=cleanup;
    document.addEventListener('pointermove',onMove);document.addEventListener('pointerup',onUp);document.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);
  }
  const edit=event=>{if(ready)setEditor({mode:'edit',event});};
  const showCalendar=initialLoading||connected;
  return <div className="gc-page">
    <div className="cb-page-head gc-page-head"><div><div className="cb-page-title cb-serif">Calendar</div><div className="cb-page-sub">Your Google Calendar</div></div>
      {showCalendar&&<div className="gc-head-actions"><button className="cb-btn cb-btn-primary" disabled={!connected} onClick={onQuickMeeting}><Video size={14}/>Quick Meeting</button><button className="cb-btn cb-btn-ghost" disabled={loading} onClick={load}><RotateCcw size={14}/>Refresh</button></div>}
    </div>
    {matching&&state.error&&<div className="cb-error gc-error" role="alert">{state.error}</div>}
    {!loading&&!connected&&<div className="cb-empty"><span className="cb-empty-title">{state.error?'Calendar unavailable':'Not connected yet'}</span><br/>{state.error?'Try loading your calendar again.':'Connect your Google Calendar to use the interactive calendar.'}<div style={{marginTop:14}}>{state.error?<button className="cb-btn cb-btn-primary" onClick={load}><RotateCcw size={14}/>Retry</button>:<button className="cb-btn cb-btn-primary" onClick={onConnectCalendar}><CalendarIcon size={14}/>Connect Google Calendar</button>}</div></div>}
    {showCalendar&&<section className="gc-calendar" aria-label="Weekly Google Calendar" aria-busy={loading}>
      <div className="gc-toolbar">
        <PlannerWeekNavigation week={week} today={today} onNavigate={navigate}/>
        <div className="gc-options">
          {workingHours&&outsideIds.size>0&&<button type="button" className="gc-outside" onClick={()=>setWorkingHours(false)}>{outsideIds.size} {outsideIds.size===1?'event':'events'} outside working hours</button>}
          <label><input type="checkbox" checked={workingHours} onChange={e=>setWorkingHours(e.target.checked)}/> Working hours</label>
          <label><input type="checkbox" checked={showWeekends} onChange={e=>setShowWeekends(e.target.checked)}/> Show weekends{!showWeekends&&weekendIds.size>0?' ('+weekendIds.size+')':''}</label>
        </div>
      </div>
      <div className="gc-scroll" ref={scrollRef}>
        <div className={'gc-grid'+(expandedMode?' gc-all-expanded':'')} style={{'--gc-days':days.length,'--gc-hours':hourHeight+'px','--gc-height':gridHeight+'px'}}>
          <div className="gc-day-head gc-axis-head">Time</div>
          {days.map(day=>{const key=calendarDayKey(day);return <div key={'h'+key} className={'gc-day-head'+(key===today?' gc-today':'')}><strong>{day.toLocaleDateString('en-GB',{weekday:'short'})}</strong><span>{day.getDate()}<small>{key===today?'Today':day.toLocaleDateString('en-GB',{month:'short'})}</small></span></div>;})}
          <div className="gc-all-label">All day</div>
          {days.map(day=>{
            const key=calendarDayKey(day),all=(eventsByDay.get(key)||[]).filter(ev=>ev.all_day),open=expanded.includes(key),visible=open?all:all.slice(0,ALL_DAY_PREVIEW_LIMIT),hidden=Math.max(0,all.length-ALL_DAY_PREVIEW_LIMIT);
            return <div key={'a'+key} className={'gc-all-day'+(key===today?' gc-today':'')} onDoubleClick={e=>{if(ready&&e.target===e.currentTarget)setEditor({mode:'create',initialStart:new Date(day),initialAllDay:true});}}>
              {initialLoading?<span className="cb-skeleton-bar gc-all-skeleton"/>:visible.map(ev=><button type="button" className="gc-all-event" key={ev.id} title={ev.summary+' · All day'} disabled={!ready} onClick={()=>edit(ev)}>{ev.summary}</button>)}
              {!initialLoading&&(open||hidden>0)&&<button type="button" className="gc-more" aria-expanded={open} onClick={()=>toggleAllDay(key)}>{open?<><ChevronUp size={12}/>Show less</>:<><ChevronDown size={12}/>+ {hidden} more</>}</button>}
              {!initialLoading&&!all.length&&<button type="button" className="gc-all-add" disabled={!ready} title="Create all-day event" aria-label={'Create all-day event '+key} onClick={()=>setEditor({mode:'create',initialStart:new Date(day),initialAllDay:true})}><Plus size={13}/></button>}
            </div>;
          })}
          <div className="gc-axis">{hours.map(minute=><span key={minute} style={{top:(minute-start)*hourHeight/60}}>{calendarClock(minute)}</span>)}</div>
          {days.map(day=>{
            const key=calendarDayKey(day);
            const items=calendarLayout((eventsByDay.get(key)||[]).filter(ev=>!ev.all_day).map(event=>{
              const segment=calendarSegment(event,day,resizePreview?.id===event.id?resizePreview.end:null),position=calendarPosition(segment,start,end);
              return {event,segment,position};
            }).filter(item=>item.position));
            return <div key={'d'+key} className={'gc-day'+(key===today?' gc-today':'')} data-calendar-day={key}
              onClick={e=>{if(e.target===e.currentTarget)openCreate(day,e.clientY,e.currentTarget.getBoundingClientRect());}}
              onDragOver={e=>{if(ready&&draggingId){e.preventDefault();e.dataTransfer.dropEffect='move';}}} onDrop={e=>handleDrop(day,e)}>
              {key===today&&nowTop>=0&&nowTop<gridHeight&&<div className="gc-now" style={{top:nowTop}}><span>{calendarClock(calendarMinute(now))}</span></div>}
              {initialLoading&&[90,255,405].map((offset,i)=><div key={i} className="gc-event-skeleton" style={{top:offset,height:i===1?45:32}}><span className="cb-skeleton-bar"/><span className="cb-skeleton-bar"/></div>)}
              {!initialLoading&&items.map(({event:ev,segment,position,column,columns})=>{
                const href=googleMeetHref(ev.meet_url);
                const range=calendarClock(calendarMinute(segment.range.start))+'–'+calendarClock(calendarMinute(segment.range.end));
                const tooltip=ev.summary+' · '+segment.range.start.toLocaleString('en-GB')+' – '+segment.range.end.toLocaleString('en-GB');
                const height=Math.max(1,position.height-2),compact=height<40,tiny=height<24;
                return <div key={ev.id} className={'gc-event gc-tone-'+calendarEventTone(ev.summary)+(compact?' gc-compact':'')+(tiny?' gc-tiny':'')+(draggingId===ev.id?' gc-dragging':'')} title={tooltip}
                  style={{top:position.top+1,height,left:'calc('+100*column/columns+'% + 2px)',width:'calc('+100/columns+'% - 4px)'}}
                  onClick={e=>{e.stopPropagation();edit(ev);}} draggable={ready} onDragStart={e=>{if(!ready){e.preventDefault();return;}setDraggingId(ev.id);e.dataTransfer.setData('text/calendar-event-id',ev.id);e.dataTransfer.effectAllowed='move';}} onDragEnd={()=>setDraggingId(null)}>
                  <button type="button" className="gc-event-open" disabled={!ready} onClick={e=>{e.stopPropagation();edit(ev);}} aria-label={tooltip}><strong>{ev.summary}</strong><small>{range}</small></button>
                  {href&&!tiny&&<a className="gc-meet" href={href} target="_blank" rel="noopener noreferrer" draggable={false} onClick={e=>e.stopPropagation()} title="Join Google Meet" aria-label={'Join Google Meet: '+ev.summary}><Video size={13}/>{!compact&&<span>Meet</span>}</a>}
                  {ready&&segment.end<=end&&segment.range.end<=new Date(day.getFullYear(),day.getMonth(),day.getDate()+1)&&<div className="gc-resize" title="Drag to resize" onPointerDown={e=>beginResize(ev,e)} onClick={e=>e.stopPropagation()} onDragStart={e=>e.preventDefault()}/>}
                </div>;
              })}
            </div>;
          })}
        </div>
      </div>
    </section>}
    {editor&&<EventModal event={editor.mode==='edit'?editor.event:null} initialStart={editor.initialStart} initialAllDay={!!editor.initialAllDay} members={members} currentUser={currentUser} onClose={()=>setEditor(null)} onSaved={load} onDeleted={load} onTrackMeeting={event=>{setEditor(null);onTrackMeeting?.(event);}}/>}
  </div>;
}
