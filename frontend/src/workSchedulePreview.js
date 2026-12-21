// Preview the same same-day, unpaid-break rules enforced by the schedule API.
// Invalid draft rows cannot contribute a misleading total.
export function dayStats(day){
  if(!day)return {gross:0,breaks:0,net:0,valid:true};
  const {start,end}=day;
  const validMinute=m=>Number.isInteger(m)&&m>=0&&m<=1440;
  if(!validMinute(start)||!validMinute(end)||start>=end||!Array.isArray(day.breaks)||day.breaks.length>12)return {valid:false};
  const ordered=[...day.breaks].sort((a,b)=>a[0]-b[0]);
  if(ordered.some(([a,b],i)=>!validMinute(a)||!validMinute(b)||a<start||b>end||a>=b||(i>0&&ordered[i-1][1]>a)))return {valid:false};
  const gross=end-start,breaks=ordered.reduce((n,[a,b])=>n+b-a,0);
  return breaks<gross?{valid:true,gross,breaks,net:gross-breaks}:{valid:false};
}
export function weekStats(days){
  const rows=days.map(dayStats);
  const valid=rows.every(r=>r.valid);
  const workingDays=days.filter(Boolean).length;
  return {rows,valid,workingDays,gross:valid?rows.reduce((sum,r)=>sum+r.gross,0):null,breaks:valid?rows.reduce((sum,r)=>sum+r.breaks,0):null,net:valid?rows.reduce((sum,r)=>sum+r.net,0):null};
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
