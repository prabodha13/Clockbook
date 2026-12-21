// Keep the companion restricted to the same personal Dashboard task eligibility.
export function quickSwitchEligible(task, ownerId, today) {
  return !!task && task.owner_id === ownerId &&
    (["running", "paused"].includes(task.status) || (task.status === "todo" && task.execution_date === today));
}
export function quickSwitchRows(tasks, ownerId, today, query, clientLabel, taskLabel, matches, elapsed, priorDay = () => false) {
  const personal = tasks.filter(t => quickSwitchEligible(t, ownerId, today));
  const reason = t => t.status === "running" ? "" : priorDay(t) ? "Submit previous day in ClockBook" : t.tracks_number_label && t.start_count == null ? "Enter starting count in ClockBook" : "";
  const asRow = t => ({id: t.id, client: String(clientLabel(t) || "").slice(0, 512),
    name: String(taskLabel(t) || "").slice(0, 512), status: t.status,
    segment: t.segments?.at(-1)?.start || null, elapsed: Math.max(0, Math.floor(elapsed(t) || 0)),
    blocked: !!reason(t), reason: reason(t)});
  const running = personal.find(t => t.status === "running");
  const recentTime = t => Date.parse(t.segments?.at(-1)?.end || t.segments?.at(-1)?.start || "") || 0;
  const sorted = personal.filter(t => t.id !== running?.id)
    .sort((a, b) => recentTime(b) - recentTime(a));
  const previous = sorted.find(t => t.status === "paused" && recentTime(t) && !reason(t));
  const result = (query.trim() ? personal.filter(t => matches(t, query, null, [clientLabel(t), taskLabel(t)])) :
    sorted.filter(t => recentTime(t) || t.status === "todo")).slice(0, 30).map(asRow);
  return {running: running ? asRow(running) : null, rows: result, previous: previous?.id || null};
}
export function parseQuickSwitchRequest(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try {
    const m = JSON.parse(raw);
    if (!m || m.v !== 1 || typeof m.id !== "string" || !/^[a-f0-9]{32}$/.test(m.id)) return null;
    const keys = Object.keys(m).sort().join(",");
    if (m.type === "read" && keys === "id,query,refresh,type,v" && typeof m.query === "string" && m.query.length <= 160 && typeof m.refresh === "boolean") return m;
    if (m.type === "act" && keys === "id,task,type,v" && typeof m.task === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(m.task)) return m;
    if (m.type === "clear" && keys === "id,type,v") return m;
    return null;
  } catch (_) { return null; }
}

// Tour visibility is a convenience only, not an authorisation decision.
export function isWindowsQuickSwitchPlatform(nav) {
  if (!nav || /Windows Phone/i.test(nav.userAgent || "")) return false;
  const hinted = nav.userAgentData?.platform;
  if (hinted) return hinted.toLowerCase() === "windows" && nav.userAgentData?.mobile !== true;
  return /^(Win32|Win64|Windows)$/i.test(nav.platform || "") ||
    /Windows NT/i.test(nav.userAgent || "");
}
