import {useEffect,useState,useRef} from "react";
import {api,getToken} from "./api.js";
import {RECOVERY_REPEAT_OPTIONS,validRecoveryRepeat} from "./recoveryNotifications.js";

export default function RecoveryNotificationSettings({readOnly=false}) {
  const [saved,setSaved]=useState(null),[repeat,setRepeat]=useState(1);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const alive=useRef(false),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;}},[]);
  async function load() {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");setMessage("");
    const token=getToken();
    try {
      const row=await api.getRecoveryNotificationSettings();
      if(alive.current&&token===getToken()){
        if(!validRecoveryRepeat(row.repeat_minutes)||!Number.isInteger(row.version))throw new Error("Settings unavailable. Reload to try again.");
        setSaved(row);setRepeat(row.repeat_minutes);
      }
    } catch(e) {
      if(alive.current&&token===getToken()){setSaved(null);setError(e.message||"Could not load settings.");}
    } finally {lock.current=false;if(alive.current)setBusy(false);}
  }
  useEffect(()=>{load();},[]);
  async function save(e) {
    e.preventDefault();if(readOnly||lock.current||!saved||repeat===saved.repeat_minutes||!validRecoveryRepeat(repeat))return;
    lock.current=true;setBusy(true);setError("");setMessage("");
    const token=getToken();
    try {
      const row=await api.saveRecoveryNotificationSettings({repeat_minutes:repeat,expected_version:saved.version});
      if(alive.current&&token===getToken()){setSaved(row);setRepeat(row.repeat_minutes);setMessage("Recovery notification settings saved.");}
    } catch(e) {
      if(alive.current&&token===getToken()){
        setError(e.message||"Could not save settings.");
        if(e.status===409||e.status===403)setSaved(null);
      }
    } finally {lock.current=false;if(alive.current)setBusy(false);}
  }
  return <form onSubmit={save} style={{maxWidth:660}}>
    <div className="cb-hint" style={{marginBottom:14}}>Applies to browser recovery reminders across this workspace. The first reminder still appears after 10 minutes. Slack notifications and time recovery rules are unchanged.</div>
    {readOnly&&<div className="cb-hint">Admin preview only. Switch to Super Admin mode to change live settings.</div>}
    <label className="cb-label" htmlFor="recovery-repeat-minutes">Repeat unanswered browser reminder</label>
    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
      <select className="cb-input" id="recovery-repeat-minutes" style={{width:230}} value={repeat} disabled={busy||!saved||readOnly} onChange={e=>{setRepeat(Number(e.target.value));setMessage("");}}>
        {RECOVERY_REPEAT_OPTIONS.map(n=><option key={n} value={n}>{n===0?"Do not repeat":n===1?"Every minute":`Every ${n} minutes`}</option>)}
      </select>
      <button type="submit" className="cb-btn cb-btn-primary" disabled={busy||!saved||readOnly||repeat===saved.repeat_minutes}>Save settings</button>
      <button type="button" className="cb-btn" disabled={busy} onClick={load}>Reload</button>
    </div>
    <div className="cb-hint" style={{marginTop:8}}>Repeats stop when the employee responds or snoozes. They use the same notification rather than accumulating.</div>
    {busy&&!saved&&<div role="status" className="cb-skeleton-bar" style={{width:160,height:12,marginTop:10}}/>}
    {error&&<div role="alert" className="cb-error" style={{marginTop:10}}>{error}</div>}
    {message&&<div role="status" className="cb-hint" style={{marginTop:10}}>{message}</div>}
  </form>;
}
