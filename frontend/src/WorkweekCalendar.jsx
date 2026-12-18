import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Lock,Plus,GripVertical,Play,Bell} from 'lucide-react';
import {clockLabel,parseClock,estimate,estimateLabel,plannedMinutes,hasPlannedStart,visibleTimeRange,layoutSlots,taskColour,TASK_COLOURS,BASE_HOUR_HEIGHT,plannerHourHeight,slotMinuteAtOffset} from './workweekCalendar.js';
import {createDragScroller} from './mcpDragScroll.js';

const labelDate=(day,options)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));

// The calendar uses the same queued tasks, scope, drag selection, audit and
// move endpoint as the original board. No parallel task records or timers.
export default function WorkweekCalendar({days,columns,today,busy,groupingReady,selected,toggle,onNewTask,onMove,beginDrag,endDrag,dragIds,dueFor,workIndex,member,fullDay,onStartTask=null,canSetReminder=false}){
  const calendar=useRef(null),scroller=useRef(null),resizeCleanup=useRef(null),viewAnchor=useRef(null);
  const [target,setTarget]=useState(''),[editor,setEditor]=useState(null),[resize,setResize]=useState(null);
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
      setFittedHourHeight(plannerHourHeight(el.clientHeight,headerHeight,untimed.getBoundingClientRect().height));
    };
    measure();
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    [el,head,untimed].forEach(node=>observer?.observe(node));
    window.addEventListener('resize',measure);
    return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
  },[days.length]);
  const all=days.flatMap(day=>columns[day]||[]);
  const [start,end]=visibleTimeRange(all,fullDay);
  const slots=Array.from({length:Math.ceil((end-start)/30)},(_,i)=>start+i*30);
  const hours=Array.from({length:Math.ceil((end-start)/60)},(_,i)=>start+i*60);
  const ownToday=today;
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
  useEffect(()=>{
    const x=createDragScroller({getList:()=>calendar.current,onHover:key=>setTarget(dragIds().length?key:''),onCancel:()=>setTarget('')});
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
    onDragOver:e=>{if(!busy&&dragIds().length&&day>=today){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';setTarget(day+':'+(minute??'none'));}},
    onDrop:e=>{if(!dragIds().length)return;e.preventDefault();e.stopPropagation();const ids=dragIds().slice();endDrag();scroller.current?.stop();if(scroller.current)scroller.current.dragging=false;setTarget('');if(day>=today&&!busy)onMove(ids,day,{planned_start_minute:ids.length===1?minute:null});}
  });
  function openEditor(task,day){
    if(busy||day<today)return;
    setEditor({task,day,time:hasPlannedStart(task)?clockLabel(task.planned_start_minute):'',minutes:estimate(task)||'',remind:task.planned_reminder_enabled===true,error:''});
  }
  async function saveEditor(e){
    e.preventDefault();if(busy||!editor)return;
    const minute=parseClock(editor.time),minutes=editor.minutes===''?null:Number(editor.minutes);
    if((editor.time&&minute===null)||(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>1440))||(minute!==null&&minutes!==null&&minute+minutes>1440)){
      setEditor(v=>({...v,error:'Enter a valid time and estimate within the same day.'}));return;
    }
    const ok=await onMove([editor.task.id],editor.day,{planned_start_minute:minute,estimated_minutes:minutes,...(canSetReminder?{planned_reminder_enabled:minute!==null&&editor.remind}:{})});
    if(ok)setEditor(null);
    else setEditor(v=>v?{...v,error:"Could not save. Check the date and time, or refresh Planner and try again."}:v);
  }
  function resizeStart(e,t,day){
    if(busy||day<today||e.button!==0)return;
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
    return {draggable:!busy&&day>=today,onDragStart:e=>beginDrag(e,selected.includes(t.id)?selected:[t.id]),onDragEnd:()=>{endDrag();setTarget('');}};
  }
  function check(t){return <input type="checkbox" aria-label={'Select '+t.name} checked={selected.includes(t.id)} onClick={e=>e.stopPropagation()} onChange={()=>toggle([t.id])} disabled={busy}/>;}
  function source(t){const p=workIndex.get(t.id);return p?.karbonWorkKey?'Karbon':t.source_template_name||p?.name||'ClockBook';}
  const editorCanStart=!!editor&&!!onStartTask&&editor.day===today;
  const editorDirty=!!editor&&(parseClock(editor.time)!==(hasPlannedStart(editor.task)?editor.task.planned_start_minute:null)||(editor.minutes===''?null:Number(editor.minutes))!==(estimate(editor.task)||null)||(canSetReminder&&editor.remind!==(editor.task.planned_reminder_enabled===true)));
  const editorModal=editor&&<div className="cb-overlay ww-slot-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setEditor(null);}}>
    <div className="cb-modal ww-slot-editor" role="dialog" aria-modal="true" aria-labelledby="ww-slot-title">
      <div className="cb-modal-head"><div><div className="cb-modal-title" id="ww-slot-title">Planned task</div><div className="ww-planned-date-label">{labelDate(editor.day,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</div></div><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setEditor(null)} aria-label="Close">×</button></div>
      <form onSubmit={saveEditor}><div className="cb-modal-body"><div className="ww-slot-editor-task"><strong>{editor.task.client_name}</strong><div>{editor.task.name}</div><small>{editor.task.role} · {editor.task.task_type}</small></div>
        <div className="ww-slot-fields"><div className="cb-field"><label className="cb-label" htmlFor="ww-planned-time">Start time (optional)</label><input id="ww-planned-time" className="cb-input" type="time" value={editor.time} onChange={e=>setEditor(v=>({...v,time:e.target.value,remind:e.target.value?v.remind:false,error:''}))}/></div><div className="cb-field"><label className="cb-label" htmlFor="ww-duration">Estimate (minutes)</label><input id="ww-duration" className="cb-input" type="number" min="1" max="1440" step="1" placeholder="Optional" value={editor.minutes} onChange={e=>setEditor(v=>({...v,minutes:e.target.value,error:''}))}/></div></div>
        {canSetReminder&&<label className="ww-remind-option"><input type="checkbox" checked={editor.remind&&parseClock(editor.time)!==null} disabled={parseClock(editor.time)===null||busy} onChange={e=>setEditor(v=>({...v,remind:e.target.checked,error:''}))}/><span><strong>Remind me at the scheduled start time</strong><small>{parseClock(editor.time)===null?'Choose a start time to enable a reminder.':'Uses your existing ClockBook notification settings.'}</small></span></label>}
        <div className="cb-hint">{editorCanStart?(editorDirty?'Save changes before starting this task.':'Start whenever you are ready. Planned time is not recorded time.'):editor.day>today?'Move the task to today to start it earlier.':'Planned time is separate from recorded time.'}</div>{editor.error&&<div role="alert" className="cb-error">{editor.error}</div>}
      </div><div className="cb-modal-foot"><button type="button" disabled={busy} className="cb-btn" onClick={()=>setEditor(null)}>Cancel</button><button className={'cb-btn '+(!editorCanStart||editorDirty?'cb-btn-primary':'')} type="submit" disabled={busy}>Save changes</button>{editorCanStart&&<button type="button" className="cb-btn cb-btn-primary" disabled={busy||editorDirty} onClick={()=>{const task=editor.task;setEditor(null);onStartTask(task);}}><Play size={14}/> Start task</button>}</div></form>
    </div></div>;
  return <><div className="ww-time-calendar" aria-label="Weekly planning calendar">
    <div ref={calendar} className="ww-time-scroll"><div className="ww-time-grid" style={{'--ww-time-days':days.length,'--ww-time-height':px(end-start)+'px'}}>
      <div className="ww-time-head ww-time-axis-head">Time</div>
      {days.map(day=>{const rows=columns[day]||[];return <div key={'h'+day} className={'ww-time-head '+(day===ownToday?'ww-time-today':'')}><div className="ww-time-day-title"><strong>{labelDate(day,{weekday:'long'})}</strong></div><small>{labelDate(day,{day:'numeric',month:'short'})}{day===today?' · Today':''}</small><div className="ww-time-total">{day<today?'Past day':estimateLabel(plannedMinutes(rows))+' estimated'} <span>· {rows.length} task{rows.length===1?'':'s'}</span></div></div>})}
      <div className="ww-time-no-label">No time</div>
      {days.map(day=>{const rows=(columns[day]||[]).filter(t=>!hasPlannedStart(t));return <div key={'u'+day} data-mcp-day={day+':none'} className={'ww-time-untimed '+(target===day+':none'?'ww-time-target':'')} {...dayDrop(day)}>{groupingReady?rows.map(t=><div key={t.id} className={'ww-time-mini ww-kind-'+taskColour(t)+(selected.includes(t.id)?' ww-time-selected':'')} {...taskProps(t,day)}>{check(t)}<button type="button" title={t.client_name+' · '+t.name} onClick={()=>openEditor(t,day)} disabled={busy||day<today}><strong>{t.client_name}</strong><span>{t.name}</span></button></div>):rows.length>0?<div className="cb-skeleton-bar" style={{margin:5,height:18,width:'80%'}}/>:null}{day>=today&&onNewTask&&<button type="button" className="ww-time-add-day" disabled={busy} onClick={()=>onNewTask(day,null)} aria-label={'Create date-only task for '+day}><Plus size={12}/><span>Add task</span></button>}</div>})}
      <div className="ww-time-axis">{hours.map(h=><span key={h} style={{top:px(h-start)}}>{clockLabel(h)}</span>)}</div>
      {days.map(day=>{const rows=columns[day]||[],past=day<today;const timed=layoutSlots(rows);return <div key={'b'+day} className={'ww-time-day '+(past?'ww-time-past':'')} data-date={day} onDragOver={e=>{if(past||busy||!dragIds().length)return;const minute=slotMinuteAtOffset(e.clientY-e.currentTarget.getBoundingClientRect().top,start,end,hourHeight);e.preventDefault();e.dataTransfer.dropEffect='move';setTarget(day+':'+minute);}} onDrop={e=>{if(past||busy||!dragIds().length)return;const minute=slotMinuteAtOffset(e.clientY-e.currentTarget.getBoundingClientRect().top,start,end,hourHeight);dayDrop(day,minute).onDrop(e);}}>
        {slots.map((minute,i)=><button type="button" key={minute} data-mcp-day={day+':'+minute} className={'ww-time-slot '+(i%2===1?'ww-time-hour':'')+(target===day+':'+minute?' ww-time-target':'')} style={{top:px(minute-start),height:px(Math.min(30,end-minute))}} disabled={past||busy} onClick={()=>onNewTask?.(day,minute)} {...dayDrop(day,minute)} aria-label={'Create task '+day+' at '+clockLabel(minute)}><span><Plus size={12}/> Add task</span></button>)}
        {past&&<div className="ww-time-locked"><Lock size={13}/> Past day</div>}
        {!groupingReady&&timed.map(({task,start:at,end:finish,column,columns:count})=><div key={'loading:'+task.id} role="status" aria-label="Loading planned work" className="ww-time-card ww-kind-other" style={{top:px(at-start)+2,height:Math.max(16,px(finish-at)-3),left:'calc('+100*column/count+'% + 2px)',width:'calc('+100/count+'% - 4px)'}}><div className="cb-skeleton-bar" style={{height:10,width:'75%'}}/></div>)}
        {groupingReady&&timed.map(({task:t,start:at,end:finish,column,columns:count})=>{const duration=resize?.id===t.id?resize.minutes:estimate(t);const blockEnd=resize?.id===t.id?at+resize.minutes:finish;const compact=blockEnd-at<=60;const late=dueFor(t)&&dueFor(t)<day;return <div key={t.id} className={'ww-time-card ww-kind-'+taskColour(t)+(compact?' ww-time-compact':'')+(blockEnd-at<=30?' ww-time-short':'')+(selected.includes(t.id)?' ww-time-selected':'')} data-task={t.id} style={{top:px(at-start)+2,height:Math.max(16,px(blockEnd-at)-3),left:'calc('+100*column/count+'% + 2px)',width:'calc('+100/count+'% - 4px)'}} {...taskProps(t,day)}>
          <div className="ww-time-card-head">{check(t)}<span title={t.client_name}>{t.client_name}</span>{t.planned_reminder_enabled&&<Bell size={11} aria-label="Reminder enabled"/>}<GripVertical size={12}/></div><button type="button" className="ww-time-card-open" disabled={busy||past} onClick={()=>openEditor(t,day)} title={t.client_name+' · '+t.name+' · '+(t.task_type||'Other')+' · '+clockLabel(at)+(duration?' – '+clockLabel(at+duration):' (no estimate)')}><strong>{t.name}</strong><small>{clockLabel(at)}{duration?'–'+clockLabel(at+duration):' · No estimate'}</small><small className="ww-time-source">{source(t)}{late?' · Planned late':''}</small></button>
          {!past&&!busy&&<div role="presentation" className="ww-time-resize" title="Drag to change the estimate; or click the task to edit" onPointerDown={e=>resizeStart(e,t,day)} onDragStart={e=>e.preventDefault()}/>}
        </div>})}
      </div>})}
    </div></div>
    <div className="ww-time-legend">{TASK_COLOURS.map(([k,title])=><span key={k} className={'ww-kind-'+k}><i/>{title}</span>)}</div>
  </div>{editorModal}</>;
}
