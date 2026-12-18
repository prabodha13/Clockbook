import assert from 'node:assert/strict';
import {reminderClock,reminderKey,duePlannerTask,readReminderDecisions} from '../src/plannerReminders.js';
const now=Date.parse('2026-12-18T04:30:00Z'),clock=reminderClock(now,'Asia/Colombo');
assert.deepEqual(clock,{day:'2026-12-18',minute:600});
const task={id:'a',owner_id:'me',status:'todo',execution_date:clock.day,planned_start_minute:600,planned_reminder_enabled:true,segments:[]};
assert.equal(duePlannerTask([task],'me',clock,now),task);
for(const other of [{planned_reminder_enabled:false},{planned_reminder_enabled:undefined},{owner_id:'other'},{status:'running'},{status:'submitted'},{segments:[{start:'x'}]},{execution_date:'2026-12-19'},{planned_start_minute:null},{planned_start_minute:601},{planned_start_minute:580}])
  assert.equal(duePlannerTask([{...task,...other}],'me',clock,now),null);
assert.equal(duePlannerTask([task],'me',clock,now,{[reminderKey(task)]:'dismissed'}),null);
assert.equal(duePlannerTask([task],'me',clock,now,{[reminderKey(task)]:now+300000}),null);
assert.equal(duePlannerTask([task],'me',{...clock,minute:605},now+300000,{[reminderKey(task)]:now+300000}),task);
assert.equal(duePlannerTask([task],'me',{...clock,minute:625},now+1500000,{[reminderKey(task)]:now+300000}),null);
assert.notEqual(reminderKey(task),reminderKey({...task,planned_start_minute:630}));
const s={getItem:()=>JSON.stringify({day:clock.day,items:{[reminderKey(task)]:'dismissed'}})};
assert.equal(readReminderDecisions(s,'key',clock.day)[reminderKey(task)],'dismissed');
assert.deepEqual(readReminderDecisions(s,'key','2026-12-19'),{});
console.log('PASS: employee-local start times, snooze/dismiss, expired, started and cross-owner reminder suppression');
