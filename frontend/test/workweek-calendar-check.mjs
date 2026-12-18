import assert from 'node:assert/strict';
import {hasPlannedStart,estimate,clockLabel,parseClock,plannedMinutes,visibleTimeRange,layoutSlots,taskColour,plannerHourHeight,slotMinuteAtOffset,durationParts,durationFromParts,recordedLabel,localMinuteOfDay,meetingConflict,actualStartLabel} from '../src/workweekCalendar.js';
const rows=[{id:'a',planned_start_minute:540,estimated_minutes:90},{id:'b',planned_start_minute:600,estimated_minutes:120},{id:'c',planned_start_minute:720},{id:'d',planned_start_minute:null,estimated_minutes:60}];
assert.equal(hasPlannedStart({planned_start_minute:0}),true);
assert.equal(hasPlannedStart(rows[3]),false);
assert.equal(estimate(rows[2]),0);
assert.equal(plannedMinutes(rows),270);
assert.equal(clockLabel(0),'00:00');assert.equal(clockLabel(1440),'24:00');
assert.equal(parseClock('09:30'),570);assert.equal(parseClock('00:00'),0);assert.equal(parseClock('24:00'),null);assert.equal(parseClock(''),null);
assert.deepEqual(visibleTimeRange(rows),[480,1080]);
assert.deepEqual(visibleTimeRange([{planned_start_minute:60,estimated_minutes:30},{planned_start_minute:1380,estimated_minutes:60}]),[60,1440]);
assert.deepEqual(visibleTimeRange(rows,true),[0,1440]);
const blocks=layoutSlots(rows);
assert.equal(blocks.length,3);
assert.equal(blocks[0].columns,2);assert.equal(blocks[1].columns,2);assert.notEqual(blocks[0].column,blocks[1].column);
assert.equal(blocks[2].columns,1);assert.equal(blocks[2].end,750);
assert.equal(taskColour({task_type:'Billable: Bookkeeping & VAT'}),'book');
assert.equal(taskColour({task_type:'Billable: Payroll'}),'pay');
assert.equal(taskColour({task_type:'CRO Compliance'}),'cro');
assert.equal(taskColour({task_type:'Onboarding & CUCU'}),'setup');
assert.equal(taskColour({task_type:'Billable: Review'}),'review');
assert.equal(taskColour({task_type:'Bookkeeping',name:'Process payroll payment'}),'book');
console.log('PASS: optional estimates, minutes, full-day ranges, overlapping task visibility and category colours');

assert.equal(plannerHourHeight(701,70,36),59.5);
assert.equal(plannerHourHeight(480,66,36),48);
assert.equal(plannerHourHeight(0,0,0),48);
for(const height of [48,59.5,94]){
  assert.equal(slotMinuteAtOffset(height,480,1080,height),540);
  assert.equal(slotMinuteAtOffset(height*1.5,480,1080,height),570);
  assert.equal(slotMinuteAtOffset(height*1.499,480,1080,height),540);
  assert.equal(slotMinuteAtOffset(-100,480,1080,height),480);
  assert.equal(slotMinuteAtOffset(height*30,480,1080,height),1050);
}
console.log('PASS: adaptive 10-hour viewport and consistent drop-to-time conversion');

// Layout wiring: one time scroll area, a separate legend and no redundant
// day expand button; both Planner views share date navigation.
const {readFileSync}=await import('node:fs');
const source=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const calendar=source('WorkweekCalendar.jsx'),css=source('workweekCalendar.css'),studio=source('McpProposalReview.jsx');
assert.doesNotMatch(calendar,/Maximize2|onExpand/);
assert.match(calendar,/className="ww-time-scroll"/);
assert.match(css,/\.ww-time-scroll\{[^}]*flex:1;min-height:0;[^}]*overflow:auto/);
assert.match(css,/\.ww-time-legend\{[^}]*flex:none/);
assert.match(calendar,/dy\/hourHeight\*60/);
assert.match(calendar,/slotMinuteAtOffset\(e.clientY-e.currentTarget.getBoundingClientRect\(\).top,start,end,hourHeight\)/);
assert.match(studio,/<PlannerWeekNavigation week=\{week\} today=\{today\} onNavigate=\{setWeek\}/);
assert.doesNotMatch(studio,/> My work<\/button>|className="cb-page-title cb-serif"/);
assert.match(studio,/Show following week/);
assert.match(studio,/Show weekends/);
console.log('PASS: calendar viewport, shared studio navigation and unchanged drag scaling');

// Default all-day view preserves date-only work and only one sidebar toggle.
const weekSource=source('Workweek.jsx');
assert.match(weekSource,/useState\(savedNavigation.plannerFullDay\)/);
assert.match(weekSource,/plannerFullDay:fullDay/);
assert.match(weekSource,/\{day&&<button type="button" className="ww-expand" aria-label=\{`Expand/);
assert.match(weekSource,/aria-label="Collapse available work"/);
assert.match(weekSource,/aria-label="Expand available work"/);
assert.match(css,/\.ww-time-no-label,\.ww-time-untimed\{position:sticky;top:var\(--ww-time-head-height,66px\)/);
assert.match(calendar,/el.style.setProperty\('--ww-time-head-height',headerHeight\+'px'\)/);
console.log('PASS: default full-day preference, sticky date-only row, and one available-work collapse/restore control');

assert.deepEqual(durationParts(150),{hours:'2',minutes:'30'});
assert.equal(durationFromParts({hours:'1',minutes:'45'}),105);
assert.equal(durationFromParts({hours:'',minutes:'15'}),15);
assert.equal(durationFromParts({hours:'',minutes:''}),null);
assert.ok(Number.isNaN(durationFromParts({hours:'0',minutes:'0'})));
assert.ok(Number.isNaN(durationFromParts({hours:'24',minutes:'1'})));
assert.ok(Number.isNaN(durationFromParts({hours:'1',minutes:'60'})));
assert.equal(recordedLabel(27720),'7h 42m');
assert.equal(localMinuteOfDay('2026-12-18T04:00:00Z','Asia/Colombo'),570);
const meetings=[{start_minute:600,end_minute:660}];
assert.ok(meetingConflict(meetings,570,60));
assert.ok(meetingConflict(meetings,600,null));
assert.ok(!meetingConflict(meetings,570,30));
assert.ok(!meetingConflict(meetings,660,30));
assert.ok(!meetingConflict(meetings,null,60));
assert.match(calendar,/onDoubleClick:\(\)=>openEditor/);
assert.match(calendar,/ww-time-calendar-event/);
assert.match(weekSource,/showSelectedClock=!!\(focusedTask&&groupingReady&&!weekLoading\)/);
assert.match(weekSource,/canStartSelected=!!\(showSelectedClock&&focusedTask.execution_date===today&&ownCalendar&&onStartTask&&!busy&&!timerPending\)/);
assert.doesNotMatch(weekSource,/showSelectedClock=[^;]*!timerRunning/);
assert.match(weekSource,/onStartTask\(focusedTask\)/);
console.log('PASS: duration inputs, local recorded-time labels, advisory overlap boundaries, and shared timer wiring');

// Backlog drops open the editor before sending the existing move request.
assert.match(weekSource,/dragFromAvailable=\{dragFromAvailable\}/);
assert.match(weekSource,/availableDrag\.current=fromAvailable/);
assert.match(calendar,/const ids=dragIds\(\)\.slice\(\),fromAvailable=dragFromAvailable\(\)/);
assert.match(calendar,/if\(fromAvailable\)\{[\s\S]*?setEditor\(\{task,tasks:dropped,fromAvailable:true/);
assert.match(calendar,/const slot=multi\?\{planned_start_minute:null\}/);
assert.match(css,/\.ww-vertical-label\{[^}]*font-size:14px;font-weight:650/);
assert.doesNotMatch(source('KarbonWorkPreview.jsx'),/Back to Planner|kw-back/);
console.log('PASS: backlog drop scheduling, larger collapsed label and shared Karbon navigation');

const app=source('App.jsx');
const plannerStart=app.slice(app.indexOf('{view === "workweek" && integrationStatus.loaded'),app.indexOf('{view === "planner" && isAdmin'));
assert.match(plannerStart,/requestStart\(live\)/);
assert.doesNotMatch(plannerStart,/window.confirm/);
assert.match(plannerStart,/!\["todo","paused"\]\.includes\(live.status\)/);
assert.match(plannerStart,/live.execution_date!==userLocalClock\(new Date\(\),currentUser.timezone_name\|\|"UTC"\).dayKey/);
assert.match(app,/!integrationStatus.loaded && <PlannerLoadingSkeleton/);
assert.match(weekSource,/className="ww-loading-grid"/);
console.log('PASS: shared Start/Resume without extra confirmation, and Planner-shaped loading skeleton');

const {calendarColumnsWithRecordedWork,isActivePlannedTask}=await import('../src/workweekDates.js');
const today='2026-12-18';
const queued={id:'todo',status:'todo',execution_date:today};
const running={id:'running',status:'running',execution_date:today,planned_start_minute:480,segments:[{start:'2026-12-18T04:00:00Z',end:null}]};
const paused={...running,id:'paused',status:'paused',segments:[{start:'2026-12-18T04:00:00',end:'2026-12-18T04:30:00Z'}]};
const submitted={...paused,id:'submitted',status:'submitted'};
const original={[today]:[queued],'2026-12-17':[]};
const merged=calendarColumnsWithRecordedWork(original,[running,paused,submitted,running,{...running,id:'outside',execution_date:'2026-12-21'},{...running,id:'undated',execution_date:null}]);
assert.deepEqual(merged[today].map(t=>t.id),['todo','running','paused','submitted']);
assert.deepEqual(original[today],[queued]);
assert.ok(isActivePlannedTask(running)&&isActivePlannedTask(paused)&&!isActivePlannedTask(submitted));
assert.equal(actualStartLabel(running,today,'Asia/Colombo'),'Started 09:30');
assert.equal(actualStartLabel({...running,planned_start_minute:720},today,'Asia/Colombo'),'Started 09:30');
assert.equal(actualStartLabel(paused,today,'Asia/Colombo'),'Started 09:30');
assert.equal(actualStartLabel(running,'2026-12-19','Asia/Colombo'),'Started 18 Dec 09:30');
assert.equal(actualStartLabel(queued,today,'Asia/Colombo'),'');
assert.match(weekSource,/moveActiveWorkweekSlot/);
assert.match(weekSource,/canDropCalendarSlot/);
assert.match(calendar,/canDropSlot\(ids,day,minute\)/);
assert.match(calendar,/function openEditor\(task,day\)\{[\s\S]*?task.status!==['"]todo['"]/);
assert.match(calendar,/function resizeStart\(e,t,day\)\{[\s\S]*?t.status!==['"]todo['"]/);
console.log('PASS: Calendar retains recorded tasks, actual start labels are independent of planning, and active scheduling is narrowly guarded');

assert.match(weekSource,/const weekLoading=!groupingReady\|\|\(showCalendar&&summary.loading&&!summary.data\)/);
assert.match(weekSource,/initialLoading=\{weekLoading\}/);
assert.match(weekSource,/if\(!groupingReady\)return <PlannerSkeleton/);
assert.match(weekSource,/groupingReady&&!rows.length&&<div className="ww-empty"/);
assert.match(calendar,/aria-busy=\{initialLoading\}/);
assert.match(calendar,/initialLoading&&\[510,660,840\]/);
assert.match(calendar,/!initialLoading&&groupingReady&&timed.filter/);
assert.match(css,/\.ww-loading-time-block\{position:absolute/);
console.log('PASS: My week has real grid-shaped shimmer even for empty work; initial loads do not replace successful snapshots on refresh');
assert.match(calendar,/height=Math.max\(19,px\(finish-at\)-2\),compact=height<34/);
assert.match(calendar,/ww-time-calendar-event-compact/);
assert.match(calendar,/title=\{title\+' · '\+time\+' \(Google Calendar\)'\}/);
assert.match(calendar,/!compact&&<small>\{time\}<\/small>/);
assert.match(css,/\.ww-time-calendar-event-compact\{display:flex;align-items:center;padding:0 4px\}/);
console.log('PASS: short Google Calendar overlays use readable single-line labels and complete event title/time tooltips');

assert.match(calendar,/\[untimedCollapsed,setUntimedCollapsed\]=useState\(false\)/);
assert.match(calendar,/aria-expanded=\{!untimedCollapsed\}/);
assert.match(calendar,/onClick=\{\(\)=>setUntimedCollapsed\(v=>!v\)\}/);
assert.match(calendar,/\},\[days.length,untimedCollapsed\]\)/);
assert.match(calendar,/data-mcp-day=\{day\+':none'\}/);
assert.match(calendar,/\{untimedCollapsed\?<div className="ww-no-time-summary"/);
assert.match(calendar,/onClick=\{\(\)=>setUntimedCollapsed\(false\)\}/);
assert.match(css,/\.ww-time-untimed\.ww-no-time-collapsed\{min-height:34px;max-height:34px/);
console.log('PASS: No time is expanded by default and manually collapses to a compact sticky row without replacing date-only drop targets');
