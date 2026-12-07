// Presentation helpers only. All inputs are the authorised workload API response.
export const workloadFields = ['bank_count','bank_seconds','dext_count','dext_seconds','ap_seconds','ar_seconds','total_seconds'];
export const workloadHours = value => {
  if (value == null || !Number.isFinite(Number(value))) return 'N/A';
  const m = Math.round(Math.abs(Number(value))/60);
  return `${Number(value)<0 && m ? '-' : ''}${Math.floor(m/60)}h ${String(m%60).padStart(2,'0')}m`;
};
export const workloadAverage = (seconds,count) => count>0 && seconds>=0 ? seconds/60/count : null;
export const workloadRate = (seconds,count) => count>0 && seconds>0 ? count*3600/seconds : null;
export function workloadTotals(rows) {
  const total=Object.fromEntries(workloadFields.map(k=>[k,0]));
  for(const row of rows) for(const k of workloadFields) total[k]+=Number(row[k]||0);
  for(const kind of ['bank','dext']) total[`${kind}_minutes_per_item`]=workloadAverage(total[`${kind}_seconds`],total[`${kind}_count`]);
  return total;
}
export function workloadPeriods(clients) {
  const buckets=new Map();
  for(const c of clients) for(const p of c.periods||[]) {
    if(!buckets.has(p.period)) buckets.set(p.period,[]);
    buckets.get(p.period).push(p);
  }
  return [...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([period,rows])=>({period,...workloadTotals(rows)}));
}
export function filterWorkload(clients,pod,search,hideInactive) {
  const q=search.trim().toLowerCase();
  return clients.filter(c=>(pod===''||(pod==='__unassigned__'?!c.pod_id:c.pod_id===pod)) && (!q||`${c.name} ${c.code||''}`.toLowerCase().includes(q)) && (!hideInactive||c.periods?.length>0));
}
export function workloadLabelIndices(count,width) {
  if(count<=1)return count===1?[0]:[];
  const slots=Math.max(2,Math.floor(width/96)+1), steps=Math.min(count-1,slots-1);
  return Array.from({length:steps+1},(_,i)=>Math.round(i*(count-1)/steps));
}
export const workloadPresets=[['this_week','Week to date'],['last_week','Last week'],['this_month','Month to date'],['last_month','Last month']];
export function workloadRange(preset,now=new Date()) {
  const y=now.getFullYear(),m=now.getMonth(),d=now.getDate();
  const monday=new Date(y,m,d-(now.getDay()+6)%7);
  const iso=v=>`${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`;
  // Unlike the capacity report, workload includes submitted activity today and on weekends.
  const ranges={this_week:[monday,now],last_week:[new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()-7),new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()-1)],this_month:[new Date(y,m,1),now],last_month:[new Date(y,m-1,1),new Date(y,m,0)]};
  return ranges[preset].map(iso);
}
const csvText=v=>'"'+String(v??'').replace(/^[\s\u0000-\u001f]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
const numeric=v=>v==null?'':Number(v).toFixed(3);
export function workloadCsv(clients,meta) {
  const header=['Scope','Client','Code','Pod','From','To','Grouping','Period','Bank / gateway','Bank net transactions','Bank hours','Bank avg minutes/item','Dext net bills','Dext hours','Dext avg minutes/item','AP review hours','AR review hours','Total client hours'];
  const rows=[];
  const podName=c=>meta.podNames?.[c.pod_id]||(!c.pod_id?'Unassigned':'Assigned pod');
  const base=(scope,c,p,account='')=>[scope,c.name,c.code,podName(c),meta.from,meta.to,meta.grouping,p,account].map(csvText);
  const stats=r=>[r.bank_count,r.bank_seconds/3600,r.bank_minutes_per_item,r.dext_count,r.dext_seconds/3600,r.dext_minutes_per_item,r.ap_seconds/3600,r.ar_seconds/3600,r.total_seconds/3600].map(numeric);
  for(const c of clients){
    rows.push([...base('Client summary',c,''),...stats(c.summary)]);
    for(const p of c.periods||[]){
      rows.push([...base('Period',c,p.period),...stats(p)]);
      for(const a of p.bank_accounts||[])rows.push([...base('Bank account period',c,p.period,a.name),numeric(a.processed),numeric(a.seconds/3600),numeric(a.minutes_per_item),'','','','','','']);
    }
  }
  return '\uFEFF'+[header.map(csvText),...rows].map(r=>r.join(',')).join('\r\n');
}
