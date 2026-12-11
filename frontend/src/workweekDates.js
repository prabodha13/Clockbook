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
export const visibleToday = (task, today) => task.status === 'todo' && (!task.execution_date || task.execution_date === today);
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
