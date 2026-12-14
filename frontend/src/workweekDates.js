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
