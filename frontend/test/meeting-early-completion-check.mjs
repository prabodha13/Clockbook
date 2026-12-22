import assert from 'node:assert/strict';
import {releaseCompletedMeetingTime,meetingConflict} from '../src/workweekCalendar.js';
const day='2026-12-22',zone='Asia/Colombo',owner='employee';
const event={id:'meeting-a',title:'Review',start_minute:600,end_minute:660,all_day:false};
const overlap={id:'meeting-b',title:'Another appointment',start_minute:640,end_minute:680,all_day:false};
const days={[day]:[event,overlap]};
const task={owner_id:owner,source_calendar_event_id:event.id,status:'submitted',submitted_at:'2026-12-22T04:51:00Z',segments:[{start:'2026-12-22T04:30:00Z',end:'2026-12-22T04:50:00Z'}]};
const release=(tasks,events=days)=>releaseCompletedMeetingTime(events,tasks,owner,day,zone);
const result=release([task]);
assert.equal(result[day][0].end_minute,620);
assert.equal(result[day][0].released_minutes,40);
assert.equal(result[day][0].scheduled_end_minute,660);
assert.equal(days[day][0].end_minute,660);
assert.equal(result[day][1],overlap);
assert.equal(meetingConflict(result[day],620,20),false);
assert.equal(meetingConflict(result[day],640,20),true);
for(const t of [
  {...task,status:'paused'}, {...task,status:'running'}, {...task,source_calendar_event_id:'different'},
  {...task,owner_id:'other'}, {...task,submitted_at:null}, {...task,segments:[]},
  {...task,segments:[{start:'2026-12-22T04:30:00Z'}]},
  {...task,segments:[{start:'2026-12-21T04:30:00Z',end:'2026-12-21T04:50:00Z'}]},
  {...task,segments:[{start:'2026-12-22T03:30:00Z',end:'2026-12-22T03:50:00Z'}]},
  {...task,submitted_at:'2026-12-22T05:40:00Z',segments:[{start:'2026-12-22T04:30:00Z',end:'2026-12-22T05:40:00Z'}]},
])assert.equal(release([t]),days);
assert.equal(release([task,{...task,status:'paused'}]),days);
const allDay={[day]:[{...event,all_day:true,start_minute:0,end_minute:1440}]};
assert.equal(release([task],allDay),allDay);
const multiDay={[day]:[event],'2026-12-23':[event]};
assert.equal(release([task],multiDay),multiDay);
const partial=release([{...task,segments:[{start:'2026-12-22T04:30:00Z',end:'2026-12-22T04:40:00Z'},{start:'2026-12-22T04:45:00Z',end:'2026-12-22T04:50:01Z'}]}]);
assert.equal(partial[day][0].end_minute,621);
console.log('PASS: early completion, timezone, exact event, partial minute, overlap preservation, pause/running, unrelated owner, rescheduled and ambiguous events');
