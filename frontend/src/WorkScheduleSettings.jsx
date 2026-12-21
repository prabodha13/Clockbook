import React,{useEffect,useState} from "react";
import {Plus, X, Copy, Clock3, CalendarDays, Coffee, Pencil, Trash2, Archive} from "lucide-react";
import {dayStats,weekStats,suggestedBreak,breakIsPaid,editBreak} from "./workSchedulePreview.js";
import {api,getToken} from "./api";
import "./workScheduleSettings.css";
import {parseHolidayCSV,holidayCSV} from "./workScheduleCsv.js";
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
      <label>Public holiday calendar<select className="cb-input" value={draft.calendar_id} onChange={e=>setDraft(d=>({...d,calendar_id:e.target.value}))}><option value="">Use existing Calamari holidays</option>{calendars.map(([id,c])=><option key={id} value={id}>{c.name}</option>)}</select></label>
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

export default function WorkScheduleSettings({demoAdmin=false,timezone}){
  const [data,setData]=useState(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[tab,setTab]=useState("schedules"),[draft,setDraft]=useState(null),[calendar,setCalendar]=useState(""),[calendarName,setCalendarName]=useState(""),[holiday,setHoliday]=useState(null),[year,setYear]=useState(""),[importRows,setImportRows]=useState(null),[person,setPerson]=useState(""),[assigned,setAssigned]=useState(""),[from,setFrom]=useState("");
  const [reload,setReload]=useState(0),[showArchived,setShowArchived]=useState(false);
  useEffect(()=>{let live=true;const token=getToken();api.getWorkSchedules(demoAdmin).then(v=>{if(live&&token===getToken()){setData(v);setYear(y=>y||v.today.slice(0,4));setFrom(f=>f||v.today);}}).catch(e=>{if(live&&token===getToken())setError(e.message);});return()=>{live=false;};},[demoAdmin,reload]);
  async function save(payload,onDone=()=>{}){if(busy||!data)return;const token=getToken();setBusy(true);setError("");setNotice("");try{const v=await api.saveWorkSchedules({version:data.version,...payload},demoAdmin);if(token===getToken()){setData(v);onDone(v);setNotice("Changes saved.");}}catch(e){if(token===getToken())setError(e.message);}finally{setBusy(false);}}
  if(!data)return error?<div className="cb-error" role="alert">{error} <button className="cb-btn" onClick={()=>{setError("");setReload(r=>r+1);}}>Retry</button></div>:<div className="ws-skeleton" aria-label="Loading work schedules" aria-busy="true">{[0,1,2].map(i=><span key={i} className="cb-skeleton-bar"/>)}</div>;
  const editable=data.can_edit_catalogue&&!busy, calendars=Object.entries(data.calendars),schedules=Object.entries(data.schedules);
  const visibleSchedules=schedules.filter(([,s])=>showArchived||!s.archived);
  const selectedCalendar=data.calendars[calendar], entries=Object.entries(selectedCalendar?.entries||{}).filter(([d])=>d.startsWith(year+"-")).sort();
  const member=data.members.find(m=>m.id===person);
  const current=active(member?.assignments,data.today);
  const selectCalendar=id=>{setCalendar(id);setCalendarName(data.calendars[id]?.name||"");setHoliday(null);setImportRows(null);};
  const editSchedule=(id,s)=>{const rev=s.revisions.at(-1);setDraft({id,name:s.name,...structuredClone(rev),from:rev.from>data.today?rev.from:data.today,calendar_id:rev.calendar_id||""});};
  function download(){const blob=new Blob([holidayCSV(entries.map(([date,h])=>({date,...h})))],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="clockbook-holidays-"+year+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  async function readFile(e){const file=e.target.files?.[0];e.target.value="";if(!file)return;try{if(file.size>250000)throw Error("CSV is too large");setImportRows(parseHolidayCSV(await file.text()));setError("");}catch(err){setImportRows(null);setError(err.message);}}
  function copyYear(){const source=String(Number(year)-1);const rows=Object.entries(selectedCalendar.entries).filter(([d])=>d.startsWith(source+"-")).map(([date,h])=>({date:year+date.slice(4),...h}));setImportRows(rows);setError("");}
  return <section className="ws-settings" aria-busy={busy}>
    <div className="ws-tabs" role="group" aria-label="Work schedule sections">{[["schedules","Work schedules"],["holidays","Public holidays"],["assignments","Employee assignments"]].map(([id,label])=><button type="button" key={id} className={"cb-btn cb-btn-sm"+(tab===id?" cb-btn-primary":"")} aria-pressed={tab===id} onClick={()=>{setTab(id);setError("");}}>{label}</button>)}</div>
    {!data.can_edit_catalogue&&<p className="cb-hint">Shared schedules and calendars are read-only for pod-scoped administrators. You can assign schedules within your pod.</p>}
    {notice&&<div role="status" className="cb-hint">{notice}</div>}
    {error&&<div role="alert" className="cb-error">{error} <button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>{setError("");setReload(r=>r+1);}}>Reload</button></div>}
    {tab==="schedules"&&<>
      <div className="ws-toolbar"><span className="cb-hint">Working days, breaks and holiday calendar determine Planner capacity.</span><div className="ws-inline">{schedules.some(([,s])=>s.archived)&&<label className="ws-archive-toggle"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Show archived</label>}{data.can_edit_catalogue&&!draft&&<button type="button" className="cb-btn cb-btn-primary" disabled={busy} onClick={()=>setDraft(blankSchedule(data.today,timezone))}><Plus size={16}/> New schedule</button>}</div></div>
      {!visibleSchedules.length&&!draft&&<div className="ws-schedule-empty"><CalendarDays size={26}/><strong>No work schedules yet</strong><span className="cb-hint">Create a schedule to define weekly working hours.</span></div>}
      {visibleSchedules.length>0&&<div className="ws-schedule-cards">{visibleSchedules.map(([id,s])=>{
        const rev=active(s.revisions,data.today)||s.revisions[0],stats=weekStats(rev.days),usage=data.schedule_usage?.[id];
        return <article key={id} className={"ws-schedule-card"+(draft?.id===id?" is-editing":"")+(s.archived?" is-archived":"")}>
          <div className="ws-card-head"><div><strong>{s.name}</strong>{s.archived&&<span className="ws-archived-label">Archived</span>}<div className="cb-hint">{rev.timezone}</div></div><div className="ws-card-hours"><strong>{hours(stats.net)}</strong><small>planning / week</small>{stats.paidBreaks>0&&<small>{hours(stats.paid)} paid / week</small>}</div></div>
          <div className="ws-card-days">{rev.days.map((day,i)=><span key={i} className={day?"is-working":""} title={weekdays[i]+": "+(day?hours(dayStats(day).net):"Non-working")}>{weekdays[i].slice(0,3)}</span>)}</div>
          <div className="ws-card-detail"><CalendarDays size={14}/><span>{data.calendars[rev.calendar_id]?.name||"Calamari holidays"}</span></div><div className="ws-card-detail"><Coffee size={14}/><span>{hours(stats.unpaidBreaks)} unpaid · {hours(stats.paidBreaks)} paid breaks / week</span></div>
          <div className="ws-card-footer"><small>Effective {rev.from}{s.revisions.at(-1).from>data.today?" · Future revision "+s.revisions.at(-1).from:""}</small>{data.can_edit_catalogue&&!s.archived&&<div className="ws-inline"><button type="button" className="cb-btn cb-btn-sm" disabled={busy||!!draft} onClick={()=>editSchedule(id,s)}><Pencil size={13}/> Edit</button><button type="button" className="cb-btn cb-btn-sm cb-btn-danger" disabled={busy||!!draft||usage==="in_use"||!usage} title={usage==="in_use"?"Reassign employees and remove future assignments first":usage==="historical"?"Archive schedule and retain historical assignments":"Delete unused schedule"} onClick={()=>{const archive=usage==="historical";if(window.confirm(archive?'Archive "'+s.name+'"? Historical assignments will be retained.':'Delete "'+s.name+'"? This cannot be undone.'))save({action:"delete_schedule",id});}}>{usage==="historical"?<Archive size={13}/>:<Trash2 size={13}/>} {usage==="historical"?"Archive":"Delete"}</button></div>}</div>
          {data.can_edit_catalogue&&usage==="in_use"&&<div className="ws-usage-hint">Assigned now or in the future. Reassign employees before deleting.</div>}
        </article>;
      })}</div>}
      {draft&&<ScheduleEditor draft={draft} setDraft={setDraft} calendars={calendars} today={data.today} editable={editable} busy={busy} onSave={()=>save({action:"schedule",...draft},()=>setDraft(null))} onCancel={()=>setDraft(null)}/>}

    </>}
    {tab==="holidays"&&<>
      <div className="ws-calendar-controls"><label>Holiday calendar<select className="cb-input" value={calendar} onChange={e=>selectCalendar(e.target.value)}><option value="">Select / create calendar</option>{calendars.map(([id,c])=><option key={id} value={id}>{c.name}</option>)}</select></label>{data.can_edit_catalogue&&<form className="ws-calendar-form" onSubmit={e=>{e.preventDefault();save({action:"calendar",id:calendar||undefined,name:calendarName},v=>{const id=Object.keys(v.calendars).find(id=>v.calendars[id].name===calendarName.trim());setCalendar(id||"");});}}><label>{calendar?"Calendar name":"New calendar name"}<input className="cb-input" required maxLength={120} value={calendarName} onChange={e=>setCalendarName(e.target.value)}/></label><button className="cb-btn cb-btn-primary" disabled={!editable}>{calendar?"Rename":"Create calendar"}</button></form>}</div>
      {selectedCalendar&&<><div className="ws-toolbar"><label className="ws-inline">Year <input className="cb-input ws-year" type="number" min="1900" max="2100" value={year} onChange={e=>{setYear(e.target.value);setHoliday(null);setImportRows(null);}}/></label><div className="ws-inline">{data.can_edit_catalogue&&<><button type="button" className="cb-btn" disabled={busy} onClick={()=>setHoliday({date:year===data.today.slice(0,4)?data.today:year+"-01-01",name:"",duration:"full"})}>+ Add holiday</button><label className="cb-btn ws-upload">Import CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={readFile}/></label><button type="button" className="cb-btn" disabled={busy} onClick={copyYear}>Copy previous year</button></>}<button type="button" className="cb-btn" onClick={download}>Export CSV</button></div></div>
      <div className="cb-hint">CSV columns: date (YYYY-MM-DD), name, duration (full/am/pm). Review copied dates before saving. Past dates are locked.</div>
      {entries.length===0&&<p className="cb-hint">No holidays for {year}.</p>}
      {entries.map(([date,h])=><div className="ws-list-row" key={date}><div><strong>{h.name}</strong><div className="cb-hint">{date} · {durationLabel[h.duration]}</div></div>{editable&&date>=data.today&&<div className="ws-inline"><button type="button" className="cb-btn cb-btn-sm" onClick={()=>setHoliday({date,...h,existing:true})}>Edit</button><button type="button" className="cb-btn cb-btn-sm" onClick={()=>{if(window.confirm("Remove "+h.name+"?"))save({action:"holidays",id:calendar,entries:[{date,delete:true}]});}}>Remove</button></div>}</div>)}
      {holiday&&<form className="ws-edit" onSubmit={e=>{e.preventDefault();save({action:"holidays",id:calendar,entries:[holiday],import:!holiday.existing},()=>setHoliday(null));}}><div className="ws-fields"><label>Date<input type="date" required className="cb-input" min={data.today} disabled={!!holiday.existing} value={holiday.date} onChange={e=>setHoliday(h=>({...h,date:e.target.value}))}/></label><label>Holiday name<input className="cb-input" required maxLength={120} value={holiday.name} onChange={e=>setHoliday(h=>({...h,name:e.target.value}))}/></label><label>Duration<select className="cb-input" value={holiday.duration} onChange={e=>setHoliday(h=>({...h,duration:e.target.value}))}>{Object.entries(durationLabel).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div><div className="ws-inline"><button type="button" className="cb-btn" onClick={()=>setHoliday(null)}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={!editable}>Save holiday</button></div></form>}
      {importRows&&<form className="ws-edit" onSubmit={e=>{e.preventDefault();save({action:"holidays",id:calendar,entries:importRows,import:true},()=>setImportRows(null));}}><strong>Review {importRows.length} holidays</strong>{importRows.map((h,i)=><div key={i} className="ws-inline"><input type="date" className="cb-input" required min={data.today} value={h.date} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,date:e.target.value}:r))}/><input className="cb-input" aria-label="Holiday name" required value={h.name} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,name:e.target.value}:r))}/><select className="cb-input" aria-label="Duration" value={h.duration} onChange={e=>setImportRows(rows=>rows.map((r,j)=>j===i?{...r,duration:e.target.value}:r))}>{Object.entries(durationLabel).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><button type="button" className="cb-btn cb-btn-sm" onClick={()=>setImportRows(rows=>rows.filter((_,j)=>j!==i))}>Remove</button></div>)}<div className="ws-inline"><button type="button" className="cb-btn" onClick={()=>setImportRows(null)}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={!editable||!importRows.length}>Import reviewed holidays</button></div></form>}
      </>}
    </>}
    {tab==="assignments"&&<><p className="cb-hint">Assignments apply from the selected date. Employees without a schedule retain their existing capacity settings. The staff and schedule time zones must match.</p><form className="ws-edit" onSubmit={e=>{e.preventDefault();save({action:"assign",member_id:person,schedule_id:assigned||null,from});}}>
      <div className="ws-fields"><label>Employee<select className="cb-input" required value={person} onChange={e=>{const id=e.target.value;setPerson(id);setAssigned(active(data.members.find(m=>m.id===id)?.assignments,data.today)?.schedule_id||"");}}><option value="">Select employee</option>{data.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label>Schedule<select className="cb-input" value={assigned} onChange={e=>setAssigned(e.target.value)}><option value="">Existing staff capacity (unassigned)</option>{schedules.filter(([,s])=>!s.archived&&(!member||s.revisions.at(-1).timezone===member.timezone)).map(([id,s])=><option key={id} value={id}>{s.name}</option>)}</select></label><label>Effective from<input className="cb-input" type="date" required min={data.today} value={from} onChange={e=>setFrom(e.target.value)}/></label></div>
      {member&&<div className="cb-hint">Current: {data.schedules[current?.schedule_id]?.name||"Existing staff capacity"} · {member.timezone}</div>}<div><button className="cb-btn cb-btn-primary" disabled={busy||!person}>Save assignment</button></div></form>
      {data.members.map(m=>{const a=active(m.assignments,data.today);return <div className="ws-list-row" key={m.id}><div><strong>{m.name}</strong><div className="cb-hint">{data.schedules[a?.schedule_id]?.name||"Unassigned"} · {m.timezone}{a?" · From "+a.from:""}</div>{m.assignments.filter(r=>r.from>data.today).map(r=><div key={r.from} className="cb-hint">From {r.from}: {data.schedules[r.schedule_id]?.name||"Unassigned"}</div>)}</div></div>;})}
    </>}
  </section>;
}
