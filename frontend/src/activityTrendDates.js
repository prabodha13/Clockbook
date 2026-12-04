const dayString = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const trendPresets = [['this_week','Week to date'],['next_week','Next week'],['last_week','Last week'],['this_month','Month to date'],['last_month','Last month']];
export function trendRange(preset, now = new Date()) {
  const y=now.getFullYear(), m=now.getMonth(), d=now.getDate();
  const monday=new Date(y,m,d-((now.getDay()+6)%7));
  const yesterday=new Date(y,m,d-1);
  if (preset==='this_month') return [dayString(new Date(y,m,1)),dayString(yesterday)];
  if (preset==='this_week') {
    const friday=new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()+4);
    return [dayString(monday),dayString(yesterday<friday?yesterday:friday)];
  }
  if (preset==='last_month') return [dayString(new Date(y,m-1,1)),dayString(new Date(y,m,0))];
  const offset={this_week:0,last_week:-7,next_week:7}[preset];
  if(offset===undefined) throw new Error('Unknown report preset');
  return [dayString(new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()+offset)),dayString(new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()+offset+4))];
}
// The API rejects future end dates. Keep the selected calendar range in the UI,
// but request only dates through today; backend still excludes incomplete days.
export function trendRequestRange(from,to,now=new Date(),preset=null) {
  const today=dayString(now);
  if ((preset==='this_week'||preset==='this_month') && from && to && from>to) {
    const [start,end]=trendRange(preset,now);
    if(from===start&&to===end) return {empty:true};
  }
  if(!from||!to||from>to) return {error:'Select a valid date range.'};
  if((Date.parse(to)-Date.parse(from))/86400000>365) return {error:'Select a date range of at most 366 days.'};
  if(from>today) return {future:true};
  return {date_from:from,date_to:to>today?today:to};
}
