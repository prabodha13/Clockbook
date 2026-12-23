// Presentation only. The caller supplies the existing permission-filtered
// report descriptors and already-authorised server records.
const REPORT_GROUPS = [
  { id: "people", label: "People & Activity", modes: ["help", "activity-trends"] },
  { id: "audit", label: "Audit & Controls", modes: ["inactivity", "integrity", "overrides", "diagnostics"] },
  { id: "performance", label: "Performance", modes: ["workload"] },
];

export function groupReportModes(available = []) {
  const allowed = new Map(available.map(item => [item.value, item]));
  return REPORT_GROUPS.map(({id, label, modes}) => ({
    id, label, items: modes.flatMap(mode => allowed.has(mode) ? [allowed.get(mode)] : []),
  })).filter(group => group.items.length);
}

export const UNASSIGNED_POD = "__unassigned__";
const podKey = member => String(member?.pod_id || "");

export function auditPodOptions(members = [], pods = []) {
  const visible = new Set(members.map(podKey));
  const options = pods.filter(pod => visible.has(String(pod.id)))
    .map(pod => ({id: String(pod.id), label: pod.name}))
    .sort((a, b) => a.label.localeCompare(b.label));
  if (visible.has("")) options.push({id: UNASSIGNED_POD, label: "Unassigned"});
  return options;
}

export function auditMembersForPod(members = [], podId = "") {
  if (!podId) return members;
  return members.filter(member => podKey(member) === (podId === UNASSIGNED_POD ? "" : podId));
}

export function filterAuditRecords(rows = [], members = [], podId = "", personId = "") {
  // No pod selection preserves the exact existing result, including history
  // whose member may not be present in the current selectable staff directory.
  const allowed = podId ? new Set(auditMembersForPod(members, podId).map(member => String(member.id))) : null;
  return rows.filter(row => (!allowed || allowed.has(String(row.member_id))) &&
    (!personId || String(row.member_id) === String(personId)));
}

export function groupAuditActivity(rows = [], byTimezone = true) {
  if (!byTimezone) return [{key: "all", timezone: null, rows}];
  const grouped = new Map();
  for (const row of rows) {
    const zone = row.timezone_name || "";
    if (!grouped.has(zone)) grouped.set(zone, []);
    grouped.get(zone).push(row);
  }
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([zone, items]) => ({
      key: "tz:" + zone, timezone: zone || "Time zone not set", rows: items,
      people: new Set(items.map(row => row.member_id)).size,
    }));
}
