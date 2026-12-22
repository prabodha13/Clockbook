import {readNavigation, saveNavigation, allowedPlannerTab} from './navigationMemory.js';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Calendar, GripVertical, Search, Lock, Maximize2, Plus, CircleHelp, LayoutGrid, PanelLeftClose, PanelLeftOpen, Play, Timer} from 'lucide-react';
import {api, getToken} from './api.js';
import {userLocalClock} from './DashboardEnhancements.jsx';
import {groupQueuedTasks, indexQueuedPlannerWork, matchesDashboardSearch, readQueueExpansion, saveQueueExpansion} from './dashboardTodoGroups.js';
import {shiftDay, mondayOf, weekDays, partitionWork, relativeWeekLabel, planningDestinations, missedPlanDate, outstandingPlannedWork, deadlineStatus, earliestDeadline, groupScheduledByDeadline, isActivePlannedTask, isRecordedCalendarTask, calendarColumnsWithRecordedWork} from './workweekDates.js';
import './workweek.css';
import {taskColour,localMinuteOfDay,meetingConflict,MEETING_CONFLICT_MESSAGE,releaseCompletedMeetingTime,releaseExpiredMeetingTime} from './workweekCalendar.js';
import {useWorkweekSnapshot} from './useWorkweekSnapshot.js';
import WorkweekCalendar from './WorkweekCalendar.jsx';
import './workweekCalendar.css';
import KarbonWorkPreview from './KarbonWorkPreview.jsx';
import PlannerTour from './PlannerTour.jsx';
import PlannerDropdown,{PlannerWeekNavigation} from './PlannerDropdown.jsx';
import McpProposalReview, {McpProposalNav} from './McpProposalReview.jsx';

const AVAILABLE='available';
const dateLabel=(day, opts={day:'numeric',month:'short'})=>new Intl.DateTimeFormat('en-GB',{...opts,timeZone:'UTC'}).format(new Date(`${day}T12:00:00Z`));
function PlannerSkeleton({rows=1}) {
  return <div role="status" aria-label="Loading Planner work" aria-busy="true" className="cb-skeleton-list" style={{borderTop:0}}>{Array.from({length:rows},(_,i)=><div className="ww-client" key={i} aria-hidden="true" style={{padding:'12px 10px',display:'flex',alignItems:'center',gap:8}}><div className="cb-skeleton-bar" style={{width:12,height:12,flexShrink:0}}/><div className="cb-skeleton-main"><div className="cb-skeleton-bar" style={{width:'85%',height:13}}/><div className="cb-skeleton-bar" style={{width:'45%',height:10}}/></div></div>)}</div>;
}
// Same skeleton primitives as the rest of ClockBook, with Planner-shaped
// placeholders while integration permissions are being loaded.
export function PlannerLoadingSkeleton({pageScope=""}){
  const pref=readNavigation(pageScope),collapsed=pref.plannerBacklogCollapsed===true,days=pref.plannerWeekends?7:5;
  const bar=(width,height=12)=><span className="cb-skeleton-bar" style={{width,height}}/>;
  return <div className="cb-page ww-page ww-unified-planner ww-loading-planner" role="status" aria-busy="true" aria-label="Loading Planner">
    <header className="ww-compact-head"><div className="cb-page-title cb-serif">Planner</div><div className="ww-main-tabs" aria-hidden="true">{bar(64,16)}{bar(82,16)}</div><div className="pt-head-actions" aria-hidden="true">{bar(95,30)}</div></header>
    <div className="ww-compact-toolbar" aria-hidden="true"><div className="ww-week-nav">{bar(30,34)}{bar(200,34)}{bar(30,34)}{bar(76,34)}</div><div className="ww-compact-tools">{bar(220,34)}{bar(110,34)}</div></div>
    <div className={'ww-layout'+(collapsed?' ww-layout-collapsed':'')} aria-hidden="true">
      <aside className="ww-backlog"><div className="ww-lane ww-loading-available">{collapsed?bar(22,25):<>{bar('72%',16)}{[0,1,2].map(i=><div className="ww-loading-item" key={i}>{bar('85%')}{bar('55%',10)}</div>)}</>}</div></aside>
      <div className="ww-time-calendar ww-loading-calendar"><div className="ww-loading-grid" style={{'--ww-loading-days':days}}><div className="ww-loading-axis">{bar(26,12)}</div>{Array.from({length:days},(_,i)=><div className="ww-loading-day" key={i}><div className="ww-loading-day-head">{bar('65%')}{bar('42%',10)}{bar('48%',14)}</div><div className="ww-loading-day-body"><div className="cb-skeleton-bar ww-loading-slot-preview"/><div className="cb-skeleton-bar ww-loading-slot-preview ww-loading-slot-preview-later"/></div></div>)}</div></div>
    </div>
  </div>;
}
export default function Workweek({tasks,members,currentUser,now,isAdmin,onRefreshTasks,onTaskUpdate,periodLabel=()=>"",timeLabel=()=>"",trackedSeconds=()=>0,karbonEnabled=false,mcpProposalsAvailable=false,onKarbonUnavailable=()=>{},clients=[],onKarbonImported=()=>{},onKarbonRefreshTasks=()=>{},renderKarbonTaskForm=null,onNewTask=null,pageScope="",onStartTask=null,timerRunning=false,timerPending=false}) {
  const [savedNavigation]=useState(()=>readNavigation(pageScope));
  const initialTab=allowedPlannerTab(savedNavigation.plannerTab,{karbonEnabled,mcpProposalsAvailable});
  const [owner,setOwner]=useState(currentUser.id);
  const [karbonView,setKarbonView]=useState(initialTab==='karbon');
  const [proposalView,setProposalView]=useState(initialTab==='studio');
  const [tourActive,setTourActive]=useState(false);
  useEffect(()=>{if(!mcpProposalsAvailable&&proposalView){setProposalView(false);setTourActive(false);}},[mcpProposalsAvailable,proposalView]);
  const [tourKarbonInfo,setTourKarbonInfo]=useState(null);
  function tourView(next){
    // The tour changes views only. It does not stage, approve, or move work.
    setTourKarbonInfo(null);
    setPlannedView(next==='radar');
    setKarbonView(next==='karbon'&&karbonEnabled&&member.id===currentUser.id);
    setProposalView(next==='studio'&&mcpProposalsAvailable&&member.id===currentUser.id);
  }
  function finishTour(){setTourActive(false);if(karbonView||proposalView||plannedView)tourView('planner');}
  const [karbonQuery,setKarbonQuery]=useState('');
  const [karbonFilters,setKarbonFilters]=useState({status:'All work',deadline:'all',type:'all',start:'all',mapping:'all'});
  const [karbonClosedGroups,setKarbonClosedGroups]=useState({});
  useEffect(()=>{if(!karbonEnabled&&karbonView){setKarbonView(false);setTourActive(false);}},[karbonEnabled,karbonView]);
  const eligible=members.filter(m=>m.id!==currentUser.id && (currentUser.role==='super_admin'||(isAdmin && m.role!=='super_admin' && (!currentUser.pod_id || m.pod_id===currentUser.pod_id))));
  const member=eligible.find(m=>m.id===owner)||currentUser;
  const today=userLocalClock(new Date(now),member.timezone_name||"UTC").dayKey;
  const [week,setWeek]=useState(()=>mondayOf(savedNavigation.plannerWeek||today));
  const [plannedView,setPlannedView]=useState(initialTab==='planned'); const [customDay,setCustomDay]=useState('');
  const [weekends,setWeekends]=useState(savedNavigation.plannerWeekends);
  const [calendarView,setCalendarView]=useState(savedNavigation.plannerView!=='board');
  const [fullDay,setFullDay]=useState(savedNavigation.plannerFullDay);
  const [backlogCollapsed,setBacklogCollapsed]=useState(savedNavigation.plannerBacklogCollapsed===true);
  useEffect(()=>{
    // Never persist another employee's view or a temporary guided-tour screen.
    if(tourActive || member.id!==currentUser.id)return;
    const plannerTab=allowedPlannerTab(proposalView?'studio':karbonView?'karbon':plannedView?'planned':'week',{karbonEnabled,mcpProposalsAvailable});
    saveNavigation(pageScope,{plannerTab,plannerWeek:week,plannerWeekends:weekends,plannerView:calendarView?'calendar':'board',plannerBacklogCollapsed:backlogCollapsed,plannerFullDay:fullDay});
  },[pageScope,proposalView,karbonView,plannedView,week,weekends,calendarView,backlogCollapsed,fullDay,member.id,currentUser.id,karbonEnabled,mcpProposalsAvailable,tourActive]);
  const [query,setQuery]=useState(''); const [selection,setSelection]=useState([]);
  const [focusedTaskId,setFocusedTaskId]=useState(null);
  const [work,setWork]=useState([]); const [loadedOwner,setLoadedOwner]=useState(null); const [workFailedOwner,setWorkFailedOwner]=useState(null); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  const [detailId,setDetailId]=useState(null);
  const [expandedLane,setExpandedLane]=useState(null); const [modalDay,setModalDay]=useState('');
  const preferenceKey=`clockbook.workweek.expansion.v1:${currentUser.tenant_id||''}:${currentUser.id}`;
  const [expansion,setExpansion]=useState(()=>{try{return readQueueExpansion(window.sessionStorage,preferenceKey);}catch{return {};}});
  useEffect(()=>{try{saveQueueExpansion(window.sessionStorage,preferenceKey,expansion);}catch{}},[preferenceKey,expansion]);
  const dialogRef=useRef(null);
  const modalOpen=expandedLane!==null;
  useEffect(()=>{const el=dialogRef.current;if(modalOpen&&el&&!el.open)el.showModal();else if(!modalOpen&&el?.open)el.close();},[modalOpen]);
  const [dragOver,setDragOver]=useState(''); const [destination,setDestination]=useState('');
  const lock=useRef(false); const drag=useRef([]); const availableDrag=useRef(false); const alive=useRef(true);
  const dragIds=useCallback(()=>drag.current,[]);
  const dragFromAvailable=useCallback(()=>availableDrag.current,[]);
  const endDrag=useCallback(()=>{drag.current=[];availableDrag.current=false;setDragOver('');},[]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const own=tasks.filter(t=>t.owner_id===member.id && t.status==='todo');
  const idsKey=JSON.stringify(own.map(t=>t.id).sort());
  // Do not render unlinked task rows before the Planner relationships arrive.
  // Keep the existing snapshot during same-owner refreshes to avoid regrouping flicker.
  const groupingReady=loadedOwner===member.id;
  useEffect(()=>{if(karbonView)return;let active=true;const token=getToken();api.getPlanner().then(d=>{if(active&&token===getToken()){setWork(d?.work_items||[]);setLoadedOwner(member.id);setWorkFailedOwner(null);}}).catch(()=>{if(active&&token===getToken()){setWork([]);setLoadedOwner(member.id);setWorkFailedOwner(member.id);}});return()=>{active=false;};},[member.id,idsKey,karbonView]);
  const index=useMemo(()=>indexQueuedPlannerWork(work,JSON.parse(idsKey),[member.id]),[work,idsKey,member.id]);
  const currentMonday=mondayOf(today);
  const weekLabel=relativeWeekLabel(week,today);
  const destinations=planningDestinations(plannedView?currentMonday:week,today);
  const days=weekDays(week); const filtered=own.filter(t=>matchesDashboardSearch(t,query,index.get(t.id)));
  const {columns,available,missed}=partitionWork(filtered,days,today);
  const recordedCalendar=tasks.filter(t=>t.owner_id===member.id&&isRecordedCalendarTask(t)&&days.includes(t.execution_date));
  const recordedIdsKey=JSON.stringify(recordedCalendar.map(t=>t.id).sort());
  const calendarIndex=useMemo(()=>indexQueuedPlannerWork(work,[...JSON.parse(idsKey),...JSON.parse(recordedIdsKey)],[member.id]),[work,idsKey,recordedIdsKey,member.id]);
  const calendarColumns=calendarColumnsWithRecordedWork(columns,recordedCalendar.filter(t=>matchesDashboardSearch(t,query,calendarIndex.get(t.id))));
  const forcedWeekend=days.slice(5).includes(today) || days.slice(5).some(day=>columns[day].length>0||(calendarView&&calendarColumns[day].some(isActivePlannedTask)));
  const showWeek=!plannedView&&!karbonView&&!proposalView;
  const showCalendar=calendarView&&showWeek;
  const calendarKey=JSON.stringify([pageScope,member.id,week]);
  const summaryChangeKey=useMemo(()=>JSON.stringify(tasks.filter(t=>t.owner_id===member.id).map(t=>[t.id,t.status,t.execution_date,t.estimated_minutes,t.segments])),[tasks,member.id]);
  const summary=useWorkweekSnapshot({key:calendarKey,enabled:showCalendar,changeKey:summaryChangeKey,load:()=>api.getWorkweekSummary(member.id,week)});
  // A calendar's first scoped load is different from a background refresh.
  // Never flash a blank grid or false empty state while those requests resolve.
  const weekLoading=!groupingReady||(showCalendar&&summary.loading&&!summary.data);
  const ownCalendar=member.id===currentUser.id;
  const calendarSnapshot=useWorkweekSnapshot({key:calendarKey,enabled:showWeek&&ownCalendar&&!!member.google_calendar_connected,load:()=>api.getWorkweekCalendar(week),interval:120000});
  // Re-evaluate at minute boundaries so expiration works without a page refresh,
  // but do not trigger new capacity/calendar requests on every live timer tick.
  const meetingExpiryNow=Math.floor(now/60000)*60000;
  const calendarEvents=useMemo(()=>{
    if(!ownCalendar)return {};
    const booked=calendarSnapshot.data?.days||{};
    const early=releaseCompletedMeetingTime(booked,tasks,member.id,today,member.timezone_name);
    return calendarSnapshot.error?early:releaseExpiredMeetingTime(early,tasks,member.id,today,meetingExpiryNow);
  },[calendarSnapshot.data,calendarSnapshot.error,tasks,ownCalendar,member.id,today,member.timezone_name,meetingExpiryNow]);
  const calendarStatus=!ownCalendar?'own-only':!member.google_calendar_connected||calendarSnapshot.data?.connected===false?'disconnected':calendarSnapshot.error?'error':calendarSnapshot.loading&&!calendarSnapshot.data?'loading':'ready';
  // Strip event titles and IDs after releasing completed meeting tails. The preview reuses the successful Google
  // snapshot and never makes another Google request when tasks change.
  const capacityBusy=useMemo(()=>Object.fromEntries(days.map(day=>[day,
    (calendarEvents[day]||[]).filter(event=>!event.reservation_released).map(event=>[event.start_minute,event.end_minute])
      .sort((a,b)=>a[0]-b[0]||a[1]-b[1])])),[calendarEvents,week]);
  const verifiedCalendar=calendarStatus==='ready'&&!!calendarSnapshot.data?.connected;
  const canPreview=ownCalendar&&(verifiedCalendar||calendarStatus==='disconnected'||calendarStatus==='error');
  const previewBusy=verifiedCalendar?capacityBusy:Object.fromEntries(days.map(day=>[day,[]]));
  const capacityKey=JSON.stringify([calendarKey,verifiedCalendar,previewBusy]);
  const capacity=useWorkweekSnapshot({key:capacityKey,enabled:showCalendar&&canPreview,
    changeKey:summaryChangeKey,load:()=>api.getWorkweekPlanningCapacity(week,previewBusy,verifiedCalendar),interval:60000});
  const capacityStatus=!canPreview?calendarStatus:capacity.error?'error':capacity.data?(capacity.loading?'refreshing':'ready'):'loading';
  const scheduledWeekend=days.slice(5).some(day=>capacity.data?.days?.[day]?.scheduled_minutes>0);
  const showWeekend=weekends||forcedWeekend||scheduledWeekend;
  const boardDays=showWeekend?days:days.slice(0,5);
  const localMinute=localMinuteOfDay(now,member.timezone_name);
  const focusedTask=showCalendar&&focusedTaskId?boardDays.flatMap(d=>calendarColumns[d]||[]).find(t=>t.id===focusedTaskId&&(t.status==='todo'||t.status==='paused')&&t.execution_date>=today):null;
  const focusSeconds=focusedTask?Math.max(0,Math.floor(Number(trackedSeconds(focusedTask))||0)):0;
  const focusClock=[Math.floor(focusSeconds/3600),Math.floor(focusSeconds/60)%60,focusSeconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  // Selection visibility is separate from permission to start. Another
  // running timer or a future date must not hide the selected task's clock.
  const showSelectedClock=!!(focusedTask&&groupingReady&&!weekLoading);
  const canStartSelected=!!(showSelectedClock&&focusedTask.execution_date===today&&ownCalendar&&onStartTask&&!busy&&!timerPending);
  const selectedStartHint=!focusedTask?'Select a planned task':!ownCalendar?'Only the assigned employee can start this task':focusedTask.execution_date!==today?'Start is available on the planned date':!onStartTask?'Starting is unavailable in this view':timerPending?'Wait for the current timer action':busy?'Wait for planning changes to finish':timerRunning?'Start or resume this task and automatically pause your current timer':focusedTask.status==='paused'?'Resume selected task':'Start selected task';
  function focusCalendarTask(id){setSelection([]);setDestination('');setFocusedTaskId(id);}

  const planned=outstandingPlannedWork(filtered);
  const selected=selection.filter(id=>own.some(t=>t.id===id));
  function navigateWeek(day){setFocusedTaskId(null);setKarbonView(false);setProposalView(false);setExpandedLane(null);if(plannedView)setSelection([]);setPlannedView(false);setCustomDay('');setWeek(mondayOf(day));setDestination('');setDetailId(null);setDragOver('');}
  function changeOwner(id){setFocusedTaskId(null);setKarbonView(false);setProposalView(false);setExpandedLane(null);setOwner(id);setCustomDay('');setDetailId(null);setSelection([]);setDestination('');setError('');const m=eligible.find(x=>x.id===id)||currentUser;setWeek(mondayOf(userLocalClock(new Date(now),m.timezone_name||"UTC").dayKey));}
  function toggle(ids){setFocusedTaskId(null);setSelection(prev=>ids.every(id=>prev.includes(id))?prev.filter(id=>!ids.includes(id)):[...new Set([...prev,...ids])]);}
  async function move(ids,day,slot={}){
    if(lock.current||!ids.length||!day||(day!==AVAILABLE&&day<today))return false;
    const active=ids.length===1?recordedCalendar.find(t=>t.id===ids[0]&&isActivePlannedTask(t)):null;
    if(active&&(!showCalendar||!canDropCalendarSlot(ids,day,slot.planned_start_minute)||Object.keys(slot).some(k=>k!=='planned_start_minute'))){
      setError('Started work can only be moved to another time on its existing planned day.');return false;
    }
    const rows=active?[active]:own.filter(t=>ids.includes(t.id)); if(rows.length!==ids.length)return false;
    const late=active||day===AVAILABLE?[]:rows.filter(t=>dueFor(t)&&dueFor(t)<day);
    if(late?.length&&!window.confirm(`${late.length} task(s) would be planned after their deadline. Continue?`))return false;
    if(day!==AVAILABLE&&ownCalendar&&rows.some(t=>{
      const start=Object.hasOwn(slot,'planned_start_minute')?slot.planned_start_minute:t.execution_date===day?t.planned_start_minute:null;
      const duration=Object.hasOwn(slot,'estimated_minutes')?slot.estimated_minutes:t.estimated_minutes;
      return meetingConflict(calendarEvents[day],start,duration);
    })&&!window.confirm(MEETING_CONFLICT_MESSAGE))return false;
    lock.current=true;setBusy(true);setError('');const token=getToken();
    try {const updated=active?[await api.moveActiveWorkweekSlot({task_id:active.id,execution_date:day,expected_owner_id:member.id,planned_start_minute:slot.planned_start_minute})]:await api.moveWorkweek({task_ids:ids,execution_date:day===AVAILABLE?null:day,expected_owner_id:member.id,...slot});
      if(!alive.current||token!==getToken())return;
      updated.forEach(onTaskUpdate);
      if(day===AVAILABLE)setFocusedTaskId(prev=>ids.includes(prev)?null:prev);
      setSelection(prev=>prev.filter(id=>!ids.includes(id)));setDestination('');setCustomDay('');
      try{await onRefreshTasks();}catch{if(alive.current)setError('Plan saved. Refresh to confirm the latest tasks.');}
      return true;
    }catch(e){if(alive.current&&token===getToken())setError(e.message||'Could not move work. Refresh and retry.');return false;}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function returnToKarbon(w){
    if(lock.current||busy||!karbonEnabled||member.id!==currentUser.id||!w.karbonWorkKey)return;
    const all=work.find(parent=>parent.id===w.id);
    if(!all||all.tasks.some(t=>t.status!=='todo'||t.actual_hours>0)||!window.confirm(`Return ${w.name} to Karbon work? All ${all.tasks.length} linked imported tasks across Planner will be removed if completely unstarted. Original Karbon work and its status remain unchanged.`))return;
    lock.current=true;setBusy(true);setError('');const token=getToken();
    try{
      const returned=await api.returnKarbonPlannerWork(w.karbonWorkKey);
      if(!alive.current||token!==getToken())return;
      const ids=returned.returned_task_ids||[];
      setSelection(prev=>prev.filter(id=>!ids.includes(id)));
      setDetailId(null);
      try{await onKarbonRefreshTasks();if(alive.current&&token===getToken())setWork(prev=>prev.filter(parent=>parent.id!==w.id));}
      catch{if(alive.current&&token===getToken())setError('Work returned. Refresh Planner before continuing.');}
    }catch(e){if(alive.current&&token===getToken())setError(e.message||'Return could not be confirmed. Refresh before retrying.');}
    finally{lock.current=false;if(alive.current&&token===getToken())setBusy(false);}
  }
  function canDropCalendarSlot(ids,day,minute){
    const moving=recordedCalendar.find(t=>ids.includes(t.id));
    if(!moving)return true;
    return ids.length===1&&isActivePlannedTask(moving)&&moving.execution_date===day&&day>=today&&Number.isInteger(minute)&&minute>=0&&minute<1440;
  }
  function startDrag(e,ids,fromAvailable=false){e.stopPropagation();if(busy){e.preventDefault();return;}drag.current=ids;availableDrag.current=fromAvailable;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',ids.join(','));}
  // Both the expanded and collapsed Available work panels are drop targets.
  // Only the current owner's queued tasks can enter the backlog or board lanes.
  const canDropLane=(ids,day)=>!busy&&groupingReady&&ids.length>0&&!!day&&(day===AVAILABLE||day>=today)&&ids.every(id=>own.some(t=>t.id===id));
  function drop(e,day){const ids=drag.current.slice(),allowed=canDropLane(ids,day);e.preventDefault();e.stopPropagation();endDrag();if(allowed)move(ids,day);}
  const dropProps=day=>({onDragOver:e=>{if(canDropLane(drag.current,day)){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';setDragOver(day);}else{setDragOver('');}},onDragLeave:e=>{if(!e.relatedTarget?.nodeType||!e.currentTarget.contains(e.relatedTarget))setDragOver('');},onDrop:e=>drop(e,day)});
  const validParent=t=>{const p=index.get(t.id);return p?.clientId===t.client_id?p:null;};
  const dueFor=t=>validParent(t)?.dueDate||'';
  const calendarDueFor=t=>{const parent=calendarIndex.get(t.id);return parent?.clientId===t.client_id?parent.dueDate||'':'';};
  const radarBuckets=plannedView&&groupingReady&&workFailedOwner!==member.id
    ?groupScheduledByDeadline(planned,today,dueFor).filter(bucket=>bucket.items.length):[];
  const sorted=rows=>[...rows].sort((a,b)=>(dueFor(a)||'9999').localeCompare(dueFor(b)||'9999')||a.name.localeCompare(b.name));
  function workPeriod(w){
    const a=w.periodStart,b=w.periodEnd;if(!a||!b)return '';
    const first=a.endsWith('-01'),last=shiftDay(b,1).endsWith('-01');
    let label;
    if(a===b)label=dateLabel(a,{day:'numeric',month:'short',year:'numeric'});
    else if(first&&last&&a.slice(0,7)===b.slice(0,7))label=dateLabel(a,{month:'long',year:'numeric'});
    else if(a.endsWith('-01-01')&&b.endsWith('-12-31')&&a.slice(0,4)===b.slice(0,4))label=a.slice(0,4);
    else label=`${dateLabel(a,{day:'numeric',month:'short',...(a.slice(0,4)!==b.slice(0,4)?{year:'numeric'}:{})})} – ${dateLabel(b,{day:'numeric',month:'short',year:'numeric'})}`;
    return String(w.name||'').toLowerCase().includes(label.toLowerCase())?'':label;
  }
  function deadline(day, plannedDate){if(!day)return null;const status=deadlineStatus(day,today,plannedDate);return <small className={status.late||status.overdue?'ww-overdue':status.soon?'ww-risk':''}>{status.overdue?'Overdue · ':day===today?'Due today · ':day===shiftDay(today,1)?'Due tomorrow · ':'Due '}{plannedView?dateLabel(day,{day:'numeric',month:'short',year:'numeric'}):dateLabel(day)}{status.late>0&&<span className="ww-late-label">Planned {status.late} day{status.late===1?'':'s'} late</span>}</small>}
  function groupPlannedDates(rows){
    const dates=[...new Set(rows.map(t=>t.execution_date).filter(Boolean))].sort();
    if(!dates.length)return null;
    const format=day=>dateLabel(day,{day:'numeric',month:'short',year:'numeric'});
    return <small>Planned: {format(dates[0])}{dates.length>1?' – '+format(dates.at(-1)):''}</small>;
  }
  function groupDeadline(rows){const due=earliestDeadline(rows,dueFor);const dates=rows.map(t=>t.execution_date).filter(Boolean).sort();return deadline(due,dates.at(-1));}
  function expansionProps(key,defaultOpen){return {open:query.trim()?true:(expansion[key]??defaultOpen),onToggle:e=>{const open=e.currentTarget.open;if(e.target!==e.currentTarget||query.trim()||open===(expansion[key]??defaultOpen))return;setExpansion(prev=>({...prev,[key]:open}));}};}
  function selectGroup(ids,label){return <label className="ww-select-work"><input type="checkbox" checked={ids.every(id=>selected.includes(id))} onChange={()=>toggle(ids)} disabled={busy}/> Select all {label}</label>}
  function taskRow(t,inModal=false){const parent=validParent(t);const show=detailId===t.id;return <div className={"ww-task ww-kind-"+taskColour(t)} key={t.id} draggable={!busy&&!inModal} onDragStart={inModal?undefined:e=>startDrag(e,selected.includes(t.id)?selected:[t.id],!t.execution_date)} onDragEnd={endDrag}>{!inModal&&<GripVertical size={17} aria-hidden="true"/>}<input type="checkbox" aria-label={`Select ${t.name}`} checked={selected.includes(t.id)} onChange={()=>toggle([t.id])} disabled={busy}/><div className="ww-task-text"><button type="button" className="ww-task-name" aria-expanded={show} onClick={()=>setDetailId(show?null:t.id)}>{t.name}</button>{plannedView&&t.execution_date&&<small>Planned: {dateLabel(t.execution_date,{day:'numeric',month:'short',year:'numeric'})}</small>}{t.bank_account_name&&<small>{t.bank_account_name}</small>}{plannedView&&deadline(parent?.dueDate,t.execution_date)}{!parent&&periodLabel(t)&&<small>{periodLabel(t)}</small>}{trackedSeconds(t)>0&&<small>{timeLabel(t)} recorded</small>}{missedPlanDate(t,today)&&<small className="ww-risk">Missed plan · {dateLabel(missedPlanDate(t,today))}</small>}{plannedView&&<button type="button" className="cb-btn ww-bring-forward" disabled={busy||t.execution_date===today} onClick={()=>move([t.id],today)}>Move to today</button>}{show&&<div className="ww-task-details"><small>Role: {t.role||'Not specified'}</small><small>Task type: {t.task_type||'Not specified'}</small>{parent?.releaseDate&&<small>Released: {dateLabel(parent.releaseDate)}</small>}{parent?.periodStart&&parent?.periodEnd&&<small>Period: {dateLabel(parent.periodStart)} – {dateLabel(parent.periodEnd,{day:'numeric',month:'short',year:'numeric'})}</small>}{t.execution_date&&<small>Planned: {dateLabel(t.execution_date)}</small>}{deadline(parent?.dueDate,t.execution_date)}{onStartTask&&member.id===currentUser.id&&t.owner_id===currentUser.id&&t.execution_date===today&&<button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>{if(inModal)setExpandedLane(null);onStartTask(t);}}><Play size={13}/>Start task</button>}</div>}</div></div>}
  function groupHandle(ids,label,fromAvailable=false){return <span className="ww-group-handle" draggable={!busy} title={`Drag ${label} in this section`} onClick={e=>{e.preventDefault();e.stopPropagation();}} onDragStart={e=>startDrag(e,ids,fromAvailable)} onDragEnd={e=>{e.stopPropagation();endDrag();}}><GripVertical size={17} aria-hidden="true"/></span>}
  function missedCount(rows){const count=rows.filter(t=>missedPlanDate(t,today)).length;return count>0?<small className="ww-risk">{count} missed plan{count===1?'':'s'}</small>:null;}
  function groups(rows,scope="planned"){if(!groupingReady)return <PlannerSkeleton rows={Math.max(1,Math.min(rows.length||2,3))}/>;const inModal=scope.startsWith("expanded:");return groupQueuedTasks(sorted(rows),index).map(g=><details className="ww-client" key={g.key} {...expansionProps(`${member.id}:${scope}:${g.key}`,true)}><summary>{!inModal&&groupHandle(g.items.map(t=>t.id),'client tasks',scope===AVAILABLE)}<span>{g.name}</span><small>{g.items.length} {g.items.length===1?'task':'tasks'}</small>{missedCount(g.items)}{g.items.some(t=>dueFor(t)&&dueFor(t)<today)&&<small className="ww-overdue">Overdue</small>}</summary>{selectGroup(g.items.map(t=>t.id),'client tasks')}{g.work.map(w=><details className={`ww-work ${w.items.some(t=>{const d=deadlineStatus(dueFor(t),today,t.execution_date);return d.late||d.overdue;})?"ww-work-late":w.items.some(t=>deadlineStatus(dueFor(t),today,t.execution_date).soon)?"ww-work-soon":""}`} key={w.key} {...expansionProps(`${member.id}:${scope}:${w.key}`,false)}><summary>{inModal?<input className="ww-summary-check" type="checkbox" aria-label={`Select all tasks in ${w.name}`} checked={w.items.every(t=>selected.includes(t.id))} ref={el=>{if(el)el.indeterminate=w.items.some(t=>selected.includes(t.id))&&!w.items.every(t=>selected.includes(t.id));}} onClick={e=>e.stopPropagation()} onChange={()=>toggle(w.items.map(t=>t.id))} disabled={busy}/>:groupHandle(w.items.map(t=>t.id),'work item tasks',scope===AVAILABLE)}<span>{w.name}</span><small>{w.items.length} {w.items.length===1?'task':'tasks'}</small><div className="ww-work-meta">{workPeriod(w)&&<small>{workPeriod(w)}</small>}{groupDeadline(w.items)}{plannedView&&groupPlannedDates(w.items)}{missedCount(w.items)}</div></summary>{!inModal&&selectGroup(w.items.map(t=>t.id),'work item tasks')}{karbonEnabled&&member.id===currentUser.id&&w.karbonWorkKey&&<button type="button" className="cb-btn cb-btn-sm" disabled={busy||w.links.some(t=>t.status!=='todo')||work.find(parent=>parent.id===w.id)?.tasks.some(t=>t.actual_hours>0)} title="Return the complete imported work group; protected history cannot be removed" onClick={()=>returnToKarbon(w)}>Return to Karbon</button>}{w.items.map(t=>taskRow(t,inModal))}</details>)}{g.independent.map(t=>taskRow(t,inModal))}</details>);}
  function openLane(key){setSelection([]);setModalDay(key===AVAILABLE?today:'');setDetailId(null);setExpandedLane(key);}
  function closeLane(){if(busy)return;setExpandedLane(null);setSelection([]);setModalDay('');}
  const modalRows=expandedLane===AVAILABLE?available:expandedLane==='missed'?missed:(columns[expandedLane]||[]);
  const modalSelected=selected.filter(id=>modalRows.some(t=>t.id===id));
  const modalLate=modalDay&&modalDay!==AVAILABLE?modalRows.filter(t=>modalSelected.includes(t.id)&&dueFor(t)&&dueFor(t)<modalDay).length:0;
  function lane(day,title,rows){const past=day&&day<today;return <section key={day||'available'} className={`ww-lane ${past?'ww-past':''} ${dragOver===(day||AVAILABLE)&&!past?'ww-drop':''} ${day===today?'ww-today':''} ${!day?'ww-available':''}`} {...(!day?{title:'Drop unstarted planned tasks here to remove their planned date and time'}:{})} {...(past?{}:dropProps(day||AVAILABLE))}><div className="ww-lane-heading"><div className="ww-lane-head"><strong>{title}</strong><small>{groupingReady?<>{rows.length} {rows.length===1?'task':'tasks'}</>:<span className="cb-skeleton-bar ww-loading-count" aria-hidden="true"/>}</small>{!day&&<button type="button" className="ww-expand" aria-label="Collapse available work" title="Collapse available work" onClick={()=>setBacklogCollapsed(true)}><PanelLeftClose size={14}/></button>}{day&&<button type="button" className="ww-expand" aria-label={`Expand ${title}`} title={`Expand ${title}`} onClick={()=>openLane(day)}><Maximize2 size={15}/></button>}</div>{day&&<small className="ww-day-date">{dateLabel(day)}{day===today?' · Today':''}</small>}</div><div className="ww-lane-body">{!past&&onNewTask&&<button type="button" className="ww-time-add-day ww-context-add" aria-label={day?'Create task for '+day:'Add task to Available work'} disabled={busy} onClick={()=>day?onNewTask({day,minute:null,ownerId:member.id,calendarBusy:ownCalendar?calendarEvents[day]||[]:[]}):onNewTask()}><Plus size={12}/> Add task</button>}{groups(rows,day||AVAILABLE)}{groupingReady&&!rows.length&&<div className="ww-empty">{past?<><Lock size={15}/> Past day</>:day?'Drop work here':dragOver===AVAILABLE?'Release to return to Available work':'Drop planned work here to return it to Available work'}</div>}</div></section>}
  const tour=<PlannerTour active={tourActive} calendarView={calendarView} karbonView={karbonView} karbonEnabled={karbonEnabled&&member.id===currentUser.id} studioView={proposalView} studioEnabled={mcpProposalsAvailable&&member.id===currentUser.id} plannedView={plannedView} info={tourKarbonInfo} onViewChange={tourView} onFinish={finishTour}/>;
  const studioActive=proposalView&&mcpProposalsAvailable&&member.id===currentUser.id;
  const karbonActive=karbonView&&karbonEnabled&&member.id===currentUser.id;
  const weeklyActive=!plannedView&&!studioActive&&!karbonActive;
  function selectSection(section){
    if(busy)return;
    setFocusedTaskId(null);setExpandedLane(null);setSelection([]);setDestination('');setCustomDay('');setDetailId(null);setError('');
    setKarbonView(section==='karbon');setProposalView(section==='studio');setPlannedView(section==='radar');
  }
  // One stable navigation header for all Planner views. The dedicated views
  // keep their own filters, but never replace or resize these navigation tabs.
  const commonHead=<header className="ww-compact-head">
    <div className="cb-page-title cb-serif">Planner</div>
    <nav className="ww-week-tabs ww-main-tabs" aria-label="Planner sections">
      <button type="button" className="cb-btn" aria-pressed={weeklyActive} disabled={busy} onClick={()=>selectSection('week')}>My week</button>
      <button type="button" className="cb-btn" data-tour-radar-tab aria-pressed={plannedView} disabled={busy} onClick={()=>selectSection('radar')}>Work Radar</button>{karbonEnabled&&member.id===currentUser.id&&<button type="button" className="cb-btn" data-tour-karbon-tab aria-pressed={karbonActive} disabled={busy} onClick={()=>selectSection('karbon')}>Karbon work</button>}{mcpProposalsAvailable&&member.id===currentUser.id&&<McpProposalNav key={currentUser.id} active={studioActive} disabled={busy} onClick={()=>selectSection('studio')}/>}
    </nav>
    <div className="pt-head-actions"><div className="ww-planner-start-slot" style={{visibility:showSelectedClock?'visible':'hidden'}} aria-hidden={!showSelectedClock} title={selectedStartHint}><Timer size={16}/><span className="ww-planner-start-clock" aria-label="Selected task recorded time">{focusClock}</span><button type="button" className="cb-btn cb-btn-primary ww-planner-start" data-tour-calendar-start disabled={!canStartSelected} title={selectedStartHint} aria-label={focusedTask?(focusedTask.status==='paused'?'Resume ':'Start ')+focusedTask.name:'Start selected task'} onClick={()=>{if(canStartSelected)onStartTask(focusedTask);}}><Play size={13}/>{timerPending&&showSelectedClock?'Starting…':focusedTask?.status==='paused'?'Resume':'Start'}</button></div><button data-tour-launch type="button" className="cb-btn cb-btn-sm pt-launch" onClick={()=>{setBacklogCollapsed(false);setTourActive(true);}}><CircleHelp size={15}/>Take a tour</button></div>
  </header>;
  if(studioActive)return <div className="cb-page ww-page ww-unified-planner">{tour}{commonHead}<div className="ww-dedicated-content kw-dedicated-page mcp-dedicated-page"><McpProposalReview pageScope={pageScope} key={currentUser.id} today={today} tasks={tasks} workIndex={index} groupingReady={groupingReady} ownerId={currentUser.id} onApplied={onRefreshTasks}/></div></div>;
  if(karbonActive)return <div className="cb-page ww-page ww-unified-planner">{tour}{commonHead}<div className="ww-dedicated-content kw-dedicated-page"><KarbonWorkPreview onTourInfo={tourActive?setTourKarbonInfo:undefined} today={today} query={karbonQuery} onQueryChange={setKarbonQuery} filters={karbonFilters} setFilters={setKarbonFilters} closedGroups={karbonClosedGroups} setClosedGroups={setKarbonClosedGroups} clients={clients} onImported={onKarbonImported} onRefreshTasks={onKarbonRefreshTasks} renderTaskForm={renderKarbonTaskForm} onUnavailable={()=>{setTourActive(false);setKarbonView(false);onKarbonUnavailable();}}/></div></div>;
  return <div className="cb-page ww-page ww-unified-planner">{tour}{commonHead}
  <div className="ww-toolbar ww-compact-toolbar">
    <PlannerWeekNavigation week={week} today={today} onNavigate={navigateWeek}/>
    <div className="ww-compact-tools"><div className="ww-search"><Search size={15}/><input aria-label="Search work" placeholder="Search client or task" value={query} onChange={e=>setQuery(e.target.value)}/></div>{isAdmin&&eligible.length>0&&<select className="ww-input ww-owner-select" aria-label="Employee" value={member.id} disabled={busy} onChange={e=>changeOwner(e.target.value)}><option value={currentUser.id}>My work</option>{eligible.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      <PlannerDropdown className="ww-layout-dropdown" tour label={<>{calendarView?<Calendar size={15}/>:<LayoutGrid size={15}/>}<span>{calendarView?'Calendar':'Board'}</span></>}>{close=><><small className="ww-menu-heading">Layout</small>{[[true,'Calendar'],[false,'Board']].map(([value,name])=><button key={name} type="button" className="ww-menu-choice" aria-pressed={calendarView===value} onClick={()=>{setFocusedTaskId(null);setCalendarView(value);if(plannedView)selectSection('week');close();}}>{name}{calendarView===value&&<span>✓</span>}</button>)}<div className="ww-menu-divider"/><small className="ww-menu-heading">Display</small><label className="ww-menu-check"><input type="checkbox" checked={showWeekend} disabled={forcedWeekend||scheduledWeekend} onChange={e=>setWeekends(e.target.checked)}/>Show weekends</label><label className="ww-menu-check"><input type="checkbox" checked={fullDay} onChange={e=>setFullDay(e.target.checked)} disabled={!calendarView}/>Full day (24 hours)</label></>}</PlannerDropdown>
    </div>
  </div>
  {error&&<div role="alert" className="ww-error">{error}</div>}
  {selected.length>0&&<div className="ww-bulk ww-floating-bulk" role="region" aria-label="Selected work actions"><strong>{selected.length} selected</strong><select className="ww-input" aria-label="Move selected tasks" value={destination} onChange={e=>setDestination(e.target.value)}><option value="">Move to...</option><option value={AVAILABLE}>Available work</option>{plannedView&&<option value="custom">Choose a date...</option>}{destinations.current.length>0&&<optgroup label={plannedView?'This week':weekLabel}>{destinations.current.map(d=><option key={d} value={d}>{dateLabel(d,{weekday:'short',day:'numeric',month:'short'})}</option>)}</optgroup>}{destinations.next.length>0&&<optgroup label="Next week">{destinations.next.map(d=><option key={d} value={d}>{dateLabel(d,{weekday:'short',day:'numeric',month:'short'})}</option>)}</optgroup>}</select>{destination==='custom'&&plannedView&&<input className="ww-input" type="date" aria-label="New planned date" min={today} value={customDay} onChange={e=>setCustomDay(e.target.value)}/>}<button className="cb-btn cb-btn-primary" disabled={busy||!destination||(destination==='custom'?(!customDay||customDay<today):(destination!==AVAILABLE&&destination<today))} onClick={()=>move(selected,destination==='custom'?customDay:destination)}>Move</button>{plannedView&&<button className="cb-btn" disabled={busy} onClick={()=>move(selected,today)}>Move to today</button>}<button className="cb-btn" disabled={busy} onClick={()=>setSelection([])}>Deselect all</button></div>}
  {plannedView?<section className="ww-lane ww-planned-list"><div className="ww-lane-heading" data-tour-radar-heading data-tour-radar-move><div className="ww-lane-head"><strong>Work Radar</strong><small>{planned.length} {planned.length===1?'task':'tasks'}</small></div><small className="ww-day-date">All scheduled, unstarted work, grouped by deadline.</small></div><div className="ww-lane-body ww-radar-list" data-tour-radar-list>
    {!groupingReady?<PlannerSkeleton rows={Math.max(2,Math.min(planned.length,3))}/>:!planned.length?<div className="ww-empty">No scheduled work found. Assign work to a day in Planner to see it here.</div>:workFailedOwner===member.id?<><div className="ww-radar-unavailable" role="status">Deadline details could not be loaded. Your scheduled work is listed below; refresh to retry.</div>{groups(planned,'radar:unavailable')}</>:radarBuckets.map(bucket=><details key={bucket.key} className={`ww-radar-section ww-radar-${bucket.key}`} {...expansionProps(`${member.id}:radar:${bucket.key}`,radarBuckets.length===1||!['later','no-deadline'].includes(bucket.key))}>
      <summary><strong>{bucket.label}</strong><small>{bucket.items.length} {bucket.items.length===1?'task':'tasks'}</small></summary>
      <div className="ww-radar-items">{groups(bucket.items,`radar:${bucket.key}`)}</div>
    </details>)}
    </div></section>:<div className={"ww-layout"+(backlogCollapsed?" ww-layout-collapsed":"")}><aside className="ww-backlog">{backlogCollapsed?<div className={"ww-collapsed-backlog "+(dragOver===AVAILABLE?"ww-drop":"")} title="Drop unstarted planned tasks here to remove their planned date and time" {...dropProps(AVAILABLE)}><button type="button" className="cb-btn" title="Expand available work" aria-label="Expand available work" onClick={()=>setBacklogCollapsed(false)}><PanelLeftOpen size={16}/></button><span>{groupingReady?available.length:<span className="cb-skeleton-bar ww-loading-count" aria-hidden="true"/>}</span><span className="ww-vertical-label">{dragOver===AVAILABLE?"Drop to Available work":"Available work"}</span>{missed.length>0&&<span className="ww-risk" title="Missed planned work">{missed.length}</span>}</div>:<>{lane(null,'Available work',available)}{missed.length>0&&<section className="ww-lane"><div className="ww-lane-head"><strong className="ww-risk">Missed planned work</strong><small>{missed.length}</small><button type="button" className="ww-expand" aria-label="Expand missed planned work" onClick={()=>openLane("missed")}><Maximize2 size={15}/></button></div><div className="ww-lane-body">{groups(missed,"missed")}</div></section>}</>}</aside>{calendarView?<WorkweekCalendar preferenceScope={pageScope} days={boardDays} columns={calendarColumns} canDropSlot={canDropCalendarSlot} queuedTasks={own} dragFromAvailable={dragFromAvailable} today={today} busy={busy||weekLoading} groupingReady={groupingReady} initialLoading={weekLoading} selected={selected} toggle={toggle} onNewTask={onNewTask? (day,minute)=>onNewTask({day,minute,ownerId:member.id,calendarBusy:ownCalendar?calendarEvents[day]||[]:[]}):null} onMove={move} beginDrag={startDrag} endDrag={endDrag} dragIds={dragIds} dueFor={calendarDueFor} workIndex={calendarIndex} member={member} fullDay={fullDay} canSetReminder={member.id===currentUser.id} focusedTaskId={focusedTask?.id} onFocusTask={focusCalendarTask} dailySummary={summary.data?.days} summaryLoading={summary.loading&&!summary.data} summaryError={summary.error} calendarEvents={calendarEvents} calendarStatus={calendarStatus} planningCapacity={capacity.data?.days} capacityStatus={capacityStatus} localMinute={localMinute}/>:<div className="ww-calendar" style={{"--ww-days":boardDays.length}}>{boardDays.map(d=>lane(d,dateLabel(d,{weekday:'long'}),columns[d]||[]))}</div>}</div>}
  <dialog ref={dialogRef} className="ww-expanded-dialog" aria-labelledby="ww-expanded-title" onCancel={e=>{e.preventDefault();closeLane();}}>
    {modalOpen&&<><header className="ww-expanded-header"><div><h2 id="ww-expanded-title">{expandedLane===AVAILABLE?'Available work':expandedLane==='missed'?'Missed planned work':dateLabel(expandedLane,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</h2><small>{modalRows.length} tasks · Sorted by earliest deadline</small></div><button type="button" className="cb-btn" onClick={closeLane} disabled={busy}>Close</button></header>
    <div className="ww-expanded-search ww-search"><Search size={15}/><input aria-label="Search expanded work" placeholder="Search client or task" value={query} onChange={e=>setQuery(e.target.value)}/></div>
    {error&&<div role="alert" className="ww-error">{error}</div>}
    <div className="ww-expanded-body">{groups(modalRows,`expanded:${expandedLane}`)}{!modalRows.length&&<div className="ww-empty">No matching work in this section.</div>}</div>
    <footer className="ww-expanded-footer"><strong>{modalSelected.length} {modalSelected.length===1?'task':'tasks'} selected</strong><label>Move to <input className="ww-input" type="date" aria-label="Move expanded work to date" min={today} value={modalDay===AVAILABLE?'':modalDay} onChange={e=>setModalDay(e.target.value)} disabled={busy}/></label><button type="button" className="cb-btn" disabled={busy} onClick={()=>setModalDay(today)}>Today</button>{expandedLane!==AVAILABLE&&<button type="button" className="cb-btn" disabled={busy} onClick={()=>setModalDay(AVAILABLE)}>Available work</button>}{modalDay===AVAILABLE&&<small>Return to Available work</small>}{modalLate>0&&<small className="ww-overdue" role="status">{modalLate} selected task(s) would be planned late.</small>}<button type="button" className="cb-btn cb-btn-primary" disabled={busy||!modalSelected.length||!modalDay||(modalDay!==AVAILABLE&&modalDay<today)} onClick={()=>move(modalSelected,modalDay)}>Move selected work</button><button type="button" className="cb-btn" disabled={busy||!modalSelected.length} onClick={()=>setSelection([])}>Deselect all</button></footer></>}
  </dialog>
  </div>;
}
