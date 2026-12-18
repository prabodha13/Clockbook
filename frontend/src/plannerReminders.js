import {hasPlannedStart} from './workweekCalendar.js';
export function reminderClock(now,zone){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).map(p=>[p.type,p.value]));
  return {day:parts.year+'-'+parts.month+'-'+parts.day,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export const reminderKey=t=>t.id+':'+t.execution_date+':'+t.planned_start_minute;
export function duePlannerTask(tasks,owner,clock,now,decisions={}){
  return tasks.filter(t=>{
    if(t.planned_reminder_enabled!==true||t.owner_id!==owner||t.status!=='todo'||t.submitted_at||(t.segments||[]).length||t.execution_date!==clock.day||!hasPlannedStart(t))return false;
    const decision=decisions[reminderKey(t)];
    if(decision==='dismissed')return false;
    if(typeof decision==='number')return now>=decision && now<decision+600000;
    return clock.minute>=t.planned_start_minute&&clock.minute<t.planned_start_minute+10;
  }).sort((a,b)=>a.planned_start_minute-b.planned_start_minute||String(a.id).localeCompare(String(b.id)))[0]||null;
}
export function readReminderDecisions(storage,key,day){
  try{const v=JSON.parse(storage.getItem(key)||'null');return v?.day===day&&v.items&&typeof v.items==='object'?v.items:{};}catch{return {};}
}
