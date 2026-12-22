import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Lock,Plus,GripVertical,Bell,CalendarDays,CalendarClock,AlertCircle,ChevronUp,ChevronDown} from 'lucide-react';
import {clockLabel,parseClock,estimate,estimateLabel,plannedMinutes,hasPlannedStart,visibleTimeRange,layoutSlots,taskColour,TASK_COLOURS,BASE_HOUR_HEIGHT,plannerHourHeight,slotMinuteAtOffset,durationParts,durationFromParts,recordedLabel,planningCapacityLabel,meetingConflict,actualStartLabel,plannedRangeLabel,dragSchedulePreview,unscheduledPreview,readUnscheduledCollapsed,saveUnscheduledCollapsed} from './workweekCalendar.js';
import {createDragScroller,dayFromTarget} from './mcpDragScroll.js';
import PlannerDurationFields,{PlannerEstimatedEnd} from './PlannerDurationFields.jsx';
import {isActivePlannedTask} from './workweekDates.js';

const labelDate=(day,options)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));

// The calendar uses the same queued tasks, scope, drag selection, audit and
// move endpoint as the original board. No parallel task records or timers.
export default function WorkweekCalendar({preferenceScope="",days,columns,queuedTasks=[],dragFromAvailable=()=>false,canDropSlot=()=>true,today,busy,groupingReady,initialLoading=false,selected,toggle,onNewTask,onMove,beginDrag,endDrag,dragIds,dueFor,workIndex,member,fullDay,canSetReminder=false,focusedTaskId=null,onFocusTask=()=>{},dailySummary=null,summaryLoading=false,summaryError=false,calendarEvents={},calendarStatus="disconnected",planningCapacity=null,capacityStatus="disconnected",localMinute=null}){
  const calendar=useRef(null),scroller=useRef(null),resizeCleanup=useRef(null),viewAnchor=useRef(null);
  const [target,setTarget]=useState(''),[editor,setEditor]=useState(null),[resize,setResize]=useState(null);
  // Start collapsed unless this signed-in viewer explicitly chose otherwise.
  // Task refreshes never write or reset the preference.
  const [untimedPreference,setUntimedPreference]=useState(()=>({scope:preferenceScope,collapsed:readUnscheduledCollapsed(preferenceScope)}));
  const untimedCollapsed=untimedPreference.scope===preferenceScope?untimedPreference.collapsed:readUnscheduledCollapsed(preferenceScope);
  function setUntimedCollapsed(collapsed){
    setUntimedPreference({scope:preferenceScope,collapsed});
    saveUnscheduledCollapsed(preferenceScope,collapsed);
  }
  const expansionScope=member.id+':'+days[0];
  const [expansion,setExpansion]=useState({scope:'',days:[]});
  const expandedDays=expansion.scope===expansionScope?expansion.days:[];
  const expandedMode=!untimedCollapsed&&days.some(day=>expandedDays.includes(day));
  const expansionAnchor=useRef(null);
  // Changing employee or week always starts with a fresh preview.
  useEffect(()=>setExpansion({scope:expansionScope,days:[]}),[expansionScope]);
  function toggleDay(day){
    setExpansion(previous=>{
      const current=previous.scope===expansionScope?previous.days:[];
      return {scope:expansionScope,days:current.includes(day)?current.filter(value=>value!==day):[...current,day]};
    });
  }
  function toggleUntimed(){
    if(!untimedCollapsed)setExpansion({scope:expansionScope,days:[]});
    setUntimedCollapsed(!untimedCollapsed);
  }
  const dropAllowedRef=useRef(canDropSlot);dropAllowedRef.current=canDropSlot;
  const [fittedHourHeight,setFittedHourHeight]=useState(null);
  const hourHeight=fittedHourHeight??BASE_HOUR_HEIGHT;
  const px=minutes=>minutes/60*hourHeight;
  // The legend is a non-scrolling footer, so the scroll viewport is exactly
  // the space that can be occupied by the headings and time grid.
  useLayoutEffect(()=>{
    const el=calendar.current,head=el?.querySelector('.ww-time-axis-head'),untimed=el?.querySelector('.ww-time-no-label');
    if(!el||!head||!untimed)return;
    const measure=()=>{
      const headerHeight=head.getBoundingClientRect().height;
      // Date-only work must remain visible even when the 24-hour grid
      // initially scrolls past midnight to 08:00.
      el.style.setProperty('--ww-time-head-height',headerHeight+'px');
      // A tall expanded list scrolls with the calendar. Keep the time scale
      // stable rather than squeezing the timeline as additional cards appear.
      if(!expandedMode||fittedHourHeight===null)setFittedHourHeight(plannerHourHeight(el.clientHeight,headerHeight,untimed.getBoundingClientRect().height));
    };
    measure();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    [el,head,untimed].forEach(node=>observer?.observe(node));
    window.addEventListener('resize',measure);
    return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
  },[days.length,untimedCollapsed,expandedMode,fittedHourHeight===null]);
  const busyRows=day=>(calendarEvents[day]||[]).filter(e=>!e.all_day).map((e,i)=>({id:'calendar:'+day+':'+i,calendarEvent:e,planned_start_minute:e.start_minute,estimated_minutes:e.end_minute-e.start_minute}));
  const all=days.flatMap(day=>[...(columns[day]||[]),...busyRows(day)]);
  const scheduleBounds=days.flatMap(day=>(planningCapacity?.[day]?.working_windows||[]).map(([a,b])=>({planned_start_minute:a,estimated_minutes:b-a})));
  const [start,end]=visibleTimeRange([...all,...scheduleBounds],fullDay);
  const slots=Array.from({length:Math.ceil((end-start)/30)},(_,i)=>start+i*30);
  const hours=Array.from({length:Math.ceil((end-start)/60)},(_,i)=>start+i*60);
  const ownToday=today;
  // The edge scroller re-hit-tests even when the cursor is over a rendered
  // task/meeting rather than the underlying slot. Use the same slot math as
  // the actual day drop, so the visual preview matches the committed target.
  const resolveCalendarTarget=useRef(null);
  resolveCalendarTarget.current=(list,node,point)=>{
    const direct=dayFromTarget(list,node);
    if(direct)return !busy&&direct.split(':')[0]>=today?direct:'';
    const gridDay=node?.closest?.('.ww-time-day[data-date]');
    if(gridDay&&list?.contains(gridDay)){
      const day=gridDay.dataset.date;
      if(day<today||busy)return '';
      return day+':'+slotMinuteAtOffset(point.y-gridDay.getBoundingClientRect().top,start,end,hourHeight);
    }
    return '';
  };
  const [previewDay,previewToken]=target.split(':');
  const previewMinute=previewToken==='none'?null:Number(previewToken);
  const previewIds=dragIds();
  const preview=target&&!busy&&previewDay>=today&&canDropSlot(previewIds,previewDay,previewMinute)
    ?dragSchedulePreview(previewIds,[...queuedTasks,...days.flatMap(day=>columns[day]||[])],previewMinute):null;
  // Start the visible workday at 08:00 in the selected employee's local clock.
  // If an early task or Full day expands the grid, earlier hours remain above
  // the scroll position. Do not reset scroll on task refresh/selection.
  useLayoutEffect(()=>{
    const el=calendar.current,key=member.id+':'+days[0]+':'+fullDay,previous=viewAnchor.current;
    if(!el||fittedHourHeight===null)return;
    if(!previous||previous.key!==key)el.scrollTop=Math.max(0,px(480-start));
    else if(previous.start!==start||previous.hourHeight!==hourHeight)
      el.scrollTop=Math.max(0,px(el.scrollTop/previous.hourHeight*60+previous.start-start));
    viewAnchor.current={key,start,hourHeight};
  },[member.id,days[0],fullDay,start,fittedHourHeight,hourHeight]);
  // Expanded rows are not sticky, so even a very long list cannot cover
  // the time grid. Show the revealed cards, then return to the previous hour
  // when the last expanded day is closed.
  useLayoutEffect(()=>{
    const el=calendar.current,previous=expansionAnchor.current;
    if(!el)return;
    if(!previous||previous.scope!==expansionScope){
      expansionAnchor.current={scope:expansionScope,expanded:false,minute:null};
      return;
    }
    if(expandedMode&&!previous.expanded){
      expansionAnchor.current={scope:expansionScope,expanded:true,minute:start+el.scrollTop/hourHeight*60};
      el.scrollTop=0;
    }else if(!expandedMode&&previous.expanded){
      el.scrollTop=Math.max(0,px(previous.minute-start));
      expansionAnchor.current={scope:expansionScope,expanded:false,minute:null};
    }
  },[expansionScope,expandedMode,start,hourHeight]);
  useEffect(()=>{
    const x=createDragScroller({getList:()=>calendar.current,resolveTarget:(list,node,point)=>resolveCalendarTarget.current(list,node,point),onHover:key=>{const [day,slot]=String(key||'').split(':');const minute=slot==='none'?null:Number(slot);setTarget(key&&dragIds().length&&dropAllowedRef.current(dragIds(),day,minute)?key:'');},onCancel:()=>setTarget('')});
    scroller.current=x;
    // Start the edge auto-scroll when a task from the sidebar or calendar
    // enters the time grid; the drag's identity is held in the parent.
    const enter=()=>{if(dragIds().length&&!x.dragging){x.start();x.dragging=true;}};
    const finish=()=>{x.stop();x.dragging=false;setTarget('');};
    const el=calendar.current;
    el?.addEventListener('dragenter',enter);window.addEventListener('dragend',finish);window.addEventListener('drop',finish);
    return()=>{el?.removeEventListener('dragenter',enter);window.removeEventListener('dragend',finish);window.removeEventListener('drop',finish);x.dispose();scroller.current=null;};
  },[dragIds]);
  useEffect(()=>()=>resizeCleanup.current?.(),[]);
  useEffect(()=>{setEditor(null);setResize(null);resizeCleanup.current?.();},[member.id,days[0]]);
  const dayDrop=(day,minute=null)=>({
    onDragOver:e=>{if(!busy&&dragIds().length&&day>=today&&canDropSlot(dragIds(),day,minute)){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';setTarget(day+':'+(minute??'none'));}},
    onDrop:e=>{
      if(!dragIds().length)return;
      e.preventDefault();e.stopPropagation();
      const ids=dragIds().slice(),fromAvailable=dragFromAvailable();
      endDrag();scroller.current?.stop();if(scroller.current)scroller.current.dragging=false;setTarget('');
      if(day<today||busy||editor||!canDropSlot(ids,day,minute))return;
      const dropped=ids.map(id=>queuedTasks.find(task=>task.id===id));
      // A backlog drop is a draft until the employee confirms its schedule.
      // Existing calendar cards still move directly, maintaining drag/resize.
      if(fromAvailable){
        if(!dropped.every(Boolean))return;
        const task=dropped[0];
        setEditor({task,tasks:dropped,fromAvailable:true,day,time:dropped.length===1&&minute!==null?clockLabel(minute):'',duration:durationParts(estimate(task)),remind:task.planned_reminder_enabled===true,error:''});
        return;
      }
      onMove(ids,day,{planned_start_minute:ids.length===1?minute:null});
    }
  });
  function openEditor(task,day){
    if(busy||day<today||task.status!=='todo')return;
    setEditor({task,tasks:[task],fromAvailable:false,day,time:hasPlannedStart(task)?clockLabel(task.planned_start_minute):'',duration:durationParts(estimate(task)),remind:task.planned_reminder_enabled===true,error:''});
  }
  async function saveEditor(e){
    e.preventDefault();if(busy||!editor)return;
    if(editor.fromAvailable&&!editor.tasks.every(t=>queuedTasks.some(current=>current.id===t.id&&current.execution_date===t.execution_date))){
      setEditor(v=>({...v,error:'Available work has changed. Cancel and check the latest plan before dragging again.'}));return;
    }
    const multi=editor.tasks.length>1;
    const minute=multi?null:parseClock(editor.time),minutes=multi?null:durationFromParts(editor.duration);
    if(!multi&&((editor.time&&minute===null)||(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>1440))||(minute!==null&&minutes!==null&&minute+minutes>1440))){
      setEditor(v=>({...v,error:'Enter a valid time and estimate within the same day.'}));return;
    }
    // The existing endpoint deliberately only accepts time/estimate for a
    // single task. A group is still one atomic, date-only move.
    const slot=multi?{planned_start_minute:null}:{planned_start_minute:minute,estimated_minutes:minutes,...(canSetReminder?{planned_reminder_enabled:minute!==null&&editor.remind}:{})};
    const ok=await onMove(editor.tasks.map(t=>t.id),editor.day,slot);
    if(ok)setEditor(null);
    else setEditor(v=>v?{...v,error:"No changes saved. Check the date and time, or try again."}:v);
  }
  async function returnEditorToAvailable(){
    if(busy||!editor||editor.fromAvailable||editor.tasks.length!==1)return;
    // Use the ordinary date-only move; the server clears the schedule and
    // reminder while retaining the estimate and all underlying work links.
    const task=queuedTasks.find(t=>t.id===editor.task.id);
    if(!task||task.execution_date!==editor.day){
      setEditor(v=>({...v,error:'This task has changed. Close and check the latest plan.'}));return;
    }
    const ok=await onMove([task.id],'available');
    if(ok)setEditor(null);
    else setEditor(v=>v?{...v,error:'Could not return this task. Check the latest plan and retry.'}:v);
  }
  function resizeStart(e,t,day){
    if(busy||day<today||t.status!=='todo'||e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    const initialY=e.clientY,initial=estimate(t)||30,base=t.planned_start_minute;
    let next=initial,moved=false;
    const move=ev=>{const dy=ev.clientY-initialY;if(Math.abs(dy)<4&&!moved)return;moved=true;
      next=Math.max(1,Math.min(1440-base,Math.round((initial+dy/hourHeight*60)/15)*15||15));setResize({id:t.id,minutes:next});};
    const cleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);resizeCleanup.current=null;};
    const up=()=>{cleanup();setResize(null);if(moved)onMove([t.id],day,{planned_start_minute:base,estimated_minutes:next});};
    const cancel=()=>{cleanup();setResize(null);};
    resizeCleanup.current?.();resizeCleanup.current=cleanup;
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);
  }
  function taskProps(t,day){
    const draggable=!busy&&day>=today&&(t.status==='todo'||isActivePlannedTask(t));
    return {draggable,onDragStart:e=>{if(!draggable){e.preventDefault();return;}beginDrag(e,t.status==='todo'&&selected.includes(t.id)?selected:[t.id]);},onDragEnd:()=>{endDrag();setTarget('');}};
  }
  const statusLabel=t=>t.status==='running'?'Running':t.status==='paused'?'Paused':t.status==='submitted'?'Submitted':'';
  function statusBadge(t){return <span className={'ww-card-status ww-status-'+t.status} aria-label={statusLabel(t)}>{statusLabel(t)}</span>;}
  function check(t){return t.status!=='todo'?statusBadge(t):<input type="checkbox" aria-label={'Select '+t.name} checked={selected.includes(t.id)} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onChange={()=>toggle([t.id])} disabled={busy}/>;}
  function source(t){const p=workIndex.get(t.id);return p?.karbonWorkKey?'Karbon':t.source_template_name||p?.name||'ClockBook';}
  const focusable=(t,day)=>!busy&&day>=today&&(t.status==='todo'||t.status==='paused');
  function focusProps(t,day){
    return {onClick:()=>{if(focusable(t,day))onFocusTask(t.id);},onDoubleClick:()=>openEditor(t,day)};
  }
  function editKey(e,t,day){if(e.key==='Enter'&&t.status==='todo'){e.preventDefault();if(focusable(t,day)){onFocusTask(t.id);openEditor(t,day);}}}
  function taskHint(t,day){return t.status==='todo'?'Drag to Available work or double-click to edit':t.status==='submitted'?'Submitted · Read-only':(statusLabel(t)+' · Drag to another time on this day only'+(t.status==='paused'?' · Click to resume':''));}
  function startText(t,day){return actualStartLabel(t,day,member.timezone_name);}
  function cardTitle(t,day,duration=estimate(t)){return [t.client_name,t.name,hasPlannedStart(t)?'Planned '+plannedRangeLabel(t.planned_start_minute,duration,true):'',taskHint(t,day),startText(t,day)].filter(Boolean).join(' · ');}
  const multiEditor=!!editor&&editor.tasks.length>1;
  const editorConflict=!!editor&&!multiEditor&&meetingConflict(calendarEvents[editor.day],parseClock(editor.time),durationFromParts(editor.duration));
  const editorModal=editor&&<div className="cb-overlay ww-slot-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setEditor(null);}}>
    <div className="cb-modal ww-slot-editor" role="dialog" aria-modal="true" aria-labelledby="ww-slot-title">
      <div className="cb-modal-head"><div><div className="cb-modal-title" id="ww-slot-title">{editor.fromAvailable?(multiEditor?'Plan tasks':'Plan task'):'Planned task'}</div><div className="ww-planned-date-label">{labelDate(editor.day,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</div></div><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setEditor(null)} aria-label="Close">×</button></div>
      <form onSubmit={saveEditor}><div className="cb-modal-body">{multiEditor?<div className="ww-slot-editor-task"><strong>{editor.tasks.length} tasks selected</strong><ul className="ww-drop-task-list">{editor.tasks.slice(0,5).map(t=><li key={t.id}>{t.client_name} · {t.name}</li>)}</ul>{editor.tasks.length>5&&<small>+ {editor.tasks.length-5} more</small>}<div className="cb-hint">Plan the group for this date. Individual start times and estimates can be arranged separately; existing estimates are kept.</div></div>:<><div className="ww-slot-editor-task"><strong>{editor.task.client_name}</strong><div>{editor.task.name}</div><small>{editor.task.role} · {editor.task.task_type}</small></div>
        <div className="ww-slot-fields"><div className="cb-field"><label className="cb-label" htmlFor="ww-planned-time">Start time (optional)</label><input id="ww-planned-time" className="cb-input" type="time" value={editor.time} onChange={e=>setEditor(v=>({...v,time:e.target.value,remind:e.target.value?v.remind:false,error:''}))}/></div><PlannerDurationFields id="ww-duration" value={editor.duration} onChange={duration=>setEditor(v=>({...v,duration,error:''}))} disabled={busy}/></div>
        <PlannerEstimatedEnd start={parseClock(editor.time)} duration={durationFromParts(editor.duration)}/>
        {canSetReminder&&<label className="ww-remind-option"><input type="checkbox" checked={editor.remind&&parseClock(editor.time)!==null} disabled={parseClock(editor.time)===null||busy} onChange={e=>setEditor(v=>({...v,remind:e.target.checked,error:''}))}/><span><strong>Remind me at the scheduled start time</strong><small>{parseClock(editor.time)===null?'Choose a start time to enable a reminder.':'Uses your existing ClockBook notification settings.'}</small></span></label>}
        {editorConflict&&<div className="ww-calendar-conflict"><AlertCircle size={15}/> This time overlaps a Google Calendar event.</div>}<div className="cb-hint">Planned time is separate from recorded time.</div></>}{editor.error&&<div role="alert" className="cb-error">{editor.error}</div>}
      </div><div className="cb-modal-foot">{!editor.fromAvailable&&<button type="button" className="cb-btn ww-return-available" disabled={busy} title="Clear the planned date, start time and reminder; keep the estimate" onClick={returnEditorToAvailable}>Move to Available work</button>}<button type="button" disabled={busy} className="cb-btn" onClick={()=>setEditor(null)}>Cancel</button><button className="cb-btn cb-btn-primary" type="submit" disabled={busy}>{editor.fromAvailable?(multiEditor?'Plan all tasks':'Plan task'):'Save changes'}</button></div></form>
    </div></div>;
  return <><div className="ww-time-calendar" aria-label="Weekly planning calendar" aria-busy={initialLoading}>
    {initialLoading&&<span className="ww-loading-sr-only" role="status">Loading weekly planning calendar</span>}
    <div ref={calendar} className="ww-time-scroll"><div className={'ww-time-grid'+(expandedMode?' ww-unscheduled-expanded':'')} style={{'--ww-time-days':days.length,'--ww-time-height':px(end-start)+'px'}}>
      <div className="ww-time-head ww-time-axis-head">Time</div>
      {days.map(day=>{
        const totals=dailySummary?.[day];
        const capacity=planningCapacityLabel(planningCapacity?.[day],capacityStatus);
        // All four amounts use a single server snapshot for reconciliation.
        const hasCapacity=Number.isFinite(capacity.recordedSeconds);
        const recorded=hasCapacity?capacity.recordedSeconds:totals?.recorded_seconds;
        const planned=hasCapacity?capacity.plannedMinutes:totals?.estimated_minutes;
        const status=summaryError?'Recorded hours may be out of date':summaryLoading?'Loading recorded hours':'Recorded time attributed to the employee’s local work date';
        return <div key={'h'+day} className={'ww-time-head '+(day===ownToday?'ww-time-today':'')} title={planningCapacity?.[day]?.holiday_name?planningCapacity[day].holiday_name+" · "+status:status}>
          <div className="ww-time-day-title"><strong>{labelDate(day,{weekday:'long'})}</strong><small>{labelDate(day,{day:'numeric',month:'short'})}{day===today?' · Today':''}</small></div>
          <div className="ww-time-recorded"><span className="ww-time-recorded-main">{((summaryLoading&&!hasCapacity)||initialLoading)?<span className="cb-skeleton-bar ww-time-summary-skeleton"/>:<strong>{recordedLabel(recorded)}</strong>}<small>recorded{summaryError&&!hasCapacity?(dailySummary?' · stale':' · unavailable'):''}</small></span><span className={'ww-capacity-value ww-capacity-'+capacity.tone} title={capacity.title} aria-label={capacity.title}>{capacity.loading?<span className="cb-skeleton-bar ww-capacity-skeleton" aria-label="Checking available time"/>:capacity.label}</span></div>
          <div className="ww-time-estimated"><small>{initialLoading?<span className="cb-skeleton-bar ww-loading-estimate"/>:Number.isFinite(planned)?estimateLabel(planned)+' planned':'— planned'}</small><div className="ww-time-progress" aria-label={hasCapacity?'Used or committed daily capacity':planned>0?'Recorded versus planned estimate':'No scheduled estimate'}><span style={{width:hasCapacity?capacity.usedPercent+'%':planned>0&&Number.isFinite(recorded)?Math.min(100,recorded/(planned*60)*100)+'%':'0%'}}/></div><small className="ww-capacity-busy" title={capacity.title}>{capacity.busyLabel}</small></div>
        </div>;
      })}
      <div className={'ww-time-no-label'+(untimedCollapsed?' ww-no-time-collapsed':'')}>
        <button type="button" className="ww-no-time-toggle" aria-expanded={!untimedCollapsed} aria-label={untimedCollapsed?'Expand Unscheduled':'Collapse Unscheduled'} title={untimedCollapsed?'Expand Unscheduled':'Collapse Unscheduled'} onClick={toggleUntimed}>
          <span>Unscheduled</span>{untimedCollapsed?<ChevronDown size={13}/>:<ChevronUp size={13}/>}
        </button>
      </div>
      {days.map(day=>{const rows=(columns[day]||[]).filter(t=>!hasPlannedStart(t)),allDay=(calendarEvents[day]||[]).filter(e=>e.all_day);
        const expanded=expandedDays.includes(day);
        const {visibleRows,visibleEvents,hiddenTasks,hiddenEvents}=unscheduledPreview(rows,allDay,expanded);
        const moreLabel=[hiddenTasks?hiddenTasks+' more '+(hiddenTasks===1?'task':'tasks'):'',hiddenEvents?hiddenEvents+' more '+(hiddenEvents===1?'event':'events'):''].filter(Boolean).join(' · ');
        const showMore=!initialLoading&&groupingReady&&(expanded||Boolean(moreLabel));
        const showAdd=!initialLoading&&day>=today&&onNewTask;
        return <div key={'u'+day} data-mcp-day={day+':none'} className={'ww-time-untimed '+(untimedCollapsed?'ww-no-time-collapsed ':'')+(target===day+':none'?'ww-time-target':'')} {...dayDrop(day)}>{preview&&previewDay===day&&previewMinute===null&&<div className="ww-drag-date-only" aria-hidden="true">{preview.label}</div>}{untimedCollapsed?<div className="ww-no-time-summary">
        {initialLoading?<span className="cb-skeleton-bar ww-no-time-count-loading" aria-hidden="true"/>:<button type="button" className="ww-no-time-count" title={'Expand Unscheduled · '+rows.length+' '+(rows.length===1?'task':'tasks')+(allDay.length?' · '+allDay.length+' all-day '+(allDay.length===1?'event':'events'):'')} aria-label={'Expand Unscheduled for '+labelDate(day,{weekday:'long',day:'numeric',month:'short'})} onClick={()=>setUntimedCollapsed(false)}><span>{rows.length} {rows.length===1?'task':'tasks'}</span>{allDay.length>0&&<small><CalendarDays size={12}/> {allDay.length} all-day</small>}</button>}
        {!initialLoading&&day>=today&&onNewTask&&<button type="button" className="ww-no-time-add" title="Add date-only task" aria-label={'Create date-only task for '+day} disabled={busy} onClick={()=>onNewTask(day,null)}><Plus size={13}/></button>}
      </div>:<>{!initialLoading&&visibleEvents.map(e=><div key={'cal:'+e.id} className="ww-time-calendar-all-day" title={e.title+' · All day (Google Calendar)'}><CalendarDays size={13}/><span>{e.title}</span></div>)}{initialLoading?<div className="ww-loading-untimed" aria-hidden="true"><span className="cb-skeleton-bar"/><span className="cb-skeleton-bar"/></div>:groupingReady?visibleRows.map(t=><div key={t.id} className={'ww-time-mini ww-kind-'+taskColour(t)+' ww-card-state-'+t.status+(selected.includes(t.id)?' ww-time-selected':'')+(focusedTaskId===t.id?' ww-time-focused':'')} data-task={t.id} title={cardTitle(t,day)} {...taskProps(t,day)} {...focusProps(t,day)}>{check(t)}<button type="button" aria-pressed={focusedTaskId===t.id} title={cardTitle(t,day)} onKeyDown={e=>editKey(e,t,day)} disabled={!focusable(t,day)}><strong>{t.client_name}</strong><span>{t.name}</span>{t.status!=='todo'&&startText(t,day)&&<small className="ww-card-actual-start">{startText(t,day)}</small>}</button></div>):rows.length>0?<div className="cb-skeleton-bar" style={{margin:5,height:18,width:'80%'}}/>:null}{(showMore||showAdd)&&<div className="ww-unscheduled-actions">{showMore&&<button type="button" className="ww-unscheduled-more" aria-expanded={expanded} aria-label={(expanded?'Show fewer unscheduled items':moreLabel)+' for '+labelDate(day,{weekday:'long',day:'numeric',month:'short'})} onClick={()=>toggleDay(day)}>{expanded?<><ChevronUp size={13}/> Show less</>:<><Plus size={12}/> {moreLabel}</>}</button>}{showAdd&&<button type="button" className={'ww-time-add-day'+(showMore?' ww-unscheduled-add-compact':'')} disabled={busy} onClick={()=>onNewTask(day,null)} title="Add task" aria-label={'Create date-only task for '+day}><Plus size={12}/>{!showMore&&<span>Add task</span>}</button>}</div>}</>}</div>})}
      <div className="ww-time-axis">{hours.map(h=><span key={h} style={{top:px(h-start)}}>{clockLabel(h)}</span>)}</div>
      {days.map(day=>{const rows=columns[day]||[],past=day<today;const timed=layoutSlots([...rows,...busyRows(day).filter(t=>!t.calendarEvent.reservation_released)]);return <div key={'b'+day} className={'ww-time-day '+(past?'ww-time-past':'')} data-date={day} onDragOver={e=>{if(past||busy||!dragIds().length)return;const minute=slotMinuteAtOffset(e.clientY-e.currentTarget.getBoundingClientRect().top,start,end,hourHeight);if(!canDropSlot(dragIds(),day,minute)){setTarget('');return;}e.preventDefault();e.dataTransfer.dropEffect='move';setTarget(day+':'+minute);}} onDrop={e=>{if(past||busy||!dragIds().length)return;const minute=slotMinuteAtOffset(e.clientY-e.currentTarget.getBoundingClientRect().top,start,end,hourHeight);dayDrop(day,minute).onDrop(e);}}>
        {slots.map((minute,i)=><button type="button" key={minute} data-mcp-day={day+':'+minute} className={'ww-time-slot '+(i%2===1?'ww-time-hour':'')+(target===day+':'+minute?' ww-time-target':'')} style={{top:px(minute-start),height:px(Math.min(30,end-minute))}} disabled={past||busy} onClick={()=>onNewTask?.(day,minute)} {...dayDrop(day,minute)} aria-label={'Create task '+day+' at '+clockLabel(minute)}><span><Plus size={12}/> Add task</span></button>)}
        {!initialLoading&&past&&<div className="ww-time-locked"><Lock size={13}/> Past day</div>}
        {!initialLoading&&busyRows(day).filter(t=>t.calendarEvent.reservation_released).map(t=>{
          const e=t.calendarEvent,time=clockLabel(e.start_minute)+'–'+clockLabel(e.end_minute);
          const label=e.title+' · '+time+' · Meeting ended; reservation released. Recorded time is retained.';
          return <div key={t.id} className="ww-time-calendar-event ww-time-calendar-released" aria-label={label} title={label} style={{top:px(e.start_minute-start)+1,height:Math.max(19,px(e.end_minute-e.start_minute)-2),left:2,right:2}}><strong><CalendarClock size={12}/><span>{e.title}</span><small>Released</small></strong></div>;
        })}
        {!initialLoading&&timed.filter(({task})=>task.calendarEvent).map(({task,start:at,end:finish,column,columns:count})=>{
          const height=Math.max(19,px(finish-at)-2),compact=height<34;
          const time=clockLabel(at)+'–'+clockLabel(finish),title=task.calendarEvent.title;
          const release=task.calendarEvent.released_minutes>0?' · Completed early; '+task.calendarEvent.released_minutes+' min released (booked until '+clockLabel(task.calendarEvent.scheduled_end_minute)+')':'';
          return <div key={task.id} className={'ww-time-calendar-event'+(compact?' ww-time-calendar-event-compact':'')} aria-label={'Google Calendar busy: '+title+' '+time+release} title={title+' · '+time+' (Google Calendar)'+release} style={{top:px(at-start)+1,height,left:'calc('+100*column/count+'% + 2px)',width:'calc('+100/count+'% - 4px)'}} onClick={e=>{if(!past&&!busy){const minute=slotMinuteAtOffset(e.clientY-e.currentTarget.parentElement.getBoundingClientRect().top,start,end,hourHeight);onNewTask?.(day,minute);}}}><strong><CalendarClock size={12}/><span>{title}</span></strong>{!compact&&<small>{time}</small>}</div>;
        })}
        {day===today&&Number.isInteger(localMinute)&&localMinute>=start&&localMinute<end&&<div className="ww-time-now" style={{top:px(localMinute-start)}}><span>{clockLabel(localMinute)}</span></div>}
        {initialLoading&&[510,660,840].filter(at=>at>=start&&at<end).map((at,i)=><div key={'loading:'+at} aria-hidden="true" className="cb-skeleton-bar ww-loading-time-block" style={{top:px(at-start)+2,height:Math.max(17,px(Math.min(i===1?45:60,end-at))-4),width:i===1?'66%':'calc(100% - 12px)'}}/>)}
        {!initialLoading&&groupingReady&&timed.filter(({task})=>!task.calendarEvent).map(({task:t,start:at,end:finish,column,columns:count})=>{const duration=resize?.id===t.id?resize.minutes:estimate(t);const blockEnd=resize?.id===t.id?at+resize.minutes:finish;const compact=blockEnd-at<=60;const late=dueFor(t)&&dueFor(t)<day;const conflict=meetingConflict(calendarEvents[day],at,duration);return <div key={t.id} className={'ww-time-card ww-kind-'+taskColour(t)+' ww-card-state-'+t.status+(compact?' ww-time-compact':'')+(blockEnd-at<=30?' ww-time-short':'')+(selected.includes(t.id)?' ww-time-selected':'')+(focusedTaskId===t.id?' ww-time-focused':'')+(conflict?' ww-time-conflicting':'')} data-task={t.id} title={cardTitle(t,day,duration)} style={{top:px(at-start)+2,height:Math.max(19,px(blockEnd-at)-3),left:'calc('+100*column/count+'% + 2px)',width:'calc('+100/count+'% - 4px)'}} {...taskProps(t,day)} {...focusProps(t,day)}>
          <div className="ww-time-card-head">{check(t)}<span className="ww-time-range" title={plannedRangeLabel(at,duration,true)}>{plannedRangeLabel(at,duration)}</span><span title={t.client_name}>{t.client_name}</span>{t.status==='todo'&&t.planned_reminder_enabled&&<Bell size={11} aria-label="Reminder enabled"/>}{conflict&&<AlertCircle size={11} aria-label="Calendar overlap"/>}{t.status!=='submitted'&&<GripVertical size={12}/>}</div><button type="button" className="ww-time-card-open" disabled={!focusable(t,day)} aria-pressed={focusedTaskId===t.id} onKeyDown={e=>editKey(e,t,day)} title={cardTitle(t,day,duration)+' · '+(t.task_type||'Other')+(conflict?' · Google Calendar overlap':'')}><strong>{t.name}</strong>{t.status!=='todo'&&startText(t,day)&&<small className="ww-card-actual-start">{startText(t,day)}</small>}<small className="ww-time-source">{source(t)}{late?' · Planned late':''}</small></button>
          {!past&&!busy&&t.status==='todo'&&<div role="presentation" className="ww-time-resize" title="Drag to change the estimate; or double-click the task to edit" onPointerDown={e=>resizeStart(e,t,day)} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onDragStart={e=>e.preventDefault()}/>}
        </div>})}
        {preview&&previewDay===day&&Number.isInteger(previewMinute)&&previewMinute>=start&&previewMinute<end&&<div className={'ww-drag-preview ww-kind-'+taskColour(preview.task)+(preview.dateOnly?' ww-drag-preview-date-only':'')} aria-hidden="true" style={{top:px(previewMinute-start)+1,height:Math.max(19,px(Math.min(preview.visualMinutes,end-previewMinute))-2)}}>
          <strong className="ww-drag-preview-time">{preview.label}</strong>{preview.task&&<span className="ww-drag-preview-task">{preview.task.name}</span>}
        </div>}
      </div>})}
    </div></div>
    <div className="ww-time-legend">{TASK_COLOURS.map(([k,title])=><span key={k} className={'ww-kind-'+k}><i/>{title}</span>)}<span className="ww-time-calendar-status"><CalendarClock size={12}/>{calendarStatus==='ready'?'Google Calendar busy':calendarStatus==='loading'?<span className="cb-skeleton-bar ww-loading-calendar-status" role="status" aria-label="Loading Google Calendar"/>:calendarStatus==='error'?'Calendar unavailable; shown times may be out of date':calendarStatus==='own-only'?'Calendar only shown for My work':'Google Calendar not connected'}</span></div>
  </div>{editorModal}</>;
}
