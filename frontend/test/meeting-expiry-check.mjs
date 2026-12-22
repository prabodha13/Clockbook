import assert from 'node:assert/strict';
import {releaseExpiredMeetingTime,releaseCompletedMeetingTime,meetingConflict} from '../src/workweekCalendar.js';

const today='2026-12-22', owner='employee', zone='Asia/Colombo';
const event={id:'meeting-a',title:'Review',start_minute:600,end_minute:660,all_day:false,meeting_ends_at:'2026-12-22T05:30:00Z'};
const appointment={id:'appointment',title:'Calendar appointment',start_minute:640,end_minute:680,all_day:false};
const booked={[today]:[event,appointment]};
const end=Date.parse(event.meeting_ends_at);
const expire=(tasks=[],now=end,days=booked)=>releaseExpiredMeetingTime(days,tasks,owner,today,now);
const linked={owner_id:owner,source_calendar_event_id:event.id,status:'todo',segments:[]};
const submitted={...linked,status:'submitted',submitted_at:'2026-12-22T04:51:00',segments:[{start:'2026-12-22T04:30:00Z',end:'2026-12-22T04:50:00Z'}]};
assert.equal(expire([],end-1),booked);
for(const tasks of [[],[linked],[submitted],[{...linked,quick_meeting_request_id:'request'}],
  [{...submitted,source_calendar_event_id:null}],[{...linked,status:'running',owner_id:'other'}]]){
  const result=expire(tasks);
  assert.equal(result[today][0].reservation_released,true);
  assert.equal(result[today][0].end_minute,660);
  assert.equal(result[today][1],appointment);
  assert.equal(meetingConflict(result[today],600,20),false);
  assert.equal(meetingConflict(result[today],640,20),true);
  assert.equal(booked[today][0].reservation_released,undefined);
}
for(const t of [{...linked,status:'running'}, {...linked,status:'paused'},
  {...linked,status:'running',quick_meeting_request_id:'quick'}, {...linked,status:'paused',quick_meeting_request_id:'quick'},
  {...linked,status:'todo',segments:submitted.segments}, {...submitted,submitted_at:null},
  {...submitted,segments:[{start:'2026-12-22T04:30:00Z',end:null}]},
  {...submitted,submitted_at:'2026-12-22T05:31:00Z'}])assert.equal(expire([t]),booked);
assert.equal(expire([linked,submitted]),booked);
const early=releaseCompletedMeetingTime(booked,[submitted],owner,today,zone);
assert.equal(early[today][0].end_minute,620);
assert.equal(expire([submitted],end,early)[today][0].end_minute,660);
for(const special of [{...event,meeting_ends_at:undefined},{...event,all_day:true},{...event,start_minute:0},{...event,end_minute:1440}]){
  const days={[today]:[special]};assert.equal(expire([],end,days),days);
}
const duplicate={[today]:[event],'2026-12-23':[event]};assert.equal(expire([],end,duplicate),duplicate);
const past={'2026-12-21':[event]};assert.equal(expire([],end,past),past);
console.log('PASS: automatic expiry; Quick Meeting unfinished and completed; ad hoc; exact ending; appointment overlap; conservative handling; immutable data');
