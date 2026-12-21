import {hasPlannedStart} from './workweekCalendar.js';
export function reminderClock(now,zone){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  return {day:parts.year+'-'+parts.month+'-'+parts.day,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export const reminderKey=t=>t.id+':'+t.execution_date+':'+t.planned_start_minute;
const INITIAL_WINDOW_MINUTES=10;
const DEFERRED_WINDOW_MS=30*60*1000;
export const reminderSignal=(task,decisions={})=>reminderKey(task)+':'+(decisions[reminderKey(task)]||'initial');

export function duePlannerTasks(tasks,owner,clock,now,decisions={},held={}){
  return tasks.filter(t=>{
    if(t.planned_reminder_enabled!==true||t.owner_id!==owner||t.status!=='todo'||t.submitted_at||(t.segments||[]).length||t.execution_date!==clock.day||!hasPlannedStart(t))return false;
    const decision=decisions[reminderKey(t)];
    if(decision==='dismissed')return false;
    const deferred=Number.isFinite(held[reminderSignal(t,decisions)])&&now<held[reminderSignal(t,decisions)];
    if(typeof decision==='number')return now>=decision && (now<decision+600000||deferred);
    return clock.minute>=t.planned_start_minute&&(clock.minute<t.planned_start_minute+INITIAL_WINDOW_MINUTES||deferred);
  }).sort((a,b)=>a.planned_start_minute-b.planned_start_minute||String(a.id).localeCompare(String(b.id)));
}
export function duePlannerTask(tasks,owner,clock,now,decisions={},held={}){
  return duePlannerTasks(tasks,owner,clock,now,decisions,held)[0]||null;
}

// A task observed due while the app is open must not disappear just because
// recovery, an existing modal or the leave check temporarily blocks delivery.
// Never resurrect an unobserved stale reminder or carry one to another date.
export function holdDuePlannerTasks(tasks,owner,clock,now,decisions={},previous={}){
  const valid=duePlannerTasks(tasks,owner,clock,now,decisions,previous);
  const next={};
  for(const task of valid){
    const signal=reminderSignal(task,decisions);
    next[signal]=previous[signal]||now+DEFERRED_WINDOW_MS;
  }
  const keys=Object.keys(next);
  return keys.length===Object.keys(previous).length&&keys.every(k=>next[k]===previous[k])?previous:next;
}
export function readReminderDecisions(storage,key,day){
  try{const v=JSON.parse(storage.getItem(key)||'null');return v?.day===day&&v.items&&typeof v.items==='object'?v.items:{};}catch{return {};}
}
