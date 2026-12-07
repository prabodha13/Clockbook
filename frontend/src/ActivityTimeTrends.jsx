import { useEffect, useMemo, useRef, useState } from 'react';
import './activityTimeTrends.css';
import { createPortal } from 'react-dom';
import { activityTrendCsv, printActivityReport } from './activityTrendExport.js';
import { api } from './api.js';
import { PersonalUtilisationVisibility } from './PersonalUtilisation.jsx';
import { trendPresets, trendRange, trendRequestRange } from './activityTrendDates.js';

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const axisHours = n => n == null ? '—' : `${(n/3600).toFixed(2)}h`;
const hours = n => graphDetailFormat(n, 'hours');
function graphDetailFormat(value, mode) {
  if (value == null) return '—';
  if (mode !== 'hours') return `${value.toFixed(1)}%`;
  const minutes = Math.round(Math.abs(value) / 60);
  return `${value < 0 && minutes ? '-' : ''}${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}
const percent = (a,b) => a != null && b > 0 ? `${(100*a/b).toFixed(1)}%` : '—';
function graphValue(row, key, mode) {
  if (mode === 'hours') return row[key];
  if (mode === 'utilisation' && key === 'billable_target_seconds') return row.billableTargetCapacity > 0 ? 100 * row.billable_target_seconds / row.billableTargetCapacity : null;
  if (mode === 'utilisation') return row.capacity_seconds > 0 && row[key] != null ? 100 * row[key] / row.capacity_seconds : null;
  if (!(row.assessedTarget > 0)) return null;
  if (key === 'target_seconds') return 100;
  if (key === 'recorded_seconds') return 100 * row.assessedRecorded / row.assessedTarget;
  return null;
}
const fields = ['capacity_seconds','target_seconds','billable_target_seconds','recorded_seconds','billable_seconds','non_billable_seconds','unclassified_seconds','automatic_seconds','recovered_seconds','manual_seconds','active_seconds','unallocated_seconds','inactivity_seconds','locked_seconds'];
function summarise(rows) {
  const out = Object.fromEntries(fields.map(k => [k,null]));
  let billableTargetCapacity = 0, billableTargetDays = 0;
  let observed = 0, unassessedPartial = 0, eligible = 0, assessed = 0, assessedTarget = 0, assessedRecorded = 0, assessedShortfall = 0, unverifiedTarget = 0;
  for (const r of rows) {
    for (const k of fields) if (r[k] != null) out[k] = (out[k] ?? 0) + r[k];
    if (r.capacity_seconds > 0) {
      eligible++;
      if (r.billable_target_seconds != null) { billableTargetCapacity += r.capacity_seconds; billableTargetDays++; }
      if (r.inactivity_seconds != null) observed++;
      else if (r.partial_leave) unassessedPartial++;
      if (r.observed) {
        assessed++; assessedTarget += r.target_seconds; assessedRecorded += r.recorded_seconds;
        assessedShortfall += Math.max(0, r.target_seconds - r.recorded_seconds);
      } else unverifiedTarget += r.target_seconds;
    }
  }
  return {...out, billableTargetCapacity, billableTargetDays, observed, unassessedPartial, eligible, assessed, assessedTarget, assessedRecorded, assessedShortfall, unverifiedTarget};
}
// Report-only partition: retain non-scheduled work, but never use it to
// offset scheduled-day targets or create weekend points in the trend.
function isScheduledTrendDay(row) {
  const weekday = new Date(`${row.date}T00:00:00Z`).getUTCDay();
  return weekday >= 1 && weekday <= 5 && row.capacity_seconds > 0;
}
function partitionTrendRows(rows) {
  const scheduled = [], outside = [];
  for (const row of rows) (isScheduledTrendDay(row) ? scheduled : outside).push(row);
  return {scheduled, outside};
}
function weekdayLabel(day) {
  return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(`${day}T00:00:00Z`).getUTCDay()] || '';
}
function periodLabel(day, grouping) {
  return grouping === 'day' ? `${day} ${weekdayLabel(day)}` : day;
}
function period(day, grouping) {
  if (grouping === 'month') return day.slice(0,7);
  if (grouping === 'day') return day;
  const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay()+6)%7)); return d.toISOString().slice(0,10);
}
export function UtilisationField({ member, history, onSaved, readOnly = false }) {
  const [open,setOpen] = useState(false), [date,setDate] = useState(localDay()), [value,setValue] = useState(''), [billable,setBillable] = useState(''), [busy,setBusy] = useState(false), [error,setError] = useState('');
  const portalHost = useRef(null);
  const overallInput = useRef(null);
  const [editingDate, setEditingDate] = useState(null);
  const editHistory = row => {
    if (readOnly || busy) return;
    setEditingDate(row.effective_from); setDate(row.effective_from);
    setValue(row.percentage ?? ""); setBillable(row.billable_percentage ?? ""); setError("");
    overallInput.current?.scrollIntoView({block: "center"});
    overallInput.current?.focus({preventScroll: true});
  };
  useEffect(() => { if (history === null) setOpen(false); }, [history]);
  const current = [...(history || [])].filter(r=>r.effective_from<=localDay()).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];
  const start = (event) => { portalHost.current = event.currentTarget.closest('.cb-root'); if (!portalHost.current) return; setEditingDate(null); setDate(localDay()); setValue(current?.percentage ?? ''); setBillable(current?.billable_percentage ?? ''); setError(''); setOpen(true); };
  const save = async e => { e.preventDefault(); if (readOnly) return; if (billable !== '' && Number(billable) > (value === '' ? 100 : Number(value))) {setError('Billable target cannot exceed overall target');return;} setBusy(true); setError(''); try { const row=await api.saveActivityUtilisation(member.id,value===''?null:Number(value),date,billable===''?null:Number(billable)); onSaved(row); setOpen(false); } catch(e) {setError(e.message);} finally {setBusy(false);} };
  const remove = async row => {
    if (readOnly || busy || !window.confirm(`Delete utilisation entry effective ${row.effective_from}? Historical reports will use the preceding target (or full capacity if none exists) until the next entry.`)) return;
    setBusy(true); setError('');
    try { const result = await api.deleteActivityUtilisation(member.id,row.effective_from); onSaved(result); setOpen(false); }
    catch(e) { setError(e.message); } finally { setBusy(false); }
  };
  const capacity = Number(member.weekly_capacity_hours ?? 40);
  const weeklyTarget = capacity * (value === '' ? 100 : Number(value)) / 100;
  const duration = h => { const m = Math.round(h*60); return `${Math.floor(m/60)}h ${String(m%60).padStart(2,'0')}m`; };
  const fieldStyle = {display:'grid',gap:7,minWidth:0};
  const inputStyle = {width:'100%',minWidth:0,maxWidth:'100%',boxSizing:'border-box'};
  return <><button type="button" className="cb-btn cb-btn-sm" style={{width:92,minWidth:92,maxWidth:92,flexShrink:0,whiteSpace:'nowrap',fontSize:11.5}} disabled={history === null} title="Expected utilisation: blank uses full capacity" onClick={start} aria-label={`Expected utilisation for ${member.name}`}>Util. {history === null?'…':current?.percentage == null?'—':`${current.percentage}%`}</button>{open && history !== null && portalHost.current && createPortal(<div className="cb-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setOpen(false);}}><form role="dialog" aria-modal="true" aria-label={`Expected utilisation for ${member.name}`} className="cb-modal" style={{maxWidth:440,minWidth:0,boxSizing:'border-box',whiteSpace:'normal',overflowX:'hidden'}} onSubmit={save}><div className="cb-modal-head"><div><strong>Expected utilisation</strong><div className="cb-hint">{member.name}</div></div><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setOpen(false)} aria-label="Close">×</button></div><div className="cb-modal-body" style={{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:16}}>{editingDate && <div role="status" className="cb-hint">Editing target effective {editingDate}. Update the percentages below and select Save changes.</div>}<label style={fieldStyle}>Expected overall utilisation (%)<input ref={overallInput} className="cb-input" style={inputStyle} type="number" min="0" max="100" step="0.1" value={value} onChange={e=>setValue(e.target.value)}/><span className="cb-hint">Leave blank to use full weekly capacity.</span></label><label style={fieldStyle}>Expected billable utilisation (%)<input className="cb-input" style={inputStyle} type="number" min="0" max="100" step="0.1" value={billable} onChange={e=>setBillable(e.target.value)}/><span className="cb-hint">Leave blank for no billable target.</span></label>{readOnly ? <div className="cb-hint">Admin demo: settings are preview only. No changes are saved.</div> : <PersonalUtilisationVisibility key={member.id} memberId={member.id}/>}<label style={fieldStyle}>Effective from<input className="cb-input" style={inputStyle} type="date" required disabled={!!editingDate || busy} value={date} onChange={e=>{setDate(e.target.value);const r=[...history].filter(x=>x.effective_from<=e.target.value).sort((a,b)=>b.effective_from.localeCompare(a.effective_from))[0];setValue(r?.percentage??'');setBillable(r?.billable_percentage??'');}}/></label><div style={{padding:12,border:'1px solid var(--line)',borderRadius:8,display:'grid',gap:10,background:'var(--paper)'}}>{[['Weekly capacity',duration(capacity)],['Expected weekly recorded time',duration(weeklyTarget)],['Expected daily recorded time',duration(weeklyTarget/5)],['Expected weekly billable time',billable===''?'Not set':duration(capacity*Number(billable)/100)],['Expected daily billable time',billable===''?'Not set':duration(capacity*Number(billable)/500)]].map(([k,v])=><div key={k} style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><span>{k}</span><strong>{v}</strong></div>)}<div className="cb-hint">Preview uses current capacity and five working days, before leave adjustments.</div></div>{history.length>0&&<div style={{display:'grid',gap:8,minWidth:0}}><strong>Utilisation history</strong><div className="cb-hint">Edit an entry to correct its percentage, or delete it to restore the preceding target. Blank means full capacity from the selected date.</div><div style={{maxHeight:180,overflowY:'auto',display:'grid',gap:6}}>{[...history].sort((a,b)=>b.effective_from.localeCompare(a.effective_from)).map(r=><div key={r.effective_from} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',padding:'6px 0',borderBottom:'1px solid var(--line)'}}><span>{r.effective_from} · {r.percentage==null?'Capacity':r.percentage+'%'} overall · {r.billable_percentage==null?'No billable target':r.billable_percentage+'% billable'}</span><div style={{display:'flex',gap:6}}><button type="button" className="cb-btn cb-btn-sm" disabled={busy || readOnly} onClick={()=>editHistory(r)}>Edit</button><button type="button" className="cb-btn cb-btn-sm" disabled={busy || readOnly} onClick={()=>remove(r)}>Delete</button></div></div>)}</div></div>}{error&&<div role="alert">{error}</div>}</div><div className="cb-modal-foot"><button className="cb-btn" type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={busy || readOnly} type="submit">{busy?'Saving…':editingDate?'Save changes':'Save'}</button></div></form></div>,portalHost.current)}</>;

}
function TrendTable({children, label}) {
  const top = useRef(null), body = useRef(null);
  const [metrics, setMetrics] = useState({width:0, overflow:false});
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => {
      const width = el.scrollWidth;
      const overflow = width > el.clientWidth + 1;
      setMetrics(previous => previous.width === width && previous.overflow === overflow ? previous : {width,overflow});
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (top.current && body.current) top.current.scrollLeft = body.current.scrollLeft;
  }, [metrics]);
  const sync = (source, destination) => {
    if (source.current && destination.current && Math.abs(source.current.scrollLeft - destination.current.scrollLeft) > 1) {
      destination.current.scrollLeft = source.current.scrollLeft;
    }
  };
  return <div className="cb-trends-table-frame">
    {metrics.overflow && <div className="cb-trends-scroll-top" ref={top} onScroll={() => sync(top,body)} tabIndex={0} role="region" aria-label={`${label} horizontal scrollbar`}><div style={{width:metrics.width,height:1}}/></div>}
    <div className="cb-table-wrap cb-trends-table-scroll" ref={body} onScroll={() => sync(body,top)} tabIndex={0} role="region" aria-label={`${label} table`}>{children}</div>
  </div>;
}

export default function ActivityTimeTrends({pods=[], demoAdmin=false}) {
  const [preset,setPreset]=useState('this_month');
  const [from,setFrom]=useState(()=>trendRange('this_month')[0]),[to,setTo]=useState(()=>trendRange('this_month')[1]),[member,setMember]=useState(''),[pod,setPod]=useState(''),[group,setGroup]=useState('day'),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[sort,setSort]=useState('ratio'),[barsOpen,setBarsOpen]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);
  const reportRef=useRef(null);
  const requestRange=trendRequestRange(from,to,new Date(),preset);
  const choosePreset=value=>{setPreset(value);if(value!=='custom'){const [a,b]=trendRange(value);setFrom(a);setTo(b);}};
  useEffect(()=>{let active=true;setError('');setData(null);setExportOpen(false);const range=trendRequestRange(from,to,new Date(),preset);if(range.future||range.empty||range.error){setBusy(false);return;}setBusy(true);api.getActivityTimeTrends({...range,...(demoAdmin?{demo_admin:true}:{}),...(member?{member_id:member}:{}),...(pod?{pod_id:pod}:{})}).then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[from,to,member,pod,preset,demoAdmin]);
  const allRows=data?.rows||[]; const people=data?.members||[];
  const {scheduled:rows,outside:outsideRows}=useMemo(()=>partitionTrendRows(data?.rows||[]),[data]);
  const outsideTotal=summarise(outsideRows);
  const outsideWork=outsideRows.filter(r=>r.recorded_seconds>0);
  const team=useMemo(()=>people.map(p=>({...p,...summarise(rows.filter(r=>r.member_id===p.id))})).filter(p=>p.eligible||p.recorded_seconds!=null) .sort((a,b)=>{if(!a.assessed || !b.assessed) return Number(!a.assessed)-Number(!b.assessed)||a.name.localeCompare(b.name); if(sort==='shortfall') return b.assessedShortfall-a.assessedShortfall; if(sort==='inactivity') return (b.inactivity_seconds??-1)-(a.inactivity_seconds??-1); return (a.assessedTarget>0?a.assessedRecorded/a.assessedTarget:Infinity)-(b.assessedTarget>0?b.assessedRecorded/b.assessedTarget:Infinity);}),[data,sort]);
  const buckets=useMemo(()=>{const m=new Map();for(const r of rows){const key=period(r.date,group);if(!m.has(key))m.set(key,[]);m.get(key).push(r);}return [...m].sort(([a],[b])=>a.localeCompare(b)).map(([key,rs])=>({key,...summarise(rs)}));},[data,group]);
  const chartMax=Math.max(1,...buckets.flatMap(r=>[r.capacity_seconds||0,r.recorded_seconds||0,r.inactivity_seconds||0]));
  const total=summarise(rows); const shortfall=r=>r.assessed ? r.assessedShortfall : null;
  const download=()=>{setExportOpen(false);const csv=activityTrendCsv(allRows,people);const u=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='activity-time-trends.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
  const printReport=()=>{setExportOpen(false);printActivityReport(reportRef.current, {from,to,pod:pod?pods.find(p=>p.id===pod)?.name||'Selected pod':'All permitted pods',employee:member?people.find(p=>p.id===member)?.name||'Selected employee':'All permitted employees',group:({day:'Daily',week:'Weekly',month:'Monthly'})[group]}, buckets, group, graphValue, graphDetailFormat, periodLabel);};
  const table=(items,label)=> <TrendTable label={label}><table className="cb-table"><thead><tr>{[label,'Capacity','Expected utilisation','Expected billable %','Billable target','Target','Recorded','Billable','Non-billable','Unclassified','Overall utilisation %','Billable utilisation %','Assessed target %','Assessed shortfall','Automatic','Recovered','Manual','Net working presence','Unallocated','Inactivity','Locked','Coverage','Data status'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{items.map(r=><tr key={r.id||r.key}><td><strong>{r.name||periodLabel(r.key,group)}</strong></td>{[hours(r.capacity_seconds),percent(r.target_seconds,r.capacity_seconds),percent(r.billable_target_seconds,r.billableTargetCapacity),hours(r.billable_target_seconds),hours(r.target_seconds),hours(r.recorded_seconds),hours(r.billable_seconds),hours(r.non_billable_seconds),hours(r.unclassified_seconds),percent(r.recorded_seconds,r.capacity_seconds),percent(r.billable_seconds,r.capacity_seconds),percent(r.assessedRecorded,r.assessedTarget),hours(shortfall(r)),hours(r.automatic_seconds),hours(r.recovered_seconds),hours(r.manual_seconds),hours(r.active_seconds),hours(r.unallocated_seconds),hours(r.inactivity_seconds),hours(r.locked_seconds),`${r.observed}/${r.eligible} days`,!r.eligible?'No scheduled days':!r.assessed?'Insufficient data':r.assessed<r.eligible?'Partial coverage':'Observed'].map((v,i)=><td key={i} style={{whiteSpace:'nowrap'}}>{v}</td>)}</tr>)}</tbody></table></TrendTable>;
  return <section className="cb-trends-report" ref={reportRef}><div><div className="cb-trends-title-row"><div className="cb-page-title cb-serif">Activity &amp; Time Trends</div><div className="cb-trends-export" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setExportOpen(false);}} onKeyDown={e=>{if(e.key==='Escape'){setExportOpen(false);e.currentTarget.querySelector('button')?.focus();}}}><button type="button" className="cb-btn" aria-expanded={exportOpen} disabled={!data||busy} onClick={()=>setExportOpen(v=>!v)}>Export ▾</button>{exportOpen&&<div className="cb-trends-export-menu"><button className="cb-btn" disabled={!allRows.length||busy} onClick={download}>Export CSV</button><button className="cb-btn" disabled={!data||busy} onClick={printReport}>Export PDF</button></div>}</div></div><div className="cb-hint">Completed scheduled weekdays only. Non-working-day records are shown separately. Recorded time includes automatic, recovered and manual time, net of adjustments. Low recorded time is a review signal, not proof of underworking.</div></div><div className="cb-trends-filter-panel"><div className="cb-tabs cb-trends-presets">{trendPresets.map(([value,label])=><button type="button" key={value} className={`cb-tab ${preset===value?'active':''}`} aria-pressed={preset===value} onClick={()=>choosePreset(value)}>{label}</button>)}</div><div className="cb-trends-filters">{[['From',from,setFrom],['To',to,setTo]].map(([label,v,set])=><label key={label}>{label}<input type="date" className="cb-input" value={v} onChange={e=>{setPreset('custom');set(e.target.value);}}/></label>)}<label>Pod<select className="cb-select" value={pod} onChange={e=>{setPod(e.target.value);setMember('');}}><option value="">All permitted pods</option>{pods.filter(p=>!data||people.some(m=>m.pod_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Employee<select className="cb-select" value={member} onChange={e=>setMember(e.target.value)}><option value="">All permitted employees</option>{people.filter(p=>!pod||p.pod_id===pod).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Group<select className="cb-select" value={group} onChange={e=>setGroup(e.target.value)}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></label></div></div>{(requestRange.future||requestRange.empty)&&<div className="cb-trends-empty"><strong>No completed working days yet</strong><div className="cb-hint">{requestRange.empty?'No days in this period have been completed yet.':'This range is in the future. Activity and shortfalls will appear only after working days are completed.'}</div></div>}{requestRange.error&&<div role="alert">{requestRange.error}</div>}{error&&<div role="alert">{error}</div>}{busy&&<div>Loading report…</div>}{data&&!requestRange.future&&!requestRange.empty&&!requestRange.error&&<><div className="cb-trends-summary">{[
      ['Working time & utilisation', [['Working capacity',hours(total.capacity_seconds)],['Recorded target',hours(total.target_seconds)],['Total recorded',hours(total.recorded_seconds)],['Overall utilisation',percent(total.recorded_seconds,total.capacity_seconds),'primary']]],
      ['Billable performance', [['Billable utilisation',percent(total.billable_seconds,total.capacity_seconds),'primary'],['Expected billable %',percent(total.billable_target_seconds,total.billableTargetCapacity)],['Billable target',hours(total.billable_target_seconds)],['Billable time',hours(total.billable_seconds)],['Non-billable time',hours(total.non_billable_seconds)],['Unclassified time',hours(total.unclassified_seconds)]]],
      ['Time accountability', [['Assessed target %',percent(total.assessedRecorded,total.assessedTarget)],['Assessed shortfall',hours(shortfall(total))],['Observed inactivity',hours(total.inactivity_seconds)],['Unverified target',hours(total.unverifiedTarget)]]]
    ].map(([heading,metrics])=><section key={heading} className="cb-trends-metric-group"><h3>{heading}</h3><div className={`cb-trends-stats cb-trends-stats-${metrics.length}`}>{metrics.map(([k,v,emphasis])=><div key={k} className={`cb-trends-stat ${emphasis?'cb-trends-stat-primary':''}`}><div className="cb-stat-label">{k}</div><strong className="cb-stat-num">{v}</strong></div>)}</div>{heading==='Billable performance'&&total.recorded_seconds>0&&<><div className="cb-trends-billing-mix" aria-label="Recorded time composition">{[['Billable',total.billable_seconds,'billable'],['Non-billable',total.non_billable_seconds,'nonbillable'],['Unclassified',total.unclassified_seconds,'unclassified']].map(([label,seconds,kind])=><span key={kind} className={`cb-trends-mix-${kind}`} title={`${label}: ${hours(seconds)}`} style={{width:`${Math.max(0,(seconds||0)/total.recorded_seconds*100)}%`}}/>)}</div><div className="cb-trends-billing-legend" aria-label="Recorded time composition legend">{[['Billable','billable'],['Non-billable','nonbillable'],['Unclassified','unclassified']].map(([label,kind])=><span key={kind}><i aria-hidden="true" className={`cb-trends-mix-${kind}`}/>{label}</span>)}</div></>}</section>)}</div>{data.warnings.filter(w=>!/^(Billing breakdown uses|Inactivity measures)/.test(w)).map(w=><div key={w} className="cb-hint" role="status">{w}</div>)}<details className="cb-trends-methodology"><summary>Calculation methodology &amp; reporting notes</summary>{data.warnings.filter(w=>/^(Billing breakdown uses|Inactivity measures)/.test(w)).map(w=><div key={w} className="cb-hint">{w}</div>)}<div className="cb-hint">Assessed shortfall sums daily deficits only for scheduled days with presence evidence. Unverified target covers scheduled days without presence evidence; recorded totals include all valid scheduled-day time; non-working-day time is shown separately. Expected utilisation is the capacity-weighted effective setting (blank counts as 100%). Overall and billable utilisation divide recorded and billable hours respectively by full leave-adjusted capacity, including unverified scheduled days. Expected billable percentage uses capacity on days with configured billable targets only; billable target hours exclude unconfigured days. Actual billable utilisation uses all scheduled capacity. Coverage shows days with eligible inactivity observations.</div></details><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><h3 className="cb-trends-heading">Employee comparison</h3><label className="cb-trends-sort">Sort by <select className="cb-select" style={{width:'auto'}} value={sort} onChange={e=>setSort(e.target.value)}><option value="ratio">Assessed target % (lowest)</option><option value="shortfall">Assessed shortfall (highest)</option><option value="inactivity">Inactivity (highest)</option></select></label></div>{table(team,'Employee')}<div className="cb-trends-bars-heading"><h3 className="cb-trends-heading">Historical trend</h3><button type="button" className="cb-btn cb-btn-sm" aria-expanded={barsOpen} aria-controls="cb-trends-bars" onClick={()=>setBarsOpen(v=>!v)}>{barsOpen?'Hide bars':'Show bars'}</button></div><div className="cb-hint">Only scheduled weekdays contribute to these bars, the table and the graph. Full-day leave, holidays and weekends are excluded using the available schedule data. Weekly buckets begin Monday. Inactivity is shown only where observations exist; locked time is included in inactivity, not added to it.</div>{barsOpen&&<div id="cb-trends-bars" className="cb-trends-bars"><div className="cb-trends-bar-row cb-trends-bar-header"><span>Period</span><span>Hours</span><span>Target achieved (%)</span></div>{buckets.map(r=>{const max=chartMax;return <div key={r.key} className="cb-trends-bar-row"><span className="cb-trends-bar-date">{r.key}{group==='day'&&<small>{weekdayLabel(r.key)}</small>}</span><div style={{display:'grid',gap:2}}>{[['Target',r.target_seconds,'#8092a3'],['Recorded',r.recorded_seconds,'#348563'],['Inactivity',r.inactivity_seconds,'#cf9251']].map(([label,v,c])=><div key={label} style={{display:'flex',alignItems:'center',gap:8}}><span style={{width:66,fontSize:11}}>{label}</span><div style={{flex:1,height:7,background:'var(--line)',borderRadius:4}}><div style={{height:7,width:`${(v||0)/max*100}%`,background:c,borderRadius:4}}/></div><span className="cb-trends-bar-hours">{hours(v)}</span></div>)}</div><span className="cb-trends-bar-percent" title="Assessed target achieved; days with presence evidence only">{percent(r.assessedRecorded,r.assessedTarget)}</span></div>;})}</div>}{table(buckets,'Period')}<TrendGraph buckets={buckets} grouping={group}/>{!rows.length&&<div className="cb-hint">No completed scheduled working days in this selection.</div>}{outsideRows.length>0&&<div className="cb-tmpl-card" style={{padding:16,minWidth:0}}><h3 className="cb-trends-heading">Non-working-day activity</h3><div className="cb-hint">Weekends and weekdays with zero scheduled capacity are excluded from the main report, including its recorded totals and targets. Valid recorded work remains available here and in the CSV. Full-day leave and holiday classification depends on available leave data.</div><div style={{margin:'12px 0'}}><strong>{hours(outsideTotal.recorded_seconds)}</strong> recorded across {outsideWork.length} employee-days · {outsideRows.length} non-working-day records</div>{outsideWork.length>0&&<TrendTable label="Non-working-day activity"><table className="cb-table"><thead><tr>{['Employee','Date','Recorded','Billable','Non-billable','Unclassified','Automatic','Recovered','Manual'].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{outsideWork.map(r=><tr key={`${r.member_id}:${r.date}`}><td>{people.find(p=>p.id===r.member_id)?.name||''}</td><td>{r.date}</td>{['recorded_seconds','billable_seconds','non_billable_seconds','unclassified_seconds','automatic_seconds','recovered_seconds','manual_seconds'].map(k=><td key={k}>{hours(r[k])}</td>)}</tr>)}</tbody></table></TrendTable>}</div>}</>}</section>;
}

// Keep endpoint labels and distribute intermediate labels without crowding.
function trendLabelIndices(count, plotWidth) {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const minSpacing = 96;
  const pointSpacing = plotWidth / (count - 1);
  const minSteps = Math.max(1, Math.ceil(minSpacing / pointSpacing));
  const intervals = Math.max(1, Math.min(8, Math.floor((count - 1) / minSteps)));
  return Array.from({length: intervals + 1}, (_, i) => Math.round(i * (count - 1) / intervals));
}

function TrendGraph({buckets,grouping}) {
  const plot = useRef(null);
  const [availableWidth,setAvailableWidth] = useState(650);
  const [hidden,setHidden] = useState([]);
  const [mode,setMode] = useState('hours');
  const [selected,setSelected] = useState(null);
  useEffect(() => {
    if (!plot.current) return;
    const el=plot.current;
    const measure=()=>setAvailableWidth(Math.max(1,Math.floor(el.clientWidth)));
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    return ()=>observer.disconnect();
  }, [buckets.length > 0]);
  if (!buckets.length) return null;
  // Match SVG units to actual display pixels so labels and lines do not scale up.
  const width=Math.max(320,availableWidth,buckets.length*46+90), height=260, left=64, right=40, top=16, bottom=48;
  const series=[['Target','target_seconds','#8092a3'],['Recorded','recorded_seconds','#348563'],['Inactivity','inactivity_seconds','#cf9251']];
  const modeSeries=mode==='hours'?series:mode==='utilisation'?[['Expected overall','target_seconds','#8092a3'],['Overall utilisation','recorded_seconds','#348563'],['Expected billable','billable_target_seconds','#a76c9c'],['Billable utilisation','billable_seconds','#4779ae']]:series.slice(0,2);
  const visible=modeSeries.filter(([,k])=>!hidden.includes(k));
  const value=(r,k)=>graphValue(r,k,mode);
  const format=v=>mode==='hours'?axisHours(v):v==null?'—':`${v.toFixed(1)}%`;
  const detailFormat=v=>graphDetailFormat(v,mode);
  const max=Math.max(mode==='hours'?3600:100,...buckets.flatMap(r=>visible.map(([,k])=>value(r,k)??0)));
  const active=buckets.findIndex(r=>r.key===selected);
  const x=i=>left+(width-left-right)*(buckets.length===1?0.5:i/(buckets.length-1));
  const y=v=>height-bottom-(height-top-bottom)*v/max;
  const path=k=>{let drawing=false;return buckets.map((r,i)=>{if(value(r,k)==null){drawing=false;return '';}const command=drawing?'L':'M';drawing=true;return `${command}${x(i)} ${y(value(r,k))}`;}).join(' ');};
  const labelIndices=new Set(trendLabelIndices(buckets.length,width-left-right));
  return <div className="cb-tmpl-card" data-print-trend-graph="true" style={{padding:16,minWidth:0}}><h3 className="cb-trends-heading">Historical trend graph</h3><div className="cb-trends-graph-mode" role="group" aria-label="Graph units">{['hours','percentage','utilisation'].map(m=><button key={m} type="button" className="cb-btn cb-btn-sm" aria-pressed={mode===m} onClick={()=>{setMode(m);setHidden([]);}}>{m==='hours'?'Hours':m==='percentage'?'Percentage':'Utilisation'}</button>)}</div><div className="cb-hint">{mode==='hours'?'Period totals in hours. Missing inactivity observations are shown as gaps; partially observed periods reflect only available records. Half-day leave has no lunch allowance; two-hour short leave retains the allowance when leave timing is verified.':mode==='utilisation'?'Overall and billable recorded hours divided by leave-adjusted capacity. Unknown billing types are excluded from billable time. Expected billable is weighted over configured days only; actual billable uses all scheduled capacity. No configured billable target is shown as a gap. Periods with zero capacity are gaps.':'Assessed recorded time as a percentage of assessed target. Periods without an assessed target are gaps; 100% is the target. Inactivity remains available in Hours view.'}</div><div className="cb-trends-legend">{modeSeries.map(([label,k,c])=><button type="button" key={k} className="cb-btn cb-btn-sm cb-trends-series" aria-pressed={!hidden.includes(k)} onClick={()=>setHidden(old=>old.includes(k)?old.filter(v=>v!==k):old.length<modeSeries.length-1?[...old,k]:old)}><span style={{width:18,height:3,background:c}}/>{label}</button>)}</div><div ref={plot} className="cb-trends-plot"><svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} style={{display:'block',maxWidth:'none'}} role="group" aria-label="Interactive historical trend graph" onPointerLeave={()=>setSelected(null)}>{[0,1,2,3,4].map(i=>{const v=max*i/4;return <g key={i}><line x1={left} x2={width-right} y1={y(v)} y2={y(v)} stroke="var(--line)"/><text x={left-8} y={y(v)+4} textAnchor="end" fontSize="11" fill="var(--ink-soft)">{format(v)}</text></g>;})}{buckets.map((r,i)=>labelIndices.has(i)&&<text key={r.key} x={x(i)} y={height-bottom+19} textAnchor="middle" fontSize="11" fill="var(--ink-soft)"><tspan x={x(i)}>{r.key}</tspan>{grouping==='day'&&<tspan x={x(i)} dy="14">{weekdayLabel(r.key)}</tspan>}</text>)}{visible.map(([label,k,c])=><g key={k}><path d={path(k)} fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round"/>{buckets.map((r,i)=>value(r,k)!=null&&<circle key={r.key} cx={x(i)} cy={y(value(r,k))} r="3" fill={c}><title>{`${periodLabel(r.key,grouping)} · ${label}: ${detailFormat(value(r,k))}`}</title></circle>)}</g>)}{active>=0&&<line x1={x(active)} x2={x(active)} y1={top} y2={height-bottom} stroke="var(--ink-soft)" strokeDasharray="4 4" pointerEvents="none"/>}{buckets.map((r,i)=>{const start=i===0?left:(x(i-1)+x(i))/2;const end=i===buckets.length-1?width-right:(x(i)+x(i+1))/2;return <rect key={r.key} x={start} y={top} width={Math.max(1,end-start)} height={height-top-bottom} fill="transparent" tabIndex={0} role="button" aria-label={`${periodLabel(r.key,grouping)}: ${visible.map(([label,k])=>`${label} ${detailFormat(value(r,k))}`).join(', ')}`} onPointerEnter={()=>setSelected(r.key)} onFocus={()=>setSelected(r.key)} onBlur={()=>setSelected(null)} onClick={()=>setSelected(r.key)} onKeyDown={e=>{if(e.key==='Escape')setSelected(null);if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(r.key);}}}/>;})}</svg></div><div className="cb-trends-tooltip" aria-live="polite">{active>=0?<><strong>{periodLabel(buckets[active].key,grouping)}</strong>{visible.map(([label,k,c])=><span key={k}><span className="cb-trends-dot" style={{background:c}}/>{label}: <strong>{k==='inactivity_seconds' && value(buckets[active],k)==null && buckets[active].unassessedPartial ? 'Not assessed – partial-day leave' : detailFormat(value(buckets[active],k))}</strong></span>)}</>:<span className="cb-hint">Hover, tap or focus a period to see exact values. Select a legend item to toggle a series.</span>}</div></div>;
}
