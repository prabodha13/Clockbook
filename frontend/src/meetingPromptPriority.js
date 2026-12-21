import {googleMeetHref} from "./calendarView.js";

// Only Calendar meeting UI is deferred. The existing recovery/Away handlers
// and timer mutation actions remain authoritative.
export function meetingPromptBlocked({away,recoveryAlert,recoveryDialog,recoveryGap,newTask,locked,resumeCount,timerPending,completion}) {
  return !!(away||recoveryAlert||recoveryDialog||recoveryGap!=null||newTask||locked||resumeCount||timerPending||completion);
}

// Automatic calendar reminders are time-sensitive. Older restored reminders
// have no end time; retain their existing two-hour maximum age.
export function meetingReminderExpired(prompt, now=Date.now()) {
  if(!prompt)return false;
  const end=Date.parse(prompt.endsAt||"");
  if(Number.isFinite(end))return now>end;
  const raised=Number(prompt.raisedAt);
  return Number.isFinite(raised)&&raised>0&&now-raised>2*60*60*1000;
}

// Reserve a tab during the explicit confirmation click, not after the network
// request (which browsers can block). Never let the destination access ClockBook.
export function reserveMeetingTab(href, browser=window) {
  if(!googleMeetHref(href))return null;
  let tab=null;
  try {
    tab=browser.open("about:blank","_blank");
    if(!tab)return null;
    tab.opener=null;
    if(tab.opener!==null)throw new Error("Could not isolate meeting tab");
    return tab;
  } catch {
    closeMeetingTab(tab);
    return null;
  }
}
export function closeMeetingTab(tab) {
  try { if(tab&&!tab.closed)tab.close(); } catch {}
}
export function finishMeetingJoin(tab,href) {
  const safe=googleMeetHref(href);
  try {
    if(tab&&!tab.closed&&safe){tab.location.replace(safe);return true;}
  } catch {}
  closeMeetingTab(tab);
  return false;
}
export function meetingTimeLabel(prompt,timezone) {
  const start=Date.parse(prompt?.startsAt||""),end=Date.parse(prompt?.endsAt||"");
  if(!Number.isFinite(start)||!Number.isFinite(end))return "";
  try {
    const format=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:timezone||undefined});
    return format.format(start)+"–"+format.format(end);
  }catch{return "";}
}
