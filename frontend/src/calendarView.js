// Visual calendar helpers. Google event dates and mutation payloads remain
// unchanged; timed events use the browser's local wall clock.
export const CALENDAR_HOUR_HEIGHT=60;
export const CALENDAR_WORK_START=8*60;
export const CALENDAR_WORK_END=18*60;
export const ALL_DAY_PREVIEW_LIMIT=2;

export function calendarDayKey(date){
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function calendarDate(key){
  const [year,month,day]=key.split('-').map(Number);
  return new Date(year,month-1,day);
}
export function calendarMinute(date){return date.getHours()*60+date.getMinutes()+date.getSeconds()/60;}
export function calendarClock(minute){
  const rounded=Math.max(0,Math.min(1440,Math.floor(minute)));
  return String(Math.floor(rounded/60)).padStart(2,'0')+':'+String(rounded%60).padStart(2,'0');
}
export function calendarEventRange(event,previewEnd=null){
  const start=new Date(event.start);
  if(!event.start||!Number.isFinite(start.getTime()))return null;
  const end=previewEnd||new Date(event.end||start.getTime()+30*60000);
  if(!Number.isFinite(end.getTime())||end<=start)return {start,end:new Date(start.getTime()+30*60000)};
  return {start,end};
}
export function calendarDayEvents(events,date){
  const key=calendarDayKey(date),next=new Date(date);next.setDate(date.getDate()+1);
  return events.filter(event=>{
    if(!event.start)return false;
    if(event.all_day){
      // Google all-day dates are date-only and the end is exclusive.
      const first=event.start.slice(0,10),last=event.end?.slice(0,10);
      return first<=key&&(last?key<last:key===first);
    }
    const range=calendarEventRange(event);
    return range&&range.start<next&&range.end>date;
  });
}
export function calendarSegment(event,date,previewEnd=null){
  const range=calendarEventRange(event,previewEnd);
  if(!range)return null;
  const next=new Date(date);next.setDate(date.getDate()+1);
  if(range.end<=date||range.start>=next)return null;
  const start=range.start<=date?0:calendarMinute(range.start);
  const end=range.end>=next?1440:calendarMinute(range.end);
  return {start,end:Math.min(1440,Math.max(start+1,end)),range};
}
export function calendarPosition(segment,start,end,hourHeight=CALENDAR_HOUR_HEIGHT){
  if(!segment)return null;
  const from=Math.max(start,segment.start),to=Math.min(end,segment.end);
  if(to<=from)return null;
  return {top:(from-start)*hourHeight/60,height:(to-from)*hourHeight/60,from,to};
}
// Use the same clamped local-time calculation for creating and dropping events.
export function calendarSlotMinute(offset,start,end,hourHeight=CALENDAR_HOUR_HEIGHT){
  const minute=start+Math.round(offset/hourHeight*60/15)*15;
  return Math.max(start,Math.min(end-15,minute));
}
export function calendarLayout(items){
  const sorted=[...items].sort((a,b)=>a.position.from-b.position.from||b.position.to-a.position.to||String(a.event.id).localeCompare(String(b.event.id)));
  let cluster=[],ends=[],clusterEnd=-1,result=[];
  const flush=()=>{result.push(...cluster.map(item=>({...item,columns:ends.length})));cluster=[];ends=[];clusterEnd=-1;};
  for(const item of sorted){
    const {from,to}=item.position;
    if(cluster.length&&from>=clusterEnd)flush();
    let column=ends.findIndex(end=>end<=from);
    if(column<0)column=ends.length;
    ends[column]=to;cluster.push({...item,column});clusterEnd=Math.max(clusterEnd,to);
  }
  if(cluster.length)flush();
  return result;
}
export function calendarEventTone(summary){
  const value=String(summary||'').toLowerCase();
  if(/\b(lunch|break|office)\b/.test(value))return 'sage';
  if(/bookkeep|payroll|accounts/.test(value))return 'blue';
  if(/roundtable|workshop|training/.test(value))return 'lavender';
  let hash=0;for(const char of value)hash=(Math.imul(hash,31)+char.codePointAt(0))|0;
  return ['sage','blue','lavender','stone'][Math.abs(hash)%4];
}
export function googleMeetHref(value){
  if(!value)return null;
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&url.hostname==='meet.google.com'&&!url.username&&!url.password&&!url.port?url.href:null;
  }catch{return null;}
}
export function calendarOutsideWorkingHours(event,date){
  if(event.all_day)return false;
  const segment=calendarSegment(event,date);
  return Boolean(segment&&(segment.start<CALENDAR_WORK_START||segment.end>CALENDAR_WORK_END));
}
