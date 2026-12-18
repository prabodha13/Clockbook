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
export const estimate=t=>Number.isInteger(t?.estimated_minutes)&&t.estimated_minutes>0?t.estimated_minutes:0;
export const clockLabel=m=>m===1440?'24:00':String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export const parseClock=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s||'')?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
export const estimateLabel=m=>m?(m>=60?Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':''):m+'m'):'0h';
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
