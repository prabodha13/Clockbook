import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { api } from './api.js';
import { filterWorkload, workloadTotals, workloadPeriods, workloadHours as hours, workloadRate, workloadPresets, workloadRange, workloadLabelIndices, workloadCsv } from './clientWorkloadReport.js';
import { printClientWorkload } from './clientWorkloadPrint.js';
import './clientWorkloadReport.css';

const count=v=>Number(v||0).toLocaleString();
const avg=v=>v==null?'N/A':`${Number(v).toFixed(2)} min`;
const rate=v=>v==null?'N/A':v.toFixed(1);
const columns=[['bank_count','Bank net transactions',count],['bank_seconds','Bank time',hours],['bank_minutes_per_item','Bank avg / transaction',avg],['bank_rate','Bank transactions / hr',(v,r)=>rate(workloadRate(r.bank_seconds,r.bank_count))],['dext_count','Dext net bills',count],['dext_seconds','Dext time',hours],['dext_minutes_per_item','Dext avg / bill',avg],['dext_rate','Dext bills / hr',(v,r)=>rate(workloadRate(r.dext_seconds,r.dext_count))],['ap_seconds','AP review',hours],['ar_seconds','AR review',hours],['total_seconds','Client time',hours]];
const colors=['#348563','#b47732','#577ba8','#7259a5','#82949d','#c16a7a','#929041','#997258'];
const valid=v=>v!=null&&Number.isFinite(Number(v));
function WorkloadComparisonChart({periods,title,series,unit='count'}) {
  const [hidden,setHidden]=useState([]),[focus,setFocus]=useState(null),[availableWidth,setAvailableWidth]=useState(900);
  const ref=useRef(null);
  useEffect(()=>{const node=ref.current;if(!node)return;const measure=()=>setAvailableWidth(Math.max(470,node.clientWidth||900));measure();if(typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[]);
  const width=availableWidth,height=285,left=68,right=40,top=20,bottom=42,plotW=width-left-right,plotH=height-top-bottom;
  const lines=series.map((s,i)=>({...s,color:colors[i%colors.length],values:periods.map(p=>{const v=s.get(p);return valid(v)?Number(v):null;})}));
  const shown=lines.filter(s=>!hidden.includes(s.label));
  const values=shown.flatMap(s=>s.values).filter(v=>v!=null),lo=Math.min(0,...values),hi=Math.max(1,...values),span=hi-lo||1;
  const x=i=>left+(periods.length===1?plotW/2:i*plotW/(periods.length-1));
  const y=v=>top+(hi-v)/span*plotH;
  const labels=new Set(workloadLabelIndices(periods.length,plotW));
  const format=v=>v==null?'N/A':unit==='hours'?hours(v*3600):unit==='minutes'?avg(v):Number(v).toLocaleString(undefined,{maximumFractionDigits:2});
  const axis=v=>unit==='hours'?`${v.toFixed(1)}h`:unit==='minutes'?`${v.toFixed(1)}m`:Number(v.toFixed(1)).toLocaleString();
  const exportSpec={title,unit,periods:periods.map(p=>p.period),series:lines.map(({label,color,values})=>({label,color,values}))};
  const index=focus!=null&&focus<periods.length?focus:null;
  return <section className="cb-workload-chart" data-workload-chart={JSON.stringify(exportSpec)}><h3>{title}</h3>
    <div className="cb-workload-chart-legend">{lines.map(s=><button key={s.label} type="button" className="cb-btn cb-btn-sm" aria-pressed={!hidden.includes(s.label)} onClick={()=>setHidden(v=>v.includes(s.label)?v.filter(k=>k!==s.label):[...v,s.label])}><i style={{background:s.color}}/>{s.label}</button>)}</div>
    <div className="cb-workload-plot" ref={ref}>
    {periods.length===0||values.length===0?<div className="cb-hint" style={{padding:'36px 0',textAlign:'center'}}>No available values for this selection.</div>:<svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} style={{width:availableWidth}}>
      {[0,.25,.5,.75,1].map(f=>{const v=lo+span*f;return <g key={f}><line x1={left} x2={width-right} y1={y(v)} y2={y(v)} stroke="var(--line)"/><text x={left-9} y={y(v)+4} textAnchor="end" fontSize="11" fill="var(--ink-soft)">{axis(v)}</text></g>;})}
      {periods.map((p,i)=>labels.has(i)?<text key={p.period} x={x(i)} y={height-17} textAnchor="middle" fontSize="11" fill="var(--ink-soft)">{p.period}</text>:null)}
      {shown.map(s=>{let path='',open=false;s.values.forEach((v,i)=>{if(v==null){open=false;return;}path+=`${open?' L':' M'}${x(i)},${y(v)}`;open=true;});return <g key={s.label}><path d={path} fill="none" stroke={s.color} strokeWidth="2"/>{s.values.map((v,i)=>v==null?null:<circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={s.color}/>)}</g>;})}
      {index!=null&&<line x1={x(index)} x2={x(index)} y1={top} y2={height-bottom} stroke="var(--ink-soft)" strokeDasharray="4 4"/>}
      {periods.map((p,i)=>{const step=periods.length===1?plotW:plotW/(periods.length-1),a=Math.max(left-12,x(i)-step/2),b=Math.min(width-right+12,x(i)+step/2);return <rect key={p.period} role="button" aria-label={`${p.period}: ${shown.map(s=>`${s.label} ${format(s.values[i])}`).join(', ')}`} tabIndex={0} x={a} y={top} width={b-a} height={plotH} fill="transparent" onMouseEnter={()=>setFocus(i)} onFocus={()=>setFocus(i)} onClick={()=>setFocus(i)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFocus(i);}}}/>;})}
    </svg>}</div>
    <div className="cb-workload-tooltip">{index==null?<span className="cb-hint">Hover, tap or focus a period to see exact values. Select a legend item to toggle a series.</span>:<><strong>{periods[index].period}</strong>{shown.map(s=><span key={s.label}><i style={{background:s.color}}/>{s.label}: <strong>{format(s.values[index])}</strong></span>)}</>}</div>
  </section>;
}
function WorkloadTable({headers,rows}) {
  const top=useRef(null),bottom=useRef(null),spacer=useRef(null);
  useEffect(()=>{const node=bottom.current;if(!node)return;const update=()=>{if(spacer.current)spacer.current.style.width=`${node.scrollWidth}px`;if(top.current)top.current.hidden=node.scrollWidth<=node.clientWidth;};update();if(typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(update);observer.observe(node);if(node.firstElementChild)observer.observe(node.firstElementChild);return()=>observer.disconnect();},[headers.length,rows.length]);
  return <div><div className="cb-workload-scroll-top" ref={top} style={{overflowX:'auto',overflowY:'hidden'}} onScroll={e=>{if(bottom.current&&bottom.current.scrollLeft!==e.currentTarget.scrollLeft)bottom.current.scrollLeft=e.currentTarget.scrollLeft;}}><div ref={spacer} style={{height:1}}/></div><div className="cb-workload-table" ref={bottom} onScroll={e=>{if(top.current&&top.current.scrollLeft!==e.currentTarget.scrollLeft)top.current.scrollLeft=e.currentTarget.scrollLeft;}}><table className="cb-table"><thead><tr>{headers.map((h,i)=><th key={i} className={i?'num':''}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.key||i}>{r.cells.map((c,j)=><td key={j} className={j?'num':''}>{c}</td>)}</tr>)}</tbody></table></div></div>;
}
function Metrics({groups}) {return <div className="cb-trends-summary">{groups.map(([title,items])=><section className="cb-trends-metric-group" key={title}><h3>{title}</h3><div className="cb-trends-stats">{items.map(([label,value,primary])=><div className={`cb-trends-stat ${primary?'cb-trends-stat-primary':''}`} key={label}><div className="cb-stat-label">{label}</div><strong className="cb-stat-num">{value}</strong></div>)}</div></section>)}</div>;}
export default function ClientWorkloadReportView({pods=[]}) {
  const [selectedBank,setSelectedBank]=useState(''),[grouping,setGrouping]=useState('monthly'),[clientId,setClientId]=useState(''),[pod,setPod]=useState(''),[search,setSearch]=useState(''),[hideInactive,setHideInactive]=useState(false),[sort,setSort]=useState('name'),[preset,setPreset]=useState('this_month');
  const [dateFrom,setDateFrom]=useState(()=>workloadRange('this_month')[0]),[dateTo,setDateTo]=useState(()=>workloadRange('this_month')[1]);
  const [result,setResult]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0),[exportOpen,setExportOpen]=useState(false);
  const reportRef=useRef(null);
  const requestKey=JSON.stringify([grouping,dateFrom,dateTo,refresh]);
  const validRange=(!dateFrom||!dateTo||dateFrom<=dateTo);
  useEffect(()=>{let active=true;setResult(null);setError('');setExportOpen(false);if(!validRange){setLoading(false);return()=>{active=false;};}setLoading(true);api.getClientWorkload(grouping,'',dateFrom,dateTo).then(data=>{if(active)setResult({key:requestKey,data});}).catch(err=>{if(active)setError(err.message||'Unable to load workload');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[requestKey,validRange]);
  // Do not render or export stale results while a new date/group request is pending.
  const data=result?.key===requestKey?result.data:null;
  const accessible=data?.clients||[];
  const podNames=Object.fromEntries(pods.map(p=>[p.id,p.name]));
  const podOptions=[...new Set(accessible.map(c=>c.pod_id).filter(Boolean))].map(id=>({id,name:podNames[id]||'Assigned pod'}));
  const podClients=filterWorkload(accessible,pod,'',false);
  const visible=useMemo(()=>filterWorkload(accessible,pod,search,hideInactive).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):(Number(b.summary[sort]||0)-Number(a.summary[sort]||0))||a.name.localeCompare(b.name)),[accessible,pod,search,hideInactive,sort]);
  const selected=podClients.find(c=>c.id===clientId)||null;
  const unavailableSelection=!!data&&!!clientId&&!selected;
  const reportReady=!!data&&!loading&&!unavailableSelection;
  const reportClients=selected?[selected]:visible;
  const total=selected?selected.summary:workloadTotals(visible.map(c=>c.summary));
  const activeCount=reportClients.filter(c=>c.periods?.length).length;
  const periods=selected?selected.periods:workloadPeriods(visible);
  const bankNames=selected?.summary.bank_accounts.map(a=>a.name)||[];
  const activeBank=bankNames.includes(selectedBank)?selectedBank:(bankNames[0]||'');
  const bankPeriods=(selected?.periods||[]).map(p=>{const b=p.bank_accounts.find(a=>a.name===activeBank);return {period:p.period,processed:b?.processed??0,seconds:b?.seconds??0,minutes_per_item:b?.minutes_per_item??null};});
  const selectClient=id=>{setClientId(id);setSelectedBank('');};
  const choosePreset=p=>{const [a,b]=workloadRange(p);setPreset(p);setDateFrom(a);setDateTo(b);};
  const meta={from:dateFrom||'All dates',to:dateTo||'All dates',grouping,podNames};
  const exportMeta=`${meta.from} to ${meta.to} | ${pod==='__unassigned__'?'Unassigned':podNames[pod]||(pod?'Assigned pod':'All permitted pods')} | ${selected?.name||'All displayed clients'} | ${grouping}${!selected&&search?` | Search: ${search}`:''}${!selected&&hideInactive?' | Active clients only':''}`;
  const download=()=>{if(!reportReady)return;const blob=new Blob([workloadCsv(reportClients,meta)],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ClockBook_Client_Workload.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setExportOpen(false);};
  const print=()=>{if(!reportReady)return;setExportOpen(false);try{printClientWorkload(reportRef.current,exportMeta);}catch(err){setError(err.message||'Unable to export PDF');}};
  const summaryGroups=[['Client workload',[['Clients with activity',count(activeCount)],['Total client time',hours(total.total_seconds),true],['Average time / active client',activeCount?hours(total.total_seconds/activeCount):'N/A'],['Clients in selection',count(reportClients.length)]]],['Processing efficiency',[['Bank net transactions',count(total.bank_count)],['Bank processing time',hours(total.bank_seconds)],['Bank avg / transaction',avg(total.bank_minutes_per_item)],['Bank transactions / hour',rate(workloadRate(total.bank_seconds,total.bank_count))],['Dext net bills',count(total.dext_count)],['Dext processing time',hours(total.dext_seconds)],['Dext avg / bill',avg(total.dext_minutes_per_item)],['Dext bills / hour',rate(workloadRate(total.dext_seconds,total.dext_count))]]],['Review workload',[['AP review',hours(total.ap_seconds)],['AR review',hours(total.ar_seconds)]]]];
  const volumeSeries=[{label:'Bank net transactions',get:p=>p.bank_count},{label:'Dext net bills',get:p=>p.dext_count}];
  const efficiencySeries=[...(selected?bankNames.map(name=>({label:name,get:p=>p.bank_accounts.find(a=>a.name===name)?.minutes_per_item??null})):[{label:'Bank (blended)',get:p=>p.bank_minutes_per_item}]),{label:'Dext bills',get:p=>p.dext_minutes_per_item}];
  const timeSeries=[['Bank processing','bank_seconds'],['Dext processing','dext_seconds'],['AP review','ap_seconds'],['AR review','ar_seconds'],...(!selected?[['Total client time','total_seconds']]:[])].map(([label,key])=>({label,get:p=>Number(p[key]||0)/3600}));
  return <section className="cb-workload-report" ref={reportRef}>
    <div><div className="cb-page-head"><div><div className="cb-page-title cb-serif">Client Workload &amp; Efficiency</div><div className="cb-page-sub">Submitted ClockBook activity · Client-pod scoped · Original work dates · Actual averages, no fixed benchmark</div></div><div className="cb-workload-controls"><button className="cb-btn cb-btn-sm" onClick={()=>setRefresh(x=>x+1)} disabled={loading}><RotateCcw size={14}/> Refresh</button><div className="cb-trends-export" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setExportOpen(false);}} onKeyDown={e=>{if(e.key==='Escape')setExportOpen(false);}}><button className="cb-btn" aria-expanded={exportOpen} disabled={!reportReady} onClick={()=>setExportOpen(v=>!v)}>Export ▾</button>{exportOpen&&<div className="cb-trends-export-menu"><button className="cb-btn" onClick={download}>Export CSV</button><button className="cb-btn" onClick={print}>Export PDF</button></div>}</div></div></div></div>
    <div className="cb-trends-filter-panel"><div className="cb-tabs cb-trends-presets">{workloadPresets.map(([p,label])=><button key={p} type="button" className={`cb-tab ${preset===p?'active':''}`} aria-pressed={preset===p} onClick={()=>choosePreset(p)}>{label}</button>)}</div><div className="cb-trends-filters"><label>From<input className="cb-input" type="date" value={dateFrom} onChange={e=>{setPreset('');setDateFrom(e.target.value);}}/></label><label>To<input className="cb-input" type="date" value={dateTo} onChange={e=>{setPreset('');setDateTo(e.target.value);}}/></label><label>Pod<select className="cb-select" value={pod} onChange={e=>{setPod(e.target.value);selectClient('');}}><option value="">All permitted pods</option>{podOptions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}{accessible.some(c=>!c.pod_id)&&<option value="__unassigned__">Unassigned</option>}</select></label><label>Client<select className="cb-select" value={clientId} onChange={e=>selectClient(e.target.value)}><option value="">All authorised clients</option>{podClients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Comparison<select className="cb-select" value={grouping} onChange={e=>setGrouping(e.target.value)}><option value="weekly">Week by week</option><option value="monthly">Month by month</option><option value="yearly">Year by year</option></select></label></div></div>
    {!validRange&&<div className="cb-error" role="alert">Start date must not be later than end date.</div>}{error&&<div className="cb-error" role="alert">{error}</div>}{loading&&<div className="cb-hint">Loading workload…</div>}
    {data&&accessible.length===0&&<div className="cb-empty">No clients available. A Super Admin can assign client pods in Clients; report access must also be granted in Staff Permissions.</div>}
    {unavailableSelection&&<div className="cb-empty">The selected client is no longer available in this scope. <button className="cb-btn cb-btn-sm" onClick={()=>selectClient('')}>Clear client selection</button></div>}
    {data&&!unavailableSelection&&accessible.length>0&&<>
      {selected&&<div className="cb-workload-section-head"><h3>{selected.name}</h3><button className="cb-btn cb-btn-sm" onClick={()=>selectClient('')}>All clients</button></div>}
      <Metrics groups={summaryGroups}/>
      <details className="cb-trends-methodology"><summary>Calculation methodology &amp; reporting notes</summary><div className="cb-hint">Counts = opening outstanding minus closing outstanding (net reduction, possibly negative), not gross items processed. Average = corresponding minutes divided by net items when positive. Account averages remain separate; blended averages are weighted by net items, not averages of client averages. Rates are unavailable for non-positive counts or processing time. AP/AR review times are separate. Existing submitted task and original work-date rules apply, including weekend activity.</div></details>
      {!selected&&<><div className="cb-workload-section-head cb-workload-comparison-head"><h3>Client comparison</h3><div className="cb-workload-sort"><label className="cb-workload-sort-field">Search <input className="cb-input" type="search" value={search} placeholder="Client name or code" onChange={e=>setSearch(e.target.value)}/></label><label className="cb-workload-sort-check"><input type="checkbox" checked={hideInactive} onChange={e=>setHideInactive(e.target.checked)}/> Hide inactive clients</label><label className="cb-workload-sort-field">Sort by <select className="cb-select" value={sort} onChange={e=>setSort(e.target.value)}><option value="name">Client name</option><option value="total_seconds">Client time (highest)</option><option value="bank_count">Bank transactions (highest)</option><option value="dext_count">Dext bills (highest)</option><option value="ap_seconds">AP review (highest)</option><option value="ar_seconds">AR review (highest)</option></select></label></div></div>{visible.length?<WorkloadTable headers={['Client',...columns.map(c=>c[1])]} rows={visible.map(c=>({key:c.id,cells:[<button type="button" className="cb-workload-title-link" onClick={()=>selectClient(c.id)}>{c.name}</button>,...columns.map(([key,,format])=>format(c.summary[key],c.summary))]}))}/>:<div className="cb-hint">No clients match these filters.</div>}</>}
      <h3>Historical trends</h3>
      <WorkloadComparisonChart key={`${clientId}-volume`} periods={periods} title="Workload volumes by period" series={volumeSeries}/>
      <WorkloadComparisonChart key={`${clientId}-efficiency`} periods={periods} title={selected?'Average processing time by bank / gateway and Dext':'Average processing time (weighted overview)'} series={efficiencySeries} unit="minutes"/>
      <WorkloadComparisonChart key={`${clientId}-time`} periods={periods} title="Processing and review time by period" series={timeSeries} unit="hours"/>
      {selected&&<><div className="cb-workload-section-head"><h3>Bank / payment gateway detail</h3><label className="cb-workload-controls">Bank / gateway <select className="cb-select" value={activeBank} onChange={e=>setSelectedBank(e.target.value)}>{bankNames.map(name=><option key={name} value={name}>{name}</option>)}</select></label></div>{activeBank?<><div className="cb-hint">Selected account: {activeBank}. Counts and averages use this account only.</div><WorkloadComparisonChart key={`${clientId}-${activeBank}`} periods={bankPeriods} title={`${activeBank}: transaction volume`} series={[{label:'Net transactions',get:p=>p.processed}]}/><WorkloadTable headers={['Period','Net transactions','Processing time','Average / transaction']} rows={bankPeriods.map(p=>({key:p.period,cells:[p.period,count(p.processed),hours(p.seconds),avg(p.minutes_per_item)]}))}/></>:<div className="cb-hint">No submitted bank accounts for the selected period.</div>}
      <h3>Bank &amp; payment gateway breakdown</h3><WorkloadTable headers={['Bank / gateway','Net transactions','Time','Average / transaction']} rows={selected.summary.bank_accounts.map(a=>({key:a.name,cells:[a.name,count(a.processed),hours(a.seconds),avg(a.minutes_per_item)]}))}/></>}
      <h3>Period comparison</h3><WorkloadTable headers={['Period',...columns.map(c=>c[1])]} rows={periods.map(p=>({key:p.period,cells:[p.period,...columns.map(([key,,format])=>format(p[key],p))]}))}/>
    </>}
  </section>;
}
