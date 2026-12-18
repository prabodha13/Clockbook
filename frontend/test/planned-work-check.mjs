import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {outstandingPlannedWork,visibleToday,missedPlanDate,partitionWork,weekDays,groupScheduledByDeadline} from '../src/workweekDates.js';
const today='2026-12-11';
const rows=[{id:1,status:'todo',execution_date:'2027-02-01',last_missed_plan_date:'2026-12-09'},{id:2,status:'todo',execution_date:today},{id:3,status:'todo',execution_date:'2026-12-10'},{id:4,status:'todo'},{id:5,status:'running',execution_date:today},{id:6,status:'submitted',execution_date:today}];
assert.deepEqual(outstandingPlannedWork(rows).map(t=>t.id),[1,2,3]);
assert.equal(visibleToday(rows[0],today),false);
const moved={...rows[0],execution_date:today};
assert.equal(visibleToday(moved,today),true);
assert.equal(missedPlanDate(moved,today),'2026-12-09');
assert.equal(partitionWork([moved],weekDays(today),today).columns[today][0].id,1);
assert.equal(outstandingPlannedWork([{...moved,execution_date:null}]).length,0);
assert.equal(partitionWork([{...moved,execution_date:null}],weekDays(today),today).available.length,1);
const ui=readFileSync(new URL('../src/Workweek.jsx',import.meta.url),'utf8');
assert.match(ui,/outstandingPlannedWork\(filtered\)/);
assert.match(ui,/onClick=\{\(\)=>move\(\[t.id\],today\)\}/);
assert.match(ui,/onClick=\{\(\)=>move\(selected,today\)\}/);
assert.match(ui,/move\(selected,destination==='custom'\?customDay:destination\)/);
assert.match(ui,/expected_owner_id:member.id/);
assert.match(ui,/dueFor\(t\)<day/);
assert.match(ui,/day!==AVAILABLE&&day<today/);
assert.match(ui,/groupScheduledByDeadline\(planned,today,dueFor\)/);
assert.match(ui,/groups\(bucket.items,`radar:\$\{bucket.key\}`\)/);
assert.match(ui,/data-tour-radar-tab[^>]*aria-pressed=/);
assert.match(ui,/groupPlannedDates\(w.items\)/);
assert.match(ui,/workFailedOwner===member.id/);
assert.match(ui,/Deadline details could not be loaded/);
assert.doesNotMatch(ui,/hidden=\{plannedView\} aria-label="Week date navigation"/);
assert.match(ui,/<PlannerWeekNavigation week=\{week\} today=\{today\} onNavigate=\{navigateWeek\}/);
assert.match(readFileSync(new URL("../src/PlannerDropdown.jsx",import.meta.url),"utf8"),/className="ww-week-nav" aria-label="Week date navigation"/);
// Deadline urgency is independent of the scheduled date and selected board week.
const sample=[
  {id:'overdue',due:'2026-12-15',execution_date:'2027-01-10'},
  {id:'today',due:'2026-12-17',execution_date:'2026-12-18'},
  {id:'this-week',due:'2026-12-20',execution_date:'2026-12-01'},
  {id:'next-week1',due:'2026-12-21',execution_date:'2026-12-17',work:'linked'},
  {id:'next-week2',due:'2026-12-21',execution_date:'2027-02-01',work:'linked'},
  {id:'next-week-end',due:'2026-12-27',execution_date:'2026-12-17'},
  {id:'later',due:'2026-12-28',execution_date:'2026-12-17'},
  {id:'none',due:null,execution_date:'2026-12-17'},
  {id:'invalid',due:'2026-02-30',execution_date:'2026-12-17'},
  {id:'available',due:'2026-12-17',execution_date:null},
  {id:'running',due:'2026-12-17',execution_date:'2026-12-17',status:'running'},
  {id:'complete',due:'2026-12-17',execution_date:'2026-12-17',status:'submitted'}
].map(t=>({status:'todo',...t}));
const original=JSON.stringify(sample);
const buckets=groupScheduledByDeadline(sample,'2026-12-17',t=>t.due);
assert.deepEqual(buckets.map(b=>b.label),['Overdue','Due today','Due this week','Due next week','Due later','No deadline']);
assert.deepEqual(buckets.map(b=>b.items.map(t=>t.id)),[['overdue'],['today'],['this-week'],['next-week1','next-week2','next-week-end'],['later'],['none','invalid']]);
assert.equal(JSON.stringify(sample),original);
assert.equal(buckets[0].items[0],sample[0]);
const endYear=groupScheduledByDeadline([{status:'todo',execution_date:'2027-01-01',due:'2027-01-03'},{status:'todo',execution_date:'2026-12-31',due:'2027-01-04'}],'2026-12-31',t=>t.due);
assert.equal(endYear[2].items.length,1);
assert.equal(endYear[3].items.length,1);
const sunday=groupScheduledByDeadline([{status:'todo',execution_date:'2026-12-20',due:'2026-12-20'},{status:'todo',execution_date:'2026-12-21',due:'2026-12-21'}],'2026-12-20',t=>t.due);
assert.deepEqual(sunday.map(b=>b.items.length),[0,1,0,1,0,0]);
const css=readFileSync(new URL('../src/workweek.css',import.meta.url),'utf8');
assert.match(css,/\.ww-radar-section\s*\{[^}]*flex:none/);
console.log('PASS: Work Radar deadlines, year/week boundaries, preserved tasks, linked groups, existing move controls and scroll layout');
