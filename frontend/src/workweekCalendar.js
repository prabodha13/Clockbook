// Planning metadata is not worked time. All values are local wall-clock
// minutes, independent of timezone offsets and DST timestamp arithmetic.
export const MINUTES_PER_DAY=1440;
export const SLOT_STEP=30;
export const BASE_HOUR_HEIGHT=48;
// Fit the normal 08:00–18:00 window to the available calendar body. Never
// compress small screens or scale stored planning minutes; extended hours scroll.
export function plannerHourHeight(viewportHeight,headerHeight,untimedHeight){
  return Math.max(BASE_HOUR_HEIGHT,Math.floor(Math.max(0,viewportHeight-headerHeight-untimedHeight))/10);
}
export function slotMinuteAtOffset(offset,start,end,hourHeight){
  return Math.max(start,Math.min(end-SLOT_STEP,start+Math.floor(offset/(hourHeight*SLOT_STEP/60))*SLOT_STEP));
}
export const hasPlannedStart=t=>Number.isInteger(t?.planned_start_minute)&&t.planned_start_minute>=0&&t.planned_start_minute<MINUTES_PER_DAY;
// A bounded preview keeps the shared date-only row compact even with many
// tasks or all-day events. Expansion is display-only; the source arrays stay intact.
// Store only the viewer's explicit display preference, not tasks or dates.
const UNSCHEDULED_PREFERENCE_KEY='clockbook.planner.unscheduled.v1:';
export function readUnscheduledCollapsed(scope,storage){
  if(!scope)return true;
  try{return (storage??window.localStorage).getItem(UNSCHEDULED_PREFERENCE_KEY+scope)!=='expanded';}
  catch{return true;}
}
export function saveUnscheduledCollapsed(scope,collapsed,storage){
  if(!scope)return;
  try{(storage??window.localStorage).setItem(UNSCHEDULED_PREFERENCE_KEY+scope,collapsed?'collapsed':'expanded');}
  catch{}
}
export const UNSCHEDULED_PREVIEW_LIMIT=3;
export function unscheduledPreview(rows,events,expanded=false){
  const visibleRows=expanded?rows:rows.slice(0,UNSCHEDULED_PREVIEW_LIMIT);
  const visibleEvents=expanded?events:events.slice(0,Math.max(0,UNSCHEDULED_PREVIEW_LIMIT-visibleRows.length));
  const hiddenTasks=Math.max(0,rows.length-UNSCHEDULED_PREVIEW_LIMIT);
  const hiddenEvents=Math.max(0,events.length-Math.max(0,UNSCHEDULED_PREVIEW_LIMIT-Math.min(rows.length,UNSCHEDULED_PREVIEW_LIMIT)));
  return {visibleRows,visibleEvents,hiddenTasks,hiddenEvents};
}
export const estimate=t=>Number.isInteger(t?.estimated_minutes)&&t.estimated_minutes>0?t.estimated_minutes:0;
export const clockLabel=m=>m===1440?'24:00':String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export const parseClock=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s||'')?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
export const estimateLabel=m=>m?(m>=60?Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':''):m+'m'):'0h';
// Display-only calculations. No estimate does not imply a half-hour booking;
// the existing small visual marker is merely an interaction target.
export function plannedEndLabel(start,duration){
  if(!Number.isInteger(start)||start<0||start>=MINUTES_PER_DAY)return '—';
  if(duration===null||duration===undefined||duration===0)return 'No estimate';
  if(!Number.isInteger(duration)||duration<1)return '—';
  return start+duration<=MINUTES_PER_DAY?clockLabel(start+duration):'Exceeds day';
}
export function plannedRangeLabel(start,duration,includeDuration=false){
  if(!Number.isInteger(start)||start<0||start>=MINUTES_PER_DAY)return 'Unscheduled';
  const end=plannedEndLabel(start,duration);
  if(end==='No estimate'||end==='Exceeds day'||end==='—')return clockLabel(start)+' · '+(end==='—'?'Invalid estimate':end);
  return clockLabel(start)+'–'+end+(includeDuration?' · '+estimateLabel(duration):'');
}
export function dragSchedulePreview(ids,tasks,minute){
  if(!ids?.length)return null;
  if(ids.length>1)return {label:ids.length+' tasks · Unscheduled',visualMinutes:30,task:null,dateOnly:true};
  const task=tasks.find(t=>t.id===ids[0]);
  if(!task)return null;
  if(minute===null)return {label:'Unscheduled',visualMinutes:30,task,dateOnly:true};
  const duration=estimate(task);
  return {label:plannedRangeLabel(minute,duration,true),visualMinutes:duration||30,task,dateOnly:false};
}
export function plannedMinutes(rows){return rows.reduce((n,t)=>n+estimate(t),0);}
export function visibleTimeRange(rows,fullDay=false){
  if(fullDay)return [0,1440];
  const timed=rows.filter(hasPlannedStart);
  return [
    Math.min(480,...timed.map(t=>Math.floor(t.planned_start_minute/60)*60)),
    Math.min(1440,Math.max(1080,...timed.map(t=>Math.ceil((t.planned_start_minute+Math.max(estimate(t),30))/60)*60))),
  ];
}
// No estimate still gets a small visual marker, but contributes zero planned
// hours. Place overlapping intervals side by side instead of hiding either.
export function layoutSlots(rows){
  const timed=rows.filter(hasPlannedStart).map(t=>({task:t,start:t.planned_start_minute,end:Math.min(1440,t.planned_start_minute+(estimate(t)||30))})).sort((a,b)=>a.start-b.start||b.end-a.end||String(a.task.id).localeCompare(String(b.task.id)));
  let cluster=[], ends=[], clusterEnd=-1, result=[];
  const flush=()=>{result.push(...cluster.map(item=>({...item,columns:ends.length})));cluster=[];ends=[];clusterEnd=-1;};
  for(const row of timed){
    if(cluster.length&&row.start>=clusterEnd)flush();
    let column=ends.findIndex(v=>v<=row.start);
    if(column===-1)column=ends.length;
    ends[column]=row.end;cluster.push({...row,column});clusterEnd=Math.max(clusterEnd,row.end);
  }
  if(cluster.length)flush();
  return result;
}
export const TASK_COLOURS=[['book','Bookkeeping & VAT'],['pay','Payroll'],['year','Year-end & compliance'],['tax','Tax'],['cro','CRO & company secretarial'],['review','Review'],['setup','Onboarding & clean-up'],['admin','Internal admin'],['other','Other work']];
export function taskColour(task){
  const s=String(task?.task_type||'').toLowerCase();
  // Classification is visual only and comes from the configured task type,
  // never from words in the task title.
  if(/book.?keep|accounts payable|receivab|creditor|\bvat\b/.test(s))return 'book';
  if(/payroll/.test(s))return 'pay';
  if(/clean.?up|catch.?up|onboard|cucu/.test(s))return 'setup';
  if(/\bcro\b|company secretarial|secretarial/.test(s))return 'cro';
  if(/year.end|accounts production/.test(s))return 'year';
  if(/tax|cgt|ct1|form 11/.test(s))return 'tax';
  if(/compliance/.test(s))return 'year';
  if(/review/.test(s))return 'review';
  if(/internal|non.billable|admin/.test(s))return 'admin';
  return 'other';
}

// Duration is UI-only; storage and API contracts continue using integer minutes.
export const durationParts=value=>Number.isInteger(value)&&value>0?{hours:String(Math.floor(value/60)),minutes:String(value%60)}:{hours:'',minutes:''};
export function durationFromParts(parts){
  if(!parts||parts.hours===''&&parts.minutes==='')return null;
  const h=parts.hours===''?0:Number(parts.hours),m=parts.minutes===''?0:Number(parts.minutes);
  if(!Number.isInteger(h)||!Number.isInteger(m)||h<0||h>24||m<0||m>59||h*60+m<1||h*60+m>1440)return NaN;
  return h*60+m;
}
export function localMinuteOfDay(now,zone){
  try{
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now));
    return Number(parts.find(p=>p.type==='hour').value)*60+Number(parts.find(p=>p.type==='minute').value);
  }catch{return null;}
}
export function recordedLabel(seconds){
  if(!Number.isFinite(seconds)||seconds<0)return '—';
  const minutes=Math.floor(seconds/60);
  return Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
}

// Calendar busy entries stay distinct from task records and never enter task IDs.
export function meetingConflict(events,start,minutes){
  if(!Number.isInteger(start)||start<0||start>=1440)return false;
  const end=Math.min(1440,start+(Number.isInteger(minutes)&&minutes>0?minutes:30));
  return (events||[]).some(e=>!e.reservation_released&&Number.isInteger(e.start_minute)&&Number.isInteger(e.end_minute)&&e.start_minute<end&&e.end_minute>start);
}
export const MEETING_CONFLICT_MESSAGE='This planned time overlaps Google Calendar busy time. Continue anyway?';

// A submitted, linked meeting releases only its unused trailing reservation.
// Never change Google Calendar, other attendees' schedules, or recorded time.
export function releaseCompletedMeetingTime(days,tasks,ownerId,today,zone){
  const events=days?.[today];
  if(!ownerId||!Array.isArray(events)||!events.length)return days||{};
  let formatter;
  try{formatter=new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
  catch{return days;}
  const local=value=>{
    if(typeof value!=='string')return null;
    const ms=Date.parse(/Z$|[+-]\d{2}:?\d{2}$/.test(value)?value:value+'Z');
    if(!Number.isFinite(ms))return null;
    const p=Object.fromEntries(formatter.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return {ms,day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)+Number(p.second)/60+(ms%1000)/60000};
  };
  const linked=new Map(),counts=new Map();
  for(const rows of Object.values(days))for(const event of rows||[])counts.set(event.id,(counts.get(event.id)||0)+1);
  for(const task of tasks||[]){
    if(task.owner_id!==ownerId||!task.source_calendar_event_id)continue;
    const id=task.source_calendar_event_id;
    linked.set(id,[...(linked.get(id)||[]),task]);
  }
  let changed=false;
  const result=events.map(event=>{
    // All-day, multi-day, midnight-boundary and ambiguous mappings stay busy.
    if(event.all_day||counts.get(event.id)!==1||event.start_minute<=0||event.end_minute>=1440)return event;
    const matches=linked.get(event.id)||[];
    if(matches.length!==1)return event;
    const task=matches[0];
    if(task.status!=='submitted'||!task.segments?.length)return event;
    const submitted=local(task.submitted_at);
    if(!submitted||submitted.day!==today)return event;
    const ranges=task.segments.map(seg=>[local(seg.start),local(seg.end)]);
    if(ranges.some(([a,b])=>!a||!b||a.day!==today||b.day!==today||b.ms<=a.ms||b.ms>submitted.ms||b.minute<=a.minute))return event;
    // An old task for a rescheduled event, or a meeting that never actually
    // overlapped the booking, does not establish that this reservation ended.
    if(!ranges.some(([a,b])=>a.minute<event.end_minute&&b.minute>event.start_minute))return event;
    const finish=Math.ceil(Math.max(...ranges.map(([,b])=>b.minute)));
    if(finish<=event.start_minute||finish>=event.end_minute)return event;
    changed=true;
    return {...event,end_minute:finish,scheduled_end_minute:event.end_minute,released_minutes:event.end_minute-finish};
  });
  return changed?{...days,[today]:result}:days;
}



// Scheduled expiry is advisory and applies to today's own verified calendar only.
// Never label an employee as absent: an untracked meeting may have been attended.
// A running or paused linked timer (including Quick Meeting) keeps the reservation.
export function releaseExpiredMeetingTime(days,tasks,ownerId,today,nowMs){
  const events=days?.[today];
  if(!ownerId||!Array.isArray(events)||!events.length||!Number.isFinite(nowMs))return days||{};
  const matches=new Map(),counts=new Map();
  for(const rows of Object.values(days))for(const event of rows||[])counts.set(event.id,(counts.get(event.id)||0)+1);
  for(const task of tasks||[]){
    if(task.owner_id!==ownerId||!task.source_calendar_event_id)continue;
    const id=task.source_calendar_event_id;
    matches.set(id,[...(matches.get(id)||[]),task]);
  }
  const utcMs=value=>typeof value==='string'&&value
    ?Date.parse(/Z$|[+-]\d{2}:?\d{2}$/.test(value)?value:value+'Z'):NaN;
  let changed=false;
  const result=events.map(event=>{
    const end=utcMs(event.meeting_ends_at);
    if(!Number.isFinite(end)||end>nowMs||event.all_day||counts.get(event.id)!==1||event.start_minute<=0||event.end_minute>=1440)return event;
    const linked=matches.get(event.id)||[];
    if(linked.length>1)return event;
    if(linked.some(t=>{
      if(t.status==='todo')return !Array.isArray(t.segments)||t.segments.length!==0;
      if(t.status!=='submitted'||!Array.isArray(t.segments)||!t.segments.length)return true;
      const submitted=utcMs(t.submitted_at);
      return !Number.isFinite(submitted)||submitted>nowMs||t.segments.some(seg=>{
        const a=utcMs(seg?.start),b=utcMs(seg?.end);
        return !Number.isFinite(a)||!Number.isFinite(b)||b<=a||b>submitted;
      });
    }))return event;
    changed=true;
    // Restore the full booked visual range if the previous early-release pass shortened it.
    // Exclude this marker from capacity and conflicts, retaining all actual tracked time.
    return {...event,end_minute:event.scheduled_end_minute||event.end_minute,
      reservation_released:true,release_reason:'meeting_ended'};
  });
  return changed?{...days,[today]:result}:days;
}


// Actual first-start display comes from the immutable timer segment data,
// never the planned slot. Legacy offset-free segment timestamps mean UTC.
export function actualStartLabel(task,day,zone){
  const starts=(task?.segments||[]).map(segment=>{
    const value=segment?.start;
    if(typeof value!=='string')return NaN;
    const timestamp=/Z$|[+-]\d{2}:?\d{2}$/.test(value)?value:value+'Z';
    return Date.parse(timestamp);
  }).filter(Number.isFinite);
  if(!starts.length)return '';
  try{
    const first=new Date(Math.min(...starts));
    const local=new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(first);
    const parts=Object.fromEntries(local.map(p=>[p.type,p.value]));
    const key=parts.year+'-'+parts.month+'-'+parts.day;
    const dateText=key===day?'':new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',day:'numeric',month:'short',...(parts.year!==String(day||'').slice(0,4)?{year:'numeric'}:{})}).format(first)+' ';
    return 'Started '+dateText+parts.hour+':'+parts.minute;
  }catch{return '';}
}

// The server supplies the arithmetic; rendering never guesses free hours.
export function planningCapacityLabel(row,status) {
  const reasons={
    'disconnected':'Connect Google Calendar to check available planning time.',
    'own-only':'Availability is private to the signed-in employee’s My work calendar.',
    'error':'Availability could not be refreshed; no free hours are assumed.',
    'past':'Past day — no remaining planning time.',
    'leave_unavailable':'Approved leave and holidays could not be verified.',
    'leave_unverified':'Partial leave timing is unknown; remaining availability cannot be verified.',
    'schedule_unverified':'Individual working hours are not configured; a weekly capacity alone cannot identify available time.',
  };
  if(status==='loading')return {label:'',busyLabel:'',loading:true,tone:'unknown',title:'Checking available planning time'};
  if(!['ready','refreshing'].includes(status)||!row||!['ready','estimate'].includes(row.status)||!Number.isFinite(row.untracked_busy_minutes)||!Number.isFinite(row.recorded_seconds)){
    return {label:'— free',busyLabel:'— busy',tone:'unknown',title:reasons[!['ready','refreshing'].includes(status)?status:row?.status]||'Availability unavailable.'};
  }
  const estimated=row.status==='estimate'||row.unestimated_tasks>0;
  const suffix=estimated?'*':'';
  const time=estimateLabel(row.available_minutes);
  const over=row.overplanned_minutes>0;
  const label=(over?estimateLabel(row.overplanned_minutes)+' over':row.holiday_name&&row.work_minutes===0?'Holiday':row.scheduled_minutes===0?'Off':time+' free')+suffix;
  const title=[
    'Available for additional planning: '+time,
    status==='refreshing'?'Refreshing availability; last successful calculation shown.':'',
    'Daily capacity after approved leave, holidays and breaks: '+estimateLabel(row.work_minutes),
    Number.isFinite(row.scheduled_minutes)?'Scheduled planning capacity before leave and holidays: '+estimateLabel(row.scheduled_minutes):'',
    row.paid_break_minutes>0?'Paid scheduling hours (before leave and holidays): '+estimateLabel(row.paid_scheduled_minutes)+' · includes '+estimateLabel(row.paid_break_minutes)+' paid break not available for planning':'',
    row.holiday_name?'Public holiday: '+row.holiday_name+' ('+estimateLabel(row.holiday_minutes)+')':'',
    (Number.isFinite(row.holiday_minutes)?'Approved leave deduction: ':'Approved leave / holiday deduction: ')+estimateLabel(row.leave_minutes||0),
    'Recorded time: '+estimateLabel(row.recorded_minutes),
    'Calendar busy not already recorded: '+(row.calendar_unverified?'Unknown':estimateLabel(row.untracked_busy_minutes)),
    'Total calendar busy: '+(row.calendar_unverified?'Unknown':estimateLabel(row.busy_minutes)),
    Number.isFinite(row.remaining_slot_minutes)?'Time left in calendar before outstanding work: '+estimateLabel(row.remaining_slot_minutes):'Exact remaining calendar slots are not verified.',
    Number.isFinite(row.schedulable_minutes)?'Capacity that can still fit into remaining time slots: '+estimateLabel(row.schedulable_minutes):'',
    'Outstanding estimated work: '+estimateLabel(row.remaining_planned_minutes),
    over?'Overplanned by '+estimateLabel(row.overplanned_minutes):'',
    row.calendar_unverified?'* Google Calendar unavailable; busy time is unknown and free time is an upper bound.':'',
    row.uncertainty==='leave_disconnected'?'* Calamari leave data has not been verified (Calamari not connected).':'',
    row.uncertainty==='schedule_timezone'?'* Employee timezone differs from assigned schedule; exact working windows are unavailable.':'',
    row.uncertainty==='leave_unverified'?'* Approved leave duration deducted; timing is unverified, so possible calendar overlap is conservatively reserved.':'',
    row.uncertainty==='schedule_unverified'?'* Daily quota is based on weekly capacity divided by five; individual work times are not verified.':'',
    row.unestimated_tasks?'* '+row.unestimated_tasks+' unestimated task(s) are not deducted.':'',
    'Free is unused daily workload capacity, not the hours left before finishing time.',
  ].filter(Boolean).join(' · ');
  return {label,busyLabel:row.calendar_unverified?'— busy':estimateLabel(row.untracked_busy_minutes)+' busy',tone:over?'over':row.available_minutes<=30?'low':'free',title,recordedSeconds:row.recorded_seconds,plannedMinutes:row.remaining_planned_minutes,usedPercent:row.work_minutes>0?Math.min(100,(row.recorded_minutes+row.untracked_busy_minutes+row.remaining_planned_minutes)/row.work_minutes*100):0};
}
