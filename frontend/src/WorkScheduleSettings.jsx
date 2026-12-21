import React,{useEffect,useState} from "react";
import {Plus, X, Copy, Clock3, CalendarDays, Coffee, Pencil, Trash2, Archive, RefreshCw, Search, Users, CheckCircle2, History, ChevronDown} from "lucide-react";
import {dayStats,weekStats,suggestedBreak,breakIsPaid,editBreak} from "./workSchedulePreview.js";
import {api,getToken} from "./api";
import "./workScheduleSettings.css";
import {parseHolidayCSV,holidayCSV} from "./workScheduleCsv.js";
import {holidayDateLabel,nextHolidayDate} from "./holidayAnnouncements.js";
const weekdays=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const standard=()=>Array.from({length:7},(_,i)=>i<5?{start:540,end:1080,breaks:[[735,795]]}:null);
const clock=m=>m===1440?"24:00":String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
const minutes=s=>{if(!/^\d\d:\d\d$/.test(s))return -1;const [h,m]=s.split(":").map(Number);return m<60&&h<=24&&(h<24||m===0)?h*60+m:-1;};
const hours=n=>Math.floor(n/60)+"h"+(n%60?" "+n%60+"m":"");
const active=(rows,date)=>rows?.filter(r=>r.from<=date).slice(-1)[0];
const blankSchedule=(today,tz)=>({name:"",timezone:tz||"Asia/Colombo",from:today,calendar_id:"",days:standard()});
const durationLabel={full:"Full day",am:"First half",pm:"Second half"};
function Time({value,onChange,label,disabled}){
  const [text,setText]=useState(()=>clock(value));
  useEffect(()=>setText(clock(value)),[value]);
  return <input className="cb-input ws-time" aria-label={label} type="text" inputMode="numeric" placeholder="HH:MM" value={text} disabled={disabled} required pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" title="Enter a 24-hour time (HH:MM)" aria-invalid={minutes(text)<0}
    onChange={e=>{const next=e.target.value,m=minutes(next);setText(next);if(m>=0)onChange(m);}}/>;
}

function WeeklyPreview({days,stats}){
  const maximum=Math.max(1,...stats.rows.filter(r=>r.valid).map(r=>r.net));
  return <aside className="ws-week-preview" aria-label="Weekly capacity summary">
    <div className="ws-preview-title"><Clock3 size={17} aria-hidden="true"/> Planning capacity</div>
    <strong className="ws-preview-total">{stats.valid?hours(stats.net):"—"}</strong>
    <div className="ws-preview-caption">{stats.workingDays} working {stats.workingDays===1?"day":"days"} / week</div>
    <div className="ws-preview-totals"><div><span>Scheduled hours</span><strong>{stats.valid?hours(stats.gross):"—"}</strong></div><div><span>Unpaid breaks</span><strong>{stats.valid?hours(stats.unpaidBreaks):"—"}</strong></div><div><span>Paid breaks</span><strong>{stats.valid?hours(stats.paidBreaks):"—"}</strong></div><div className="ws-paid-total"><span>Paid hours</span><strong>{stats.valid?hours(stats.paid):"—"}</strong></div></div>
    <div className="ws-preview-days">{stats.rows.map((r,i)=><div key={i} className={"ws-preview-day"+(!days[i]?" is-off":"")}>
      <span>{weekdays[i].slice(0,3)}</span><div className="ws-preview-track" aria-hidden="true"><span style={{width:r.valid?(r.net/maximum*100)+"%":"0%"}}/></div><strong>{!days[i]?"Off":r.valid?hours(r.net):"—"}</strong>
    </div>)}</div>
    <div className="ws-preview-caption">Paid breaks count towards paid hours, but neither type is available for planning.</div>
  </aside>;
}

function ScheduleEditor({draft,setDraft,calendars,today,editable,busy,onSave,onCancel}){
  const stats=weekStats(draft.days);
  const [copyRevision,setCopyRevision]=useState(0);
  const updateDay=(i,row)=>setDraft(current=>({...current,days:current.days.map((r,j)=>i===j?row:r)}));
  const copyMonday=e=>{const invalid=e.currentTarget.form?.querySelector('[aria-label^="Monday"]:invalid');if(invalid){invalid.reportValidity();return;}setDraft(current=>({...current,days:current.days.map((r,i)=>i>0&&i<5&&r?structuredClone(current.days[0]):r)}));setCopyRevision(r=>r+1);};
  return <form className="ws-schedule-editor" onSubmit={e=>{e.preventDefault();if(stats.valid)onSave();}}>
    <header className="ws-editor-header"><h2>{draft.id?"Edit work schedule":"New work schedule"}</h2></header>
    <div className="ws-editor-details ws-fields">
      <label>Schedule name<input className="cb-input" required maxLength={120} placeholder="e.g. Sri Lanka Standard" value={draft.name} onChange={e=>setDraft(d=>({...d,name:e.target.value}))}/></label>
      <label>Time zone<input className="cb-input" required disabled={!!draft.id} value={draft.timezone} onChange={e=>setDraft(d=>({...d,timezone:e.target.value}))}/></label>
      <label>Effective from<input className="cb-input" type="date" required min={today} value={draft.from} onChange={e=>setDraft(d=>({...d,from:e.target.value}))}/></label>
      <label>Public holiday calendar<select className="cb-input" value={draft.calendar_id} onChange={e=>setDraft(d=>({...d,calendar_id:e.target.value}))}><option value="">Calamari · employee holiday calendar</option>{calendars.map(([id,c])=><option key={id} value={id}>{c.name}</option>)}</select></label>
    </div>
    <div className="ws-editor-body">
      <div className="ws-week-editor">
        <div className="ws-week-heading"><div><h3>Weekly working hours</h3><span className="cb-hint">24-hour times · paid or unpaid breaks</span></div><button type="button" className="cb-btn cb-btn-sm" onClick={copyMonday} disabled={busy||!draft.days[0]||!stats.rows[0].valid||!draft.days.slice(1,5).some(Boolean)} title="Copy Monday hours and breaks to Tuesday–Friday working days only"><Copy size={13}/> Copy Monday to weekdays</button></div>
        <div className="ws-week-table">
          <div className="ws-day-head" aria-hidden="true"><span>Working day</span><span>Working hours</span><span>Breaks</span><span>Planning hours</span></div>
          {draft.days.map((d,i)=>{
            const row=stats.rows[i],nextBreak=suggestedBreak(d);
            return <div key={i+":"+(i>0&&i<5?copyRevision:0)} className={"ws-day"+(!d?" ws-day-off":"")+(!row.valid?" ws-day-invalid":"")}>
              <label className="ws-day-label"><input type="checkbox" checked={!!d} disabled={busy} onChange={e=>updateDay(i,e.target.checked?{start:540,end:1080,breaks:[[735,795]]}:null)}/><span>{weekdays[i]}</span></label>
              {d?<>
                <div className="ws-day-times"><span className="ws-mobile-field">Working hours</span><div className="ws-time-pair"><Time label={weekdays[i]+" start"} value={d.start} disabled={busy} onChange={start=>updateDay(i,{...d,start})}/><span className="ws-to">to</span><Time label={weekdays[i]+" end"} value={d.end} disabled={busy} onChange={end=>updateDay(i,{...d,end})}/></div></div>
                <div className="ws-breaks"><span className="ws-mobile-field">Breaks</span><div className="ws-break-items">
                  {d.breaks.map(([a,b],j)=><div key={j} className="ws-break-pair"><Time label={weekdays[i]+" break "+(j+1)+" start"} value={a} disabled={busy} onChange={v=>updateDay(i,editBreak(d,j,[v,b]))}/><span className="ws-to">to</span><Time label={weekdays[i]+" break "+(j+1)+" end"} value={b} disabled={busy} onChange={v=>updateDay(i,editBreak(d,j,[a,v]))}/><select className="cb-input ws-break-type" aria-label={weekdays[i]+" break "+(j+1)+" payment type"} value={breakIsPaid(d,[a,b])?"paid":"unpaid"} disabled={busy} onChange={e=>updateDay(i,editBreak(d,j,[a,b],e.target.value==="paid"))}><option value="unpaid">Unpaid</option><option value="paid">Paid</option></select><button type="button" className="ws-remove-break" aria-label={"Remove "+weekdays[i]+" break "+(j+1)} title="Remove break" disabled={busy} onClick={()=>updateDay(i,editBreak(d,j,null))}><X size={14}/></button></div>)}
                  <button type="button" className="ws-add-break cb-btn cb-btn-sm" onClick={()=>updateDay(i,{...d,breaks:[...d.breaks,nextBreak]})} disabled={busy||!nextBreak}><Plus size={13}/> Break</button>
                </div></div>
                <div className="ws-day-capacity"><span className="ws-mobile-field">Planning hours</span><strong>{row.valid?hours(row.net):"Check times"}</strong>{row.valid&&row.paidBreaks>0&&<small>{hours(row.paid)} paid</small>}{row.valid&&row.paidBreaks===0&&row.breaks>0&&<small>{hours(row.breaks)} break</small>}</div>
              </>:<><span className="ws-off-label">Non-working day</span><span className="ws-off-break">—</span><div className="ws-day-capacity"><strong>0h</strong></div></>}
            </div>;
          })}
        </div>
        {!stats.valid&&<div role="alert" className="cb-error">Check working hours and breaks. Breaks must be within working hours and cannot overlap.</div>}
      </div>
      <WeeklyPreview days={draft.days} stats={stats}/>
    </div>
    <footer className="ws-editor-footer"><div className="ws-inline"><strong>{stats.valid?hours(stats.net):"—"}</strong><span>weekly planning capacity</span></div><div className="ws-inline"><button type="button" className="cb-btn" disabled={busy} onClick={onCancel}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={!editable||!stats.valid}>Save schedule</button></div></footer>
  </form>;
}

function HolidayDate({date,upcoming=false}){
  const value=new Date(date+"T12:00:00Z");
  return <div className="ws-date-cell"><strong>{holidayDateLabel(date)}</strong><small>{value.toLocaleDateString("en-GB",{weekday:"short",timeZone:"UTC"})}{upcoming&&<span className="ws-next-holiday">Next holiday</span>}</small></div>;
}
function CalamariHolidays({data,demoAdmin,onHealth}){
  const [person,setPerson]=useState(""),[year,setYear]=useState(data.today.slice(0,4)),[request,setRequest]=useState(0),[result,setResult]=useState(null),[error,setError]=useState("");
  const member=data.members.find(m=>m.id===person);
  const assignment=active(member?.assignments,member?.today||data.today);
  const revision=active(data.schedules[assignment?.schedule_id]?.revisions,member?.today||data.today);
  const manualName=data.calendars[revision?.calendar_id]?.name;
  const validYear=/^\d{4}$/.test(year)&&Number(year)>=1900&&Number(year)<=2100;
  const key=person+":"+year+":"+request;
  useEffect(()=>{
    if(!member||!validYear||!data.calamari_connected)return;
    let live=true; const token=getToken();
    setError("");
    api.getCalamariHolidays(person,year,demoAdmin,request>0).then(v=>{if(live&&token===getToken()){setResult({key,...v});onHealth({status:"ready",name:member.name,at:v.synced_at});}}).catch(e=>{if(live&&token===getToken()){setError(e.message);onHealth({status:"error",name:member.name,at:new Date().toISOString()});}});
    return()=>{live=false;};
  },[key,demoAdmin,data.calamari_connected,!!member,validYear]);
  const loading=!!member&&validYear&&data.calamari_connected&&result?.key!==key&&!error;
  const entries=result?.key===key?result.entries:[];
  const nextDate=nextHolidayDate(entries.map(h=>h.date),member?.today||data.today);
  return <div className="ws-source-panel">
    <div className="ws-source-header"><div className="ws-source-icon"><CalendarDays size={22}/></div><div><h3>Calamari holidays</h3><p>Read-only calendar for each employee. The Planner already uses this source unless a manual calendar is assigned.</p></div><span className={"ws-status "+(error?"is-error":data.calamari_connected&&result?.key===key&&!loading?"is-ready":"")}>{!data.calamari_connected?"Not connected":loading?"Checking…":error?"Needs attention":result?.key===key?"Retrieved":"Configured"}</span></div>
    {data.calamari_connected?<><div className="ws-source-controls"><label>Employee<select className="cb-input" value={person} onChange={e=>{setPerson(e.target.value);setResult(null);setError("");setRequest(0);}}><option value="">Select employee</option>{data.members.map(m=><option key={m.id} value={m.id}>{m.name} · {m.timezone}</option>)}</select></label><label>Year<input className="cb-input ws-year" type="number" min="1900" max="2100" value={year} onChange={e=>{setYear(e.target.value);setResult(null);setError("");setRequest(0);}}/></label><button className="cb-btn" disabled={!person||!validYear||loading} onClick={()=>{setError("");setRequest(r=>r+1);}}><RefreshCw size={14}/> Refresh</button></div>
    {manualName&&<div className="ws-manual-note">Current ClockBook schedule uses the manual calendar <strong>{manualName}</strong> instead of Calamari holidays.</div>}
    {!member?<div className="ws-schedule-empty"><CalendarDays size={24}/><strong>Select an employee</strong><span className="cb-hint">See the holidays assigned to them in Calamari.</span></div>:!validYear?<div className="cb-hint">Choose a year between 1900 and 2100.</div>:loading?<div className="ws-skeleton" aria-busy="true" aria-label="Loading Calamari holidays">{[0,1,2,3].map(i=><span className="cb-skeleton-bar" key={i}/>)}</div>:error?<div className="cb-error" role="alert">{error}</div>:result?.key===key&&<><div className="ws-toolbar"><strong>{entries.length} holiday {entries.length===1?"entry":"entries"}</strong><span className="cb-hint" role="status">Last retrieved {new Date(result.synced_at).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}</span></div>{entries.length?<div className="ws-table-wrap"><table className="ws-data-table"><thead><tr><th>Date</th><th>Holiday</th><th>Duration</th></tr></thead><tbody>{entries.map((h,i)=><tr key={i} className={h.date===nextDate?"ws-upcoming-row":""}><td><HolidayDate date={h.date} upcoming={h.date===nextDate}/></td><td><strong>{h.name}</strong></td><td><span className="ws-status">{durationLabel[h.duration]}</span></td></tr>)}</tbody></table></div>:<div className="ws-schedule-empty"><CalendarDays size={24}/><strong>No holidays returned for {year}</strong><span className="cb-hint">Check the employee's holiday calendar in Calamari.</span></div>}</>}
    </>:<div className="ws-schedule-empty"><CalendarDays size={24}/><strong>Calamari is not connected</strong><span className="cb-hint">Ask a workspace administrator to configure the integration, or use a manual calendar.</span></div>}
  </div>;
}

function HolidayReminderSettings({policy,editable,busy,onSave}){
  const [enabled,setEnabled]=useState(policy.enabled),[days,setDays]=useState(policy.working_days);
  useEffect(()=>{setEnabled(policy.enabled);setDays(policy.working_days);},[policy.enabled,policy.working_days]);
  const dirty=enabled!==policy.enabled||days!==policy.working_days;
  return <form className="ws-reminder-settings" onSubmit={e=>{e.preventDefault();if(editable&&dirty)onSave({enabled,working_days:days});}}>
    <div className="ws-reminder-desc"><strong>Dashboard holiday announcements</strong><small>Based on each employee's scheduled working days and holiday calendar.</small></div>
    <div className="ws-reminder-controls">
      <label className="ws-reminder-toggle"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)} disabled={!editable||busy}/> Enabled</label>
      <label className="ws-reminder-days"><span>Remind before</span><select className="cb-input" value={days} disabled={!editable||busy||!enabled} onChange={e=>setDays(Number(e.target.value))}>{[1,3,7].map(n=><option key={n} value={n}>{n} working {n===1?"day":"days"}</option>)}</select></label>
      {editable&&<button className="cb-btn cb-btn-primary" disabled={busy||!dirty}>Save reminder</button>}
    </div>
  </form>;
}

export default function WorkScheduleSettings({demoAdmin=false,timezone}){
  const [data,setData]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[tab,setTab]=useState("schedules"),[draft,setDraft]=useState(null),[calendar,setCalendar]=useState(""),[calendarName,setCalendarName]=useState(""),[holiday,setHoliday]=useState(null),[year,setYear]=useState(""),[importRows,setImportRows]=useState(null),[person,setPerson]=useState(""),[assigned,setAssigned]=useState(""),[from,setFrom]=useState("");
  const [holidaySource,setHolidaySource]=useState("calamari"),[assignmentSearch,setAssignmentSearch]=useState(""),[assignmentFilter,setAssignmentFilter]=useState("all");
  const [selectedIds,setSelectedIds]=useState([]),[bulkSchedule,setBulkSchedule]=useState(""),[bulkFrom,setBulkFrom]=useState(""),[history,setHistory]=useState(null),[holidayHealth,setHolidayHealth]=useState(null);
  const [reload,setReload]=useState(0),[showArchived,setShowArchived]=useState(false);
  useEffect(()=>{let live=true;const token=getToken();api.getWorkSchedules(demoAdmin).then(v=>{if(live&&token===getToken()){setData(v);setYear(y=>y||v.today.slice(0,4));setFrom(f=>f||v.today);setBulkFrom(f=>f||v.today);}}).catch(e=>{if(live&&token===getToken())setError(e.message);});return()=>{live=false;};},[demoAdmin,reload]);
  useEffect(()=>{if(draft&&tab==="schedules")document.querySelector(".ws-schedule-editor")?.scrollIntoView({block:"nearest"});},[!!draft,tab]);
  const savedCalendarName=data?.calendars?.[calendar]?.name;
  useEffect(()=>{setCalendarName(savedCalendarName||"");},[calendar,savedCalendarName]);
  async function save(payload,onDone=()=>{}){if(busy||!data)return;const token=getToken();setBusy(true);setError("");setNotice("");try{const v=await api.saveWorkSchedules({version:data.version,...payload},demoAdmin);if(token===getToken()){setData(v);onDone(v);setNotice("Changes saved.");}}catch(e){if(token===getToken())setError(e.message);}finally{setBusy(false);}}
  if(!data)return error?<div className="cb-error" role="alert">{error} <button className="cb-btn" onClick={()=>{setError("");setReload(r=>r+1);}}>Retry</button></div>:<div className="ws-skeleton" aria-label="Loading work schedules" aria-busy="true">{[0,1,2].map(i=><span key={i} className="cb-skeleton-bar"/>)}</div>;
  const editable=data.can_edit_catalogue&&!busy, calendars=Object.entries(data.calendars),schedules=Object.entries(data.schedules);
  const visibleSchedules=schedules.filter(([,s])=>showArchived||!s.archived);
  const selectedCalendar=data.calendars[calendar], calendarReferenced=data.calendar_usage?.[calendar], entries=Object.entries(selectedCalendar?.entries||{}).filter(([d])=>d.startsWith(year+"-")).sort();
  const nextManualDate=nextHolidayDate(entries.map(([date])=>date),data.today);
  const member=data.members.find(m=>m.id===person);
  const current=active(member?.assignments,member?.today||data.today);
  const assignmentRows=data.members.map(m=>({m,a:active(m.assignments,m.today||data.today)}));
  const assignedCount=assignmentRows.filter(({a})=>a?.schedule_id).length;
  const filteredAssignments=assignmentRows.filter(({m,a})=>(assignmentFilter==="all"||(assignmentFilter==="assigned"?!!a?.schedule_id:!a?.schedule_id))&&[m.name,m.timezone,data.schedules[a?.schedule_id]?.name||"Unassigned"].some(v=>v.toLowerCase().includes(assignmentSearch.trim().toLowerCase())));
  const selectPerson=id=>{const selected=data.members.find(m=>m.id===id);setPerson(id);setAssigned(active(selected?.assignments,selected?.today||data.today)?.schedule_id||"");setFrom(selected?.today||data.today);};
  const scheduleToday=id=>data.schedule_today?.[id]||data.today;
  const activeSchedules=schedules.filter(([id,s])=>!s.archived&&active(s.revisions,scheduleToday(id)));
  const pendingSchedules=schedules.filter(([id,s])=>!s.archived&&!active(s.revisions,scheduleToday(id))).length;
  const selectedMembers=data.members.filter(m=>selectedIds.includes(m.id));
  const bulkOptions=schedules.filter(([,s])=>!s.archived&&active(s.revisions,bulkFrom)&&selectedMembers.every(m=>active(s.revisions,bulkFrom).timezone===m.timezone));
  const maxSelectedToday=selectedMembers.reduce((v,m)=>(m.today||data.today)>v?(m.today||data.today):v,"");
  const bulkValid=selectedMembers.length>0&&selectedMembers.length===selectedIds.length&&selectedIds.length<=200&&bulkFrom>=maxSelectedToday&&(bulkSchedule==="unassign"||bulkOptions.some(([id])=>id===bulkSchedule));
  const toggleMember=id=>{setBulkSchedule("");setSelectedIds(ids=>ids.includes(id)?ids.filter(i=>i!==id):ids.length<200?[...ids,id]:ids);};
  const shownIds=filteredAssignments.map(({m})=>m.id);
  const allShown=shownIds.length>0&&shownIds.every(id=>selectedIds.includes(id));
  const anyShown=shownIds.some(id=>selectedIds.includes(id));
  const toggleVisible=()=>{setBulkSchedule("");setSelectedIds(ids=>allShown||(ids.length===200&&anyShown)?ids.filter(id=>!shownIds.includes(id)):[...new Set([...ids,...shownIds])].slice(0,200));};


  const selectCalendar=id=>{setCalendar(id);setCalendarName(data.calendars[id]?.name||"");setHoliday(null);setImportRows(null);};
  const editSchedule=(id,s)=>{const rev=s.revisions.at(-1),today=scheduleToday(id);setDraft({id,name:s.name,...structuredClone(rev),from:rev.from>today?rev.from:today,calendar_id:rev.calendar_id||""});};
  const duplicateSchedule=(s,rev,today)=>{const base=s.name.slice(0,105)+" (copy)";let name=base,n=2;while(schedules.some(([,item])=>item.name.toLowerCase()===name.toLowerCase()))name=base+" "+n++;setDraft({name,...structuredClone(rev),from:today,calendar_id:rev.calendar_id||""});};
  function download(){const blob=new Blob([holidayCSV(entries.map(([date,h])=>({date,...h})))],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="clockbook-holidays-"+year+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function readFile(e){const file=e.target.files?.[0];e.target.value="";if(!file)return;try{if(file.size>250000)throw Error("CSV is too large");setImportRows(parseHolidayCSV(await file.text()));setError("");}catch(err){setImportRows(null);setError(err.message);}}
  function copyYear(){const source=String(Number(year)-1);const rows=Object.entries(selectedCalendar.entries).filter(([d])=>d.startsWith(source+"-")).map(([date,h])=>({date:year+date.slice(4),...h}));setImportRows(rows);setError("");}
  return <section className="ws-settings" aria-busy={busy}>
    <div className="ws-tabs" role="group" aria-label="Work schedule sections">{[["schedules","Work schedules"],["holidays","Public holidays"],["assignments","Employee assignments"]].map(([id,label])=><button type="button" key={id} className={"cb-btn cb-btn-sm"+(tab===id?" cb-btn-primary":"")} aria-pressed={tab===id} onClick={()=>{setTab(id);setError("");}}>{label}</button>)}</div>
    {!data.can_edit_catalogue&&<p className="cb-hint">Shared schedules and calendars are read-only for pod-scoped administrators. You can assign schedules within your pod.</p>}
    {notice&&<div role="status" className="cb-hint">{notice}</div>}
    {error&&<div role="alert" className="cb-error">{error} <button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>{setError("");setReload(r=>r+1);}}>Reload</button></div>}
    {tab==="schedules"&&<>
      <div className="ws-overview">
        <div className="ws-overview-item"><span><Clock3 size={16}/> Active schedules</span><strong>{activeSchedules.length}</strong><small>{pendingSchedules?pendingSchedules+" upcoming":"Currently effective"}</small></div>
        <div className="ws-overview-item"><span><Users size={16}/> Assigned employees</span><strong>{assignedCount}<small> / {data.members.length}</small></strong><button className="ws-link" onClick={()=>{setAssignmentFilter("unassigned");setTab("assignments");}}>{data.members.length-assignedCount} unassigned · Manage</button></div>
        <div className="ws-overview-item"><span><CalendarDays size={16}/> Holiday sources</span><strong className="ws-overview-source">{data.calamari_connected?"Calamari":"Manual calendars"}</strong><small>{data.calamari_connected?(holidayHealth?holidayHealth.status==="ready"?"Last employee lookup succeeded":"Last employee lookup failed":"Configured · not verified"):"No integration required"} · {calendars.length} manual</small>{data.calamari_connected&&holidayHealth&&<small>{holidayHealth.name} · {new Date(holidayHealth.at).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}</small>}<button className="ws-link" onClick={()=>{setHolidaySource(data.calamari_connected?"calamari":"manual");setTab("holidays");}}>View holidays</button></div>
      </div>
      <div className="ws-toolbar"><span className="ws-section-label">Schedules <small>{visibleSchedules.length}</small></span><div className="ws-inline">{schedules.some(([,s])=>s.archived)&&<label className="ws-archive-toggle"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived</label>}{data.can_edit_catalogue&&!draft&&<button type="button" className="cb-btn cb-btn-primary" disabled={busy} onClick={()=>setDraft(blankSchedule(data.today,timezone))}><Plus size={16}/> New schedule</button>}</div></div>
      {!visibleSchedules.length&&!draft&&<div className="ws-schedule-empty"><CalendarDays size={26}/><strong>No work schedules yet</strong><span className="cb-hint">Create a schedule to define weekly working hours.</span></div>}
      {visibleSchedules.length>0&&<div className="ws-schedule-cards">{visibleSchedules.map(([id,s])=>{
        const today=scheduleToday(id),rev=active(s.revisions,today)||s.revisions[0],stats=weekStats(rev.days),usage=data.schedule_usage?.[id];
        return <article key={id} className={"ws-schedule-card"+(draft?.id===id?" is-editing":"")+(s.archived?" is-archived":"")}>
          <div className="ws-card-head"><div><strong>{s.name}</strong><div className="cb-hint">{rev.timezone}</div></div><span className={"ws-status "+(!s.archived&&rev.from<=today?"is-ready":"")}>{s.archived?"Archived":rev.from>today?"Upcoming":"Active"}</span></div>
          <div className="ws-card-metrics"><div><strong>{hours(stats.net)}</strong><small>Planning / week</small></div><div><strong>{hours(stats.paid)}</strong><small>Paid hours / week</small></div></div>
          <div className="ws-card-days">{rev.days.map((day,i)=><span key={i} className={day?"is-working":""} title={weekdays[i]+": "+(day?clock(day.start)+"–"+clock(day.end)+" · "+hours(dayStats(day).net):"Non-working")}>{weekdays[i].slice(0,3)}</span>)}</div>
          <div className="ws-card-detail"><Clock3 size={14}/><span>{new Set(rev.days.filter(Boolean).map(d=>clock(d.start)+"–"+clock(d.end))).size===1?rev.days.filter(Boolean).map(d=>clock(d.start)+"–"+clock(d.end))[0]:stats.workingDays? "Varies by day":"No working days"}</span></div>
          <div className="ws-card-detail"><Coffee size={14}/><span>{hours(stats.unpaidBreaks)} unpaid · {hours(stats.paidBreaks)} paid breaks / week</span></div>
          <div className="ws-card-detail"><CalendarDays size={14}/><span>{data.calendars[rev.calendar_id]?.name||(data.calamari_connected?"Calamari holidays":"Calamari · not connected")}</span></div>
          <div className="ws-card-detail"><Users size={14}/><span>{assignmentRows.filter(({a})=>a?.schedule_id===id).length} employees assigned in view</span></div>
          <button className="ws-link ws-history-link" aria-expanded={history===id} onClick={()=>setHistory(h=>h===id?null:id)}><History size={14}/> Revision history ({s.revisions.length}) <ChevronDown size={13}/></button>
          {history===id&&<div className="ws-revisions">{[...s.revisions].reverse().map(r=>{const w=weekStats(r.days);return <details key={r.from}><summary><strong>{holidayDateLabel(r.from)}</strong><span>{hours(w.net)} planning · {hours(w.paid)} paid</span><small>{r.from===rev.from?(r.from>today?"Upcoming":"Current"):r.from>today?"Upcoming":"Historical"}</small></summary><div className="ws-revision-detail"><div>{data.calendars[r.calendar_id]?.name||"Calamari holidays"}</div>{r.days.map((d,i)=><div key={i}><span>{weekdays[i]}</span><span>{d?clock(d.start)+"–"+clock(d.end)+" · "+hours(dayStats(d).net)+" planning · "+hours(dayStats(d).paid)+" paid":"Off"}{d?.breaks.map(([a,b],j)=><small key={j}>{clock(a)}–{clock(b)} {breakIsPaid(d,[a,b])?"paid":"unpaid"}</small>)}</span></div>)}</div></details>;})}</div>}
          <div className="ws-card-footer"><small>Effective {holidayDateLabel(rev.from)}{s.revisions.at(-1).from>today?" · Future revision "+holidayDateLabel(s.revisions.at(-1).from):""}</small>{data.can_edit_catalogue&&!s.archived&&<div className="ws-inline"><button type="button" className="cb-btn cb-btn-sm" disabled={busy||!!draft} onClick={()=>duplicateSchedule(s,rev,today)}><Copy size={13}/> Duplicate</button><button type="button" className="cb-btn cb-btn-sm" disabled={busy||!!draft} onClick={()=>editSchedule(id,s)}><Pencil size={13}/> Edit</button><button type="button" className="cb-btn cb-btn-sm cb-btn-danger" disabled={busy||!!draft||usage==="in_use"||!usage} title={usage==="in_use"?"Reassign employees and remove future assignments first":usage==="historical"?"Archive schedule and retain historical assignments":"Delete unused schedule"} onClick={()=>{const archive=usage==="historical";if(window.confirm(archive?'Archive "'+s.name+'"? Historical assignments will be retained.':'Delete "'+s.name+'"? This cannot be undone.'))save({action:"delete_schedule",id});}}>{usage==="historical"?<Archive size={13}/>:<Trash2 size={13}/>} {usage==="historical"?"Archive":"Delete"}</button></div>}</div>
          {data.can_edit_catalogue&&usage==="in_use"&&<div className="ws-usage-hint">Assigned now or in the future. Reassign employees before deleting.</div>}
        </article>;
      })}</div>}
      {draft&&<ScheduleEditor draft={draft} setDraft={setDraft} calendars={calendars} today={draft.id?scheduleToday(draft.id):data.today} editable={editable} busy={busy} onSave={()=>save({action:"schedule",...draft},()=>setDraft(null))} onCancel={()=>setDraft(null)}/>}

    </>}
    {tab==="holidays"&&<>
      <HolidayReminderSettings policy={data.holiday_reminder||{enabled:true,working_days:1}} editable={data.can_edit_catalogue} busy={busy} onSave={policy=>save({action:"holiday_reminder",...policy})}/>
      <div className="ws-toolbar"><div className="ws-source-switch" role="group" aria-label="Holiday source"><button className={holidaySource==="calamari"?"selected":""} aria-pressed={holidaySource==="calamari"} onClick={()=>setHolidaySource("calamari")}>Calamari</button><button className={holidaySource==="manual"?"selected":""} aria-pressed={holidaySource==="manual"} onClick={()=>setHolidaySource("manual")}>Manual calendars</button></div></div>
      {holidaySource==="calamari"?<CalamariHolidays data={data} demoAdmin={demoAdmin} onHealth={setHolidayHealth}/>:<>
      <div className="ws-calendar-controls"><label>Holiday calendar<select className="cb-input" value={calendar} disabled={busy} onChange={e=>selectCalendar(e.target.value)}><option value="">Select / create calendar</option>{calendars.map(([id,c])=><option key={id} value={id}>{c.name}</option>)}</select></label>{data.can_edit_catalogue&&<form className="ws-calendar-form" onSubmit={e=>{e.preventDefault();save({action:"calendar",id:calendar||undefined,name:calendarName},v=>{const id=Object.keys(v.calendars).find(id=>v.calendars[id].name===calendarName.trim());setCalendar(id||"");setCalendarName(v.calendars[id]?.name||"");});}}><label>{calendar?"Calendar name":"New calendar name"}<input className="cb-input" required maxLength={120} value={calendarName} disabled={busy} onChange={e=>setCalendarName(e.target.value)}/></label><button className="cb-btn cb-btn-primary" disabled={!editable||!calendarName.trim()||(!!selectedCalendar&&calendarName.trim()===selectedCalendar.name)}>{calendar?"Rename":"Create calendar"}</button>{selectedCalendar&&<button type="button" className="cb-btn cb-btn-danger" disabled={!editable||calendarReferenced!==false} title={calendarReferenced?"Referenced by a current, future or historical work schedule":"Delete this manual calendar and all its holidays"} onClick={()=>{if(window.confirm('Delete "'+selectedCalendar.name+'"? All '+Object.keys(selectedCalendar.entries||{}).length+' holiday entries across every year will be permanently removed.'))save({action:"delete_calendar",id:calendar},()=>{setCalendar("");setCalendarName("");setHoliday(null);setImportRows(null);});}}><Trash2 size={14}/> Delete calendar</button>}</form>}</div>
      {selectedCalendar&&data.can_edit_catalogue&&calendarReferenced===true&&<div className="ws-manual-note">This calendar is protected because a current, future or historical work schedule references it. Historical calendars must be retained to preserve planning records.</div>}
      {selectedCalendar&&<><div className="ws-toolbar"><label className="ws-inline">Year <input className="cb-input ws-year" type="number" min="1900" max="2100" value={year} onChange={e=>{setYear(e.target.value);setHoliday(null);setImportRows(null);}}/></label><div className="ws-inline">{data.can_edit_catalogue&&<><button type="button" className="cb-btn" disabled={busy} onClick={()=>setHoliday({date:year===data.today.slice(0,4)?data.today:year+"-01-01",name:"",duration:"full"})}>+ Add holiday</button><label className="cb-btn ws-upload">Import CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={readFile}/></label><button type="button" className="cb-btn" disabled={busy} onClick={copyYear}>Copy previous year</button></>}<button type="button" className="cb-btn" onClick={download}>Export CSV</button></div></div>
      <div className="cb-hint">CSV columns: date (YYYY-MM-DD), name, duration (full/am/pm). Review copied dates before saving. Past dates are locked.</div>
      {entries.length===0&&<div className="ws-schedule-empty"><CalendarDays size={24}/><strong>No holidays for {year}</strong><span className="cb-hint">Add holidays individually or import a CSV.</span></div>}
      {!!entries.length&&<div className="ws-table-wrap"><table className="ws-data-table"><thead><tr><th>Date</th><th>Holiday</th><th>Duration</th><th>Actions</th></tr></thead><tbody>{entries.map(([date,h])=><tr key={date} className={date===nextManualDate?"ws-upcoming-row":""}><td><HolidayDate date={date} upcoming={date===nextManualDate}/></td><td><strong>{h.name}</strong></td><td><span className="ws-status">{durationLabel[h.duration]}</span></td><td>{editable&&date>=data.today?<div className="ws-inline"><button type="button" className="cb-btn cb-btn-sm" onClick={()=>setHoliday({date,...h,existing:true})}>Edit</button><button type="button" className="cb-btn cb-btn-sm" onClick={()=>{if(window.confirm("Remove "+h.name+"?"))save({action:"holidays",id:calendar,entries:[{date,delete:true}]});}}>Remove</button></div>:<span className="cb-hint">Read-only</span>}</td></tr>)}</tbody></table></div>}

      {holiday&&<form className="ws-edit" onSubmit={e=>{e.preventDefault();save({action:"holidays",id:calendar,entries:[holiday],import:!holiday.existing},()=>setHoliday(null));}}><div className="ws-fields"><label>Date<input type="date" required className="cb-input" min={data.today} disabled={!!holiday.existing} value={holiday.date} onChange={e=>setHoliday(h=>({...h,date:e.target.value}))}/></label><label>Holiday name<input className="cb-input" required maxLength={120} value={holiday.name} onChange={e=>setHoliday(h=>({...h,name:e.target.value}))}/></label><label>Duration<select className="cb-input" value={holiday.duration} onChange={e=>setHoliday(h=>({...h,duration:e.target.value}))}>{Object.entries(durationLabel).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div><div className="ws-inline"><button type="button" className="cb-btn" onClick={()=>setHoliday(null)}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={!editable}>Save holiday</button></div></form>}
      {importRows&&<form className="ws-edit" onSubmit={e=>{e.preventDefault();save({action:"holidays",id:calendar,entries:importRows,import:true},()=>setImportRows(null));}}><strong>Review {importRows.length} holidays</strong>{importRows.map((h,i)=><div key={i} className="ws-inline"><input type="date" className="cb-input" required min={data.today} value={h.date} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,date:e.target.value}:r))}/><input className="cb-input" aria-label="Holiday name" required value={h.name} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,name:e.target.value}:r))}/><select className="cb-input" aria-label="Duration" value={h.duration} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,duration:e.target.value}:r))}>{Object.entries(durationLabel).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><button type="button" className="cb-btn cb-btn-sm" onClick={()=>setImportRows(rows=>rows.filter((_,j)=>j!==i))}>Remove</button></div>)}<div className="ws-inline"><button type="button" className="cb-btn" onClick={()=>setImportRows(null)}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={!editable||!importRows.length}>Import reviewed holidays</button></div></form>}
      </>}
      </>}
    </>}
    {tab==="assignments"&&<><p className="cb-hint">Assignments apply from the selected date. Employees without a schedule retain their existing capacity settings. The staff and schedule time zones must match. Select employee checkboxes to assign a schedule in bulk.</p><form id="ws-assignment-form" className="ws-edit ws-assignment-form" onSubmit={e=>{e.preventDefault();save({action:"assign",member_id:person,schedule_id:assigned||null,from});}}>
      <div className="ws-fields"><label>Employee<select className="cb-input" required value={person} onChange={e=>selectPerson(e.target.value)}><option value="">Select employee</option>{data.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Schedule<select className="cb-input" value={assigned} onChange={e=>setAssigned(e.target.value)}><option value="">Existing staff capacity (unassigned)</option>{schedules.filter(([,s])=>!s.archived&&active(s.revisions,from)&&(!member||active(s.revisions,from).timezone===member.timezone)).map(([id,s])=><option key={id} value={id}>{s.name}</option>)}</select></label><label>Effective from<input className="cb-input" type="date" required min={member?.today||data.today} value={from} onChange={e=>setFrom(e.target.value)}/></label></div>
      {member&&<div className="cb-hint">Current: {data.schedules[current?.schedule_id]?.name||"Existing staff capacity"} · {member.timezone}</div>}<div><button className="cb-btn cb-btn-primary" disabled={busy||!person||(!!assigned&&!schedules.some(([id,s])=>id===assigned&&!s.archived&&active(s.revisions,from)?.timezone===member?.timezone))}>Save assignment</button></div></form>
      <div className="ws-assignment-overview"><div><Users size={18}/><span><strong>{data.members.length}</strong> employees</span></div><div><CheckCircle2 size={18}/><span><strong>{assignedCount}</strong> assigned</span></div><div><Clock3 size={18}/><span><strong>{data.members.length-assignedCount}</strong> unassigned</span></div></div>
      <div className="ws-toolbar"><label className="ws-search"><Search size={15}/><input className="cb-input" aria-label="Search employees" placeholder="Search employee, time zone or schedule" value={assignmentSearch} onChange={e=>setAssignmentSearch(e.target.value)}/></label><select className="cb-input ws-filter" aria-label="Filter assignments" value={assignmentFilter} onChange={e=>setAssignmentFilter(e.target.value)}><option value="all">All employees</option><option value="assigned">Assigned</option><option value="unassigned">Unassigned</option></select></div>
      {selectedIds.length>0&&<form className="ws-bulk-panel" onSubmit={e=>{e.preventDefault();if(!bulkValid||busy)return;if(window.confirm("Apply this assignment to "+selectedIds.length+" selected employees? Any existing assignment on this date will be replaced. Later assignments remain unchanged."))save({action:"assign_many",member_ids:selectedIds,schedule_id:bulkSchedule==="unassign"?null:bulkSchedule,from:bulkFrom},()=>{setSelectedIds([]);setBulkSchedule("");});}}>
        <div className="ws-toolbar"><strong>{selectedIds.length} selected{selectedIds.some(id=>!shownIds.includes(id))?" (including filtered employees)":""}</strong><button type="button" className="ws-link" onClick={()=>{setSelectedIds([]);setBulkSchedule("");}}>Clear selection</button></div>
        <div className="ws-bulk-fields"><label>Schedule<select className="cb-input" required value={bulkSchedule} onChange={e=>setBulkSchedule(e.target.value)}><option value="">Choose schedule</option><option value="unassign">Unassign (existing staff capacity)</option>{bulkOptions.map(([id,s])=><option key={id} value={id}>{s.name}</option>)}</select></label><label>Effective from<input type="date" className="cb-input" required min={maxSelectedToday} value={bulkFrom} onChange={e=>{setBulkFrom(e.target.value);setBulkSchedule("");}}/></label><button className="cb-btn cb-btn-primary" disabled={!bulkValid||busy}>Apply to {selectedIds.length} employees</button></div>
        <small className="cb-hint">{bulkOptions.length?"Only schedules effective on this date and matching every employee’s time zone are shown.":"No matching schedule for all selected employees on this date. Select employees in the same time zone."} Later assignments remain in effect on their scheduled dates.</small>
      </form>}
      <div className="ws-table-wrap"><table className="ws-data-table"><thead><tr><th className="ws-check-cell"><input type="checkbox" aria-label="Select visible employees (up to 200)" checked={allShown} ref={el=>{if(el)el.indeterminate=anyShown&&!allShown;}} disabled={busy||!shownIds.length||(!anyShown&&selectedIds.length===200)} onChange={toggleVisible}/></th><th>Employee</th><th>Time zone</th><th>Current schedule</th><th>Effective from</th><th>Action</th></tr></thead><tbody>{filteredAssignments.map(({m,a})=><tr key={m.id}><td className="ws-check-cell"><input type="checkbox" aria-label={"Select "+m.name} disabled={busy||(!selectedIds.includes(m.id)&&selectedIds.length>=200)} checked={selectedIds.includes(m.id)} onChange={()=>toggleMember(m.id)}/></td><td><strong>{m.name}</strong></td><td>{m.timezone}</td><td><span className={"ws-status "+(a?.schedule_id?"is-ready":"")}>{data.schedules[a?.schedule_id]?.name||"Unassigned"}</span>{m.assignments.filter(r=>r.from>(m.today||data.today)).map(r=><div key={r.from} className="cb-hint">From {holidayDateLabel(r.from)}: {data.schedules[r.schedule_id]?.name||"Unassigned"}</div>)}</td><td>{a?.from?holidayDateLabel(a.from):"—"}</td><td><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>{selectPerson(m.id);document.getElementById("ws-assignment-form")?.scrollIntoView({block:"nearest"});}}>{a?.schedule_id?"Change":"Assign"}</button></td></tr>)}</tbody></table>{!filteredAssignments.length&&<div className="ws-schedule-empty"><Search size={24}/><strong>No matching employees</strong></div>}</div>

    </>}
  </section>;
}
