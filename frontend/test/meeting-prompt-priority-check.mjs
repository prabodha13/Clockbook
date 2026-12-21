import assert from 'node:assert/strict';
import fs from 'node:fs';
import {meetingPromptBlocked,meetingReminderExpired,meetingTimeLabel,reserveMeetingTab,finishMeetingJoin,closeMeetingTab} from '../src/meetingPromptPriority.js';

const ready={away:null,recoveryAlert:null,recoveryDialog:false,recoveryGap:null,newTask:false,locked:false,resumeCount:null,timerPending:null,completion:null};
assert.equal(meetingPromptBlocked(ready),false);
for(const blocked of [
  {away:{}},{recoveryAlert:{}},{recoveryDialog:true},{recoveryGap:0},{recoveryGap:600000},
  {newTask:true},{locked:true},{resumeCount:{}},{timerPending:{}},{completion:{}}
])assert.equal(meetingPromptBlocked({...ready,...blocked}),true);
const now=Date.parse('2026-12-18T08:00:00Z');
assert.equal(meetingReminderExpired({endsAt:'2026-12-18T08:30:00Z',raisedAt:now},now),false);
assert.equal(meetingReminderExpired({endsAt:'2026-12-18T08:00:00Z',raisedAt:now-60000},now),false);
assert.equal(meetingReminderExpired({endsAt:'2026-12-18T07:59:59Z',raisedAt:now-60000},now),true);
assert.equal(meetingReminderExpired({raisedAt:now-7200001},now),true);
assert.equal(meetingReminderExpired({raisedAt:now-600000},now),false);
assert.equal(meetingReminderExpired(null,now),false);

const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
assert.match(app,/away: sleepAlert, recoveryAlert: idleNoTrackAlert, recoveryDialog: showForgottenRecovery/);
assert.match(app,/recoveryGap: forgotToTrackGapMsRef\.current, newTask: showNewTask, locked: isScreenLockedRef\.current/);
assert.match(app,/resumeCount: startCountPrompt, timerPending: timerActionPending, completion: completingTask/);
assert.match(app,/\{meetingAlert && !staleMeetingAlert && \(\s*<div style=\{meetingPopupsBlocked \|\| meetingTrackPrompt \? \{display:"none"\} : undefined\}>/);
assert.match(app,/\{meetingTrackPrompt && \([\s\S]{0,350}<div style=\{meetingPopupsBlocked \? \{display:"none"\} : undefined\}>/);
assert.match(app,/if \(staleMeetingAlert\) clearMeetingAlert\(\);/);
assert.match(app,/endsAt: meeting\.ends_at/);
assert.match(app,/alert=\{\{\.\.\.meetingAlert, task: myRunningTask \|\| null\}\}/);
assert.match(app,/const existingTask = runningTaskRef\.current \|\| null;/);
const meetingStart=app.slice(app.indexOf('  async function trackMeetingAsTask'),app.indexOf('  async function refreshTemplates'));
assert.ok(meetingStart.indexOf('sleepAlertRef.current')<meetingStart.indexOf('idleNoTrackAlertRef.current'));
assert.ok(meetingStart.indexOf('forgotToTrackGapMsRef.current != null')<meetingStart.indexOf('api.createTask'));
assert.match(app,/disabled=\{busy \|\| recoveryPending\}/);
assert.match(app,/\{showForgottenRecovery && forgotToTrackGapMsRef\.current != null && !sleepAlert &&/);
assert.match(app,/\{idleNoTrackAlert && !sleepAlert && noTrackSnoozeUntil <= Date\.now\(\)/);
assert.match(app,/if \(taskToResume\) setTimeout\(\(\) => requestStart\(taskToResume\), 0\);/);
assert.match(app,/const nextMeetingAlert[\s\S]{0,450}writeSessionJson\(PENDING_MEETING_STORAGE_KEY, nextMeetingAlert\);\s*setMeetingAlert\(nextMeetingAlert\);/);
assert.match(app,/api\.relayNotification\(alertText\)/);
assert.equal(meetingTimeLabel({startsAt:'2026-12-21T09:00:00Z',endsAt:'2026-12-21T10:00:00Z'},'Asia/Colombo'),'14:30–15:30');
assert.equal(meetingTimeLabel({},'Asia/Colombo'),'');
for (const href of ['javascript:alert(1)','http://meet.google.com/abc','https://meet.google.com.evil.test/abc','https://evil.test@meet.google.com/abc']) {
  assert.equal(reserveMeetingTab(href,{open(){throw Error('must never open');}}),null);
  assert.equal(finishMeetingJoin(null,href),false);
}
assert.match(meetingStart,/await startTask\(created.id, null\) !== true/);
assert.match(app,/meetUrl: googleMeetHref\(meeting.meet_url\)/);
assert.match(app,/joinHref=\{meetingTrackPrompt.meetUrl\}/);
console.log('PASS: meeting times, validated Google Meet URLs and confirmed timer start');
console.log('PASS: meeting notice and picker yield to Away, recovery and resume; pending reminder preserved, stale expiry, live running task and normal delivery');
