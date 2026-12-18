// Calendar dates, not timestamps: UTC arithmetic prevents DST shifting a day.
export function shiftDay(day, delta) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
export function mondayOf(day) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return shiftDay(day, -(weekday + 6) % 7);
}
export const visibleToday = (task, today) => task.status === 'todo' && task.execution_date === today;
export function missedPlanDate(task, today) {
  const dates = [task.last_missed_plan_date, task.execution_date].filter(d => d && d < today);
  return dates.sort().at(-1) || null;
}
export const weekDays = day => Array.from({length:7}, (_, i) => shiftDay(mondayOf(day), i));
export function partitionWork(tasks, days, today) {
  const columns = Object.fromEntries(days.map(d => [d, []]));
  const available = [], missed = [], elsewhere = [];
  for (const t of tasks) {
    if (t.status !== 'todo') continue;
    if (!t.execution_date) available.push(t);
    else if (t.execution_date < today) missed.push(t);
    else if (columns[t.execution_date]) columns[t.execution_date].push(t);
    else elsewhere.push(t);
  }
  return {columns, available, missed, elsewhere};
}

// The ordinary queue, Work Radar and MCP rules remain untouched. Calendar
// alone keeps visible planning records when their execution status changes.
export const isActivePlannedTask=t=>t?.status==='running'||t?.status==='paused';
export const isRecordedCalendarTask=t=>isActivePlannedTask(t)||t?.status==='submitted';
export function calendarColumnsWithRecordedWork(columns, recorded){
  const result=Object.fromEntries(Object.entries(columns).map(([day,rows])=>[day,[...rows]]));
  const seen=new Set(Object.values(result).flat().map(t=>t.id));
  for(const task of recorded){
    if(isRecordedCalendarTask(task)&&Object.hasOwn(result,task.execution_date)&&!seen.has(task.id)){
      result[task.execution_date].push(task);
      seen.add(task.id);
    }
  }
  return result;
}

// Compare calendar Mondays, not local timestamps, across DST and year boundaries.
export function relativeWeekLabel(week, today) {
  const delta = Math.round((Date.parse(mondayOf(week)) - Date.parse(mondayOf(today))) / 604800000);
  if (delta === 0) return 'This week';
  if (delta === 1) return 'Next week';
  if (delta === -1) return 'Last week';
  return delta > 1 ? `In ${delta} weeks` : `${-delta} weeks ago`;
}
export function planningDestinations(week, today) {
  const current = weekDays(week).filter(day => day >= today);
  const next = weekDays(shiftDay(mondayOf(today), 7)).filter(day => !current.includes(day));
  return {current, next};
}

// All dated outstanding work, independent of the week being viewed.
export function outstandingPlannedWork(tasks) {
  return tasks.filter(t => t.status === "todo" && !!t.execution_date);
}

// Presentation-only deadline indicators; execution dates never alter deadlines.
export function deadlineStatus(due,today,plannedDate) {
  if (!due) return {overdue:false,soon:false,late:0};
  return {overdue:due<today,soon:due>=today&&due<=shiftDay(today,2),late:plannedDate&&plannedDate>due?Math.round((Date.parse(plannedDate)-Date.parse(due))/86400000):0};
}
export function earliestDeadline(rows,getDue) {
  return rows.map(getDue).filter(Boolean).sort()[0]||'';
}

// Work Radar is a read-only grouping of the existing scheduled queue. The
// employee's local calendar day, not the selected board week, sets urgency.
export function groupScheduledByDeadline(tasks, today, getDue) {
  const endOfWeek = shiftDay(mondayOf(today), 6);
  const endOfNextWeek = shiftDay(endOfWeek, 7);
  const buckets = [
    {key:'overdue', label:'Overdue', items:[]},
    {key:'today', label:'Due today', items:[]},
    {key:'this-week', label:'Due this week', items:[]},
    {key:'next-week', label:'Due next week', items:[]},
    {key:'later', label:'Due later', items:[]},
    {key:'no-deadline', label:'No deadline', items:[]},
  ];
  for (const task of outstandingPlannedWork(tasks)) {
    const due = getDue(task);
    const valid = typeof due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due) &&
      Number.isFinite(Date.parse(due)) && new Date(due+'T12:00:00Z').toISOString().slice(0,10) === due;
    const index = !valid ? 5 : due < today ? 0 : due === today ? 1 :
      due <= endOfWeek ? 2 : due <= endOfNextWeek ? 3 : 4;
    buckets[index].items.push(task);
  }
  return buckets;
}
