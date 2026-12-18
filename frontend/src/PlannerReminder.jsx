import {useEffect,useMemo,useRef,useState} from 'react';
import {Bell,Play,Clock,X} from 'lucide-react';
import {api,getToken} from './api.js';
import {clockLabel,estimateLabel} from './workweekCalendar.js';
import {reminderClock,reminderKey,duePlannerTask,readReminderDecisions} from './plannerReminders.js';

function readEnabled(key){try{return !!key&&localStorage.getItem(key)==='1';}catch{return false;}}
function readDecisions(key,day){try{return readReminderDecisions(localStorage,key,day);}catch{return {};}}
export function usePlannerReminderPreference(user,workspace){
  const key=user?.id&&workspace?'clockbook.planning-reminders.v1:'+workspace+':'+user.id:'';
  const [pref,setPref]=useState({key:'',enabled:false});
  const enabled=pref.key===key?pref.enabled:readEnabled(key);
  function setEnabled(value){if(!key)return;try{localStorage.setItem(key,value?'1':'0');}catch{}setPref({key,enabled:!!value});}
  return {enabled,setEnabled};
}

// No background timer creation. This component only offers a user action
// while an authorised, active ClockBook window is open.
export default function PlannerReminder({user,workspace,tasks,now,enabled,blocked,onStart,runningTask}){
  const key='clockbook.planning-reminder-decisions.v1:'+workspace+':'+user.id;
  const clock=useMemo(()=>{try{return reminderClock(now,user.timezone_name);}catch{return null;}},[Math.floor(now/60000),user.timezone_name]);
  const [saved,setSaved]=useState(()=>({day:clock?.day,items:readDecisions(key,clock?.day)}));
  const [availability,setAvailability]=useState(null),[snooze,setSnooze]=useState(10);
  const notified=useRef(new Set()),notification=useRef(null);
  const decisions=saved.day===clock?.day?saved.items:readDecisions(key,clock?.day);
  const due=enabled&&!blocked&&clock?duePlannerTask(tasks,user.id,clock,now,decisions):null;
  const dueKey=due?reminderKey(due):'';
  const signal=dueKey+':'+(decisions[dueKey]||'initial');
  const checked=availability?.day===clock?.day&&availability?.until>now;
  useEffect(()=>{
    if(!dueKey||checked||!enabled||blocked||!clock)return;
    let active=true;const token=getToken(),day=clock.day;
    api.getPlannerReminderAvailability().then(res=>{
      if(active&&token===getToken())setAvailability({day,allowed:res?.allowed===true,until:Date.now()+900000});
    }).catch(()=>{if(active&&token===getToken())setAvailability({day,allowed:false,until:Date.now()+300000});});
    return()=>{active=false;};
  },[dueKey,checked,enabled,blocked,clock?.day]);
  const visible=!!due&&checked&&availability?.allowed===true;
  useEffect(()=>{
    if(!visible||notified.current.has(signal))return;
    notified.current.add(signal);
    // A refresh should restore the in-app reminder without relaying a second
    // Slack/browser notification for the same start or snooze.
    const sentKey=key+':sent', sent=readDecisions(sentKey,clock.day);
    if(sent[signal])return;
    try{localStorage.setItem(sentKey,JSON.stringify({day:clock.day,items:{...sent,[signal]:true}}));}catch{}
    let live=true;const token=getToken();
    const message=due.name+' · '+due.client_name+' is planned for '+clockLabel(due.planned_start_minute)+'.';
    (async()=>{
      let sent=false;
      if(user.notification_channel==='slack'){try{sent=!!(await api.relayNotification(message)).sent;}catch{}}
      if(!live||token!==getToken()||sent||typeof Notification==='undefined'||Notification.permission!=='granted')return;
      try{notification.current?.close();const n=new Notification('ClockBook · Scheduled task',{body:message,tag:'clockbook-planning-reminder'});notification.current=n;n.onclick=()=>window.focus();}catch{}
    })();
    return()=>{live=false;notification.current?.close();notification.current=null;};
  },[visible,signal,user.notification_channel]);
  useEffect(()=>()=>notification.current?.close(),[]);
  function respond(value){
    const updated={day:clock.day,items:{...decisions,[dueKey]:value}};
    try{localStorage.setItem(key,JSON.stringify(updated));}catch{}
    setSaved(updated);notification.current?.close();
  }
  if(!visible)return null;
  function start(){
    if(runningTask&&runningTask.id!==due.id&&!window.confirm('Start this task and switch from your current timer?'))return;
    respond('dismissed');onStart(due);
  }
  return <aside className="ww-reminder" role="status" aria-live="polite" aria-label="Scheduled task reminder">
    <div className="ww-reminder-heading"><Bell size={17}/><strong>Scheduled task</strong><span>{clockLabel(due.planned_start_minute)}</span><button type="button" className="cb-icon-btn" aria-label="Dismiss reminder" onClick={()=>respond('dismissed')}><X size={15}/></button></div>
    <div className="ww-reminder-task"><strong>{due.name}</strong><small>{due.client_name} · {due.task_type}</small>{due.estimated_minutes&&<small>Estimate: {estimateLabel(due.estimated_minutes)}</small>}</div>
    <div className="ww-reminder-actions"><button type="button" className="cb-btn cb-btn-sm cb-btn-primary" onClick={start}><Play size={13}/> Start task</button><label className="ww-reminder-snooze"><select className="ww-input" aria-label="Snooze duration" value={snooze} onChange={e=>setSnooze(+e.target.value)}>{[5,10,15,30].map(n=><option key={n} value={n}>{n} min</option>)}</select><button type="button" className="cb-btn cb-btn-sm" onClick={()=>respond(Date.now()+snooze*60000)}><Clock size={13}/> Snooze</button></label><button type="button" className="cb-btn cb-btn-sm" onClick={()=>respond('dismissed')}>Dismiss</button></div>
  </aside>;
}
