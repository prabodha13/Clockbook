import assert from 'node:assert/strict';
import fs from 'node:fs';
import {RECOVERY_REPEAT_OPTIONS,validRecoveryRepeat,recoveryRepeatDelivery,recoveryNotificationOptions,canRepeatRecoveryNotification} from '../src/recoveryNotifications.js';

assert.deepEqual(RECOVERY_REPEAT_OPTIONS,[0,1,2,5,10]);
for(const n of [1,2,5,10]){
  assert.deepEqual(recoveryRepeatDelivery('browser',n),{intervalMs:n*60000,silent:false,renotify:true});
}
for(const n of [0,null,undefined,'1',true,-1,3,11,1.5])assert.equal(recoveryRepeatDelivery('browser',n),null);
assert.equal(validRecoveryRepeat(0),true);
assert.deepEqual(recoveryRepeatDelivery('slack',0),{intervalMs:60000,silent:true,renotify:false});
assert.deepEqual(recoveryRepeatDelivery('slack',10),{intervalMs:60000,silent:true,renotify:false});
const initial=recoveryNotificationOptions('10 min');
const repeat=recoveryNotificationOptions('11 min',recoveryRepeatDelivery('browser',1));
assert.equal(initial.tag,repeat.tag);
assert.equal(initial.renotify,false);
assert.equal(repeat.renotify,true);
assert.equal(repeat.silent,false);
assert.equal(repeat.requireInteraction,true);
const active={alert:{since:1000},now:660000,snoozeUntil:0,screenLocked:false,running:false,sessionCurrent:true};
assert.ok(canRepeatRecoveryNotification(active));
for(const rejected of [{alert:null},{alert:{since:1000,until:600000}},{snoozeUntil:660001},{screenLocked:true},{running:true},{sessionCurrent:false}]){
  assert.equal(canRepeatRecoveryNotification({...active,...rejected}),false);
}
const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../src/RecoveryNotificationSettings.jsx',import.meta.url),'utf8');
assert.match(app,/MANAGE_RECOVERY_NOTIFICATIONS: "manage_recovery_notifications"/);
assert.match(app,/canManageRecoveryNotifications = \(realIsSuperAdmin && viewMode === "super_admin"\) \|\| \(currentUser\?\.role === "admin" && hasAdditionalPermission\(currentUser, ACCESS_PERMISSION\.MANAGE_RECOVERY_NOTIFICATIONS\)\)/);
assert.match(app,/checkbox\(ACCESS_PERMISSION\.MANAGE_RECOVERY_NOTIFICATIONS,[^\n]+, true\)/);
assert.match(app,/canManageRecoveryNotifications && activeWorkspaceId/);
// The effective user already contains the demo profile's granted permissions.
assert.doesNotMatch(app,/<RecoveryNotificationSettings[^\n]+readOnly=/);
assert.match(app,/realIsSuperAdmin && effectiveRole === "admin" \? \{\s*additional_permissions: demoAdminPermissions,/);
assert.match(ui,/function RecoveryNotificationSettings\(\{readOnly=false\}\)/);
const gate=app.match(/const canManageRecoveryNotifications = ([^;]+);/)[1];
const permission="manage_recovery_notifications";
const canEdit=(realIsSuperAdmin,viewMode,currentUser)=>Function("realIsSuperAdmin","viewMode","currentUser","hasAdditionalPermission","ACCESS_PERMISSION","return "+gate)(
  realIsSuperAdmin,viewMode,currentUser,(m,p)=>m?.additional_permissions?.includes(p)===true,{MANAGE_RECOVERY_NOTIFICATIONS:permission});
assert.equal(canEdit(true,"super_admin",{role:"super_admin"}),true);
for(const realIsSuperAdmin of [true,false]){
  assert.equal(canEdit(realIsSuperAdmin,"admin",{role:"admin",additional_permissions:[permission]}),true);
  assert.equal(canEdit(realIsSuperAdmin,"admin",{role:"admin",additional_permissions:[]}),false);
  assert.equal(canEdit(realIsSuperAdmin,"member",{role:"member",additional_permissions:[permission]}),false);
}
console.log("PASS: granted demo Admin permissions enable the same editable recovery controls; ungranted Admins and member mode remain denied");
assert.match(app,/const NO_TRACK_THRESHOLD_MS = 10 \* 60 \* 1000;/);
assert.match(app,/const CHECK_MS = 15000;/);
assert.match(app,/if \(idleNoTrackAlertRef\.current\) return;/);
assert.match(app,/setInterval\(refreshBrowserNotification,delivery\.intervalMs\)/);
assert.match(app,/canRepeatRecoveryNotification\(\{alert,now,snoozeUntil:noTrackSnoozeUntilRef\.current/);
assert.match(app,/showNoTrackBrowserNotification\(noTrackAlertGapMs\(alert,now\),delivery\.silent,delivery\.renotify\);/);
assert.match(app,/getRecoveryNotificationPolicy\(\)/);
assert.match(app,/setInterval\(load,30000\)/);
assert.equal((app.match(/sendNoTrackNotification\(gapMs\)/g)||[]).length,2,'one declaration and one initial call; no repeat Slack relay');
assert.match(ui,/expected_version:saved\.version/);
assert.match(ui,/if\(readOnly\|\|lock\.current/);
console.log('PASS: configurable tagged browser repeats, Slack unchanged, strict options, stopped/locked/snoozed guards and permission wiring');

// Run the actual App repeat effect with deterministic time and notification
// dependencies. This verifies the wiring, not OS notification rendering.
const vm=await import('node:vm');
const repeatStart=app.indexOf('  const recoveryRepeatMinutes = recoveryRepeatPolicy');
const repeatEnd=app.indexOf('  useEffect(() => {\n    const CHECK_MS = 15000;',repeatStart);
const repeatSource=app.slice(repeatStart,repeatEnd);
let token='active-session',virtualNow=600000,callback=null,intervalMs=null,cleanup=null,closed=0;
const emitted=[];
const alert={since:0};
const context={
  recoveryRepeatPolicy:{scope:'workspace:employee',minutes:1},
  recoveryPolicyScope:'workspace:employee',
  pendingRecoveryNotification:true,idleNoTrackAlert:alert,
  currentUser:{notification_channel:'browser'},
  noTrackBrowserNotificationRef:{current:{close(){closed++;}}},
  idleNoTrackAlertRef:{current:alert},noTrackSnoozeUntilRef:{current:0},isScreenLockedRef:{current:false},runningTaskRef:{current:null},
  getToken:()=>token,Date:{now:()=>virtualNow},
  recoveryRepeatDelivery,canRepeatRecoveryNotification,
  noTrackAlertGapMs:(a,n)=>n-a.since,
  showNoTrackBrowserNotification:(...args)=>emitted.push(args),
  useEffect(fn){cleanup=fn();},
  setInterval(fn,ms){callback=fn;intervalMs=ms;return 7;},
  clearInterval(id){assert.equal(id,7);callback=null;intervalMs=null;},
};
function mountRepeat(){
  cleanup?.();cleanup=null;
  vm.runInNewContext("{"+repeatSource+"}",context);
}
mountRepeat();
assert.equal(intervalMs,60000);
virtualNow+=60000;callback();
assert.deepEqual(emitted.pop(),[660000,false,true]);
context.isScreenLockedRef.current=true;callback();assert.equal(emitted.length,0);
context.isScreenLockedRef.current=false;
context.idleNoTrackAlertRef.current=null;callback();assert.equal(emitted.length,0);
context.idleNoTrackAlertRef.current=alert;
context.runningTaskRef.current={id:'running'};callback();assert.equal(emitted.length,0);
context.runningTaskRef.current=null;
context.noTrackSnoozeUntilRef.current=virtualNow+60000;callback();assert.equal(emitted.length,0);
context.noTrackSnoozeUntilRef.current=0;
token='switched-session';callback();assert.equal(emitted.length,0);
token='active-session';
context.recoveryRepeatPolicy.minutes=5;
mountRepeat();assert.equal(intervalMs,300000);
virtualNow+=300000;callback();assert.deepEqual(emitted.pop(),[960000,false,true]);
context.recoveryRepeatPolicy.minutes=0;
mountRepeat();assert.equal(callback,null);
context.currentUser.notification_channel='slack';
mountRepeat();assert.equal(intervalMs,60000);
virtualNow+=60000;callback();assert.deepEqual(emitted.pop(),[1020000,true,false]);
context.pendingRecoveryNotification=false;
mountRepeat();assert.equal(callback,null);assert.equal(closed,1);
console.log('PASS: actual repeat effect uses saved interval, re-alerts without duplicate tags, skips protected states and closes on resolution');
