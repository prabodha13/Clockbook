// Preview the same same-day break rules enforced by the schedule API.
// Invalid draft rows cannot contribute a misleading total.
const sameBreak=(a,b)=>a?.[0]===b?.[0]&&a?.[1]===b?.[1];
export const breakIsPaid=(day,interval)=>(day.paid_breaks||[]).some(pair=>sameBreak(pair,interval));
// Maintain a compatible list of time ranges with paid breaks as a subset.
export function editBreak(day,index,next,paid){
  const old=day.breaks[index],isPaid=paid??breakIsPaid(day,old);
  const breaks=day.breaks.map((r,i)=>i===index?next:r).filter(Boolean);
  const paid_breaks=(day.paid_breaks||[]).filter(pair=>!sameBreak(pair,old));
  if(next&&isPaid)paid_breaks.push([...next]);
  return {...day,breaks,paid_breaks};
}
export function dayStats(day){
  if(!day)return {gross:0,breaks:0,net:0,paid:0,paidBreaks:0,unpaidBreaks:0,valid:true};
  const {start,end}=day;
  const validMinute=m=>Number.isInteger(m)&&m>=0&&m<=1440;
  if(!validMinute(start)||!validMinute(end)||start>=end||!Array.isArray(day.breaks)||day.breaks.length>12)return {valid:false};
  const ordered=[...day.breaks].sort((a,b)=>a[0]-b[0]);
  if(ordered.some(([a,b],i)=>!validMinute(a)||!validMinute(b)||a<start||b>end||a>=b||(i>0&&ordered[i-1][1]>a)))return {valid:false};
  const paidIntervals=day.paid_breaks||[];
  if(!Array.isArray(paidIntervals)||paidIntervals.some((pair,i)=>!Array.isArray(pair)||pair.length!==2||!ordered.some(r=>sameBreak(r,pair))||paidIntervals.slice(0,i).some(r=>sameBreak(r,pair))))return {valid:false};
  const gross=end-start,breaks=ordered.reduce((n,[a,b])=>n+b-a,0);
  const paidBreaks=paidIntervals.reduce((n,[a,b])=>n+b-a,0),unpaidBreaks=breaks-paidBreaks;
  return breaks<gross?{valid:true,gross,breaks,net:gross-breaks,paid:gross-unpaidBreaks,paidBreaks,unpaidBreaks}:{valid:false};
}
export function weekStats(days){
  const rows=days.map(dayStats);
  const valid=rows.every(r=>r.valid);
  const workingDays=days.filter(Boolean).length;
  const sum=key=>valid?rows.reduce((total,r)=>total+r[key],0):null;
  return {rows,valid,workingDays,gross:sum("gross"),breaks:sum("breaks"),net:sum("net"),paid:sum("paid"),paidBreaks:sum("paidBreaks"),unpaidBreaks:sum("unpaidBreaks")};
}
export function suggestedBreak(day){
  const stats=dayStats(day);
  if(!day||!stats.valid||stats.net<2||day.breaks.length>=12)return null;
  if(!day.breaks.length&&day.start<=735&&day.end>=795&&stats.gross>60)return [735,795];
  const windows=[],ordered=[...day.breaks].sort((a,b)=>a[0]-b[0]);
  let cursor=day.start;
  for(const [a,b] of ordered){if(cursor<a)windows.push([cursor,a]);cursor=b;}
  if(cursor<day.end)windows.push([cursor,day.end]);
  const longest=windows.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]))[0];
  if(!longest)return null;
  const duration=Math.min(30,longest[1]-longest[0],stats.net-1);
  if(duration<1)return null;
  const start=longest[0]+Math.floor((longest[1]-longest[0]-duration)/2);
  return [start,start+duration];
}
