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
