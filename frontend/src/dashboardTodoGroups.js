// Presentation-only grouping: never infer a Planner relationship from a name,
// template, period or bank account. Only use existing work-item/task links.
export const clientGroupKey = task => JSON.stringify(['client', task.client_id || '', task.client_id ? '' : task.client_name || '']);
export const workGroupKey = (clientKey, workId) => JSON.stringify(['work', clientKey, workId]);

export function indexQueuedPlannerWork(workItems, queuedIds, permittedOwners = null) {
  const ids = new Set(queuedIds);
  const owners = permittedOwners === null ? null : new Set(permittedOwners);
  const index = new Map();
  for (const work of workItems || []) {
    if (!work?.id || !work.client_id) continue;
    const links = (work.tasks || []).filter(link => !owners || owners.has(link.owner_id)).map(link => ({id: link.task_id, ownerId: link.owner_id, status: link.status}));
    const parent = {id: work.id, clientId: work.client_id, name: work.name, dueDate: work.due_date, releaseDate: work.planned_date, periodStart: work.period_start, periodEnd: work.period_end, karbonWorkKey: work.source === 'karbon' ? work.karbon_work_key : null, links};
    for (const link of links) {
      if (!ids.has(link.id) || link.status === 'removed') continue;
      // An ambiguous association is safer left ungrouped than guessed.
      if (index.has(link.id) && index.get(link.id)?.id !== work.id) {
        index.set(link.id, null);
      } else if (!index.has(link.id)) {
        index.set(link.id, parent);
      }
    }
  }
  return index;
}

export function groupQueuedTasks(tasks, workIndex, clientLabel = task => task.client_name) {
  const clients = new Map();
  for (const task of tasks) {
    const key = clientGroupKey(task);
    if (!clients.has(key)) clients.set(key, {key, name: clientLabel(task) || 'Unassigned client', items: [], work: [], independent: [], workById: new Map()});
    const group = clients.get(key);
    group.items.push(task);
    const parent = workIndex.get(task.id);
    // Client correction must never place a task under its former client's work.
    if (!parent || parent.clientId !== task.client_id) {
      group.independent.push(task);
      continue;
    }
    if (!group.workById.has(parent.id)) {
      const child = {...parent, key: workGroupKey(key, parent.id), items: []};
      group.workById.set(parent.id, child);
      group.work.push(child);
    }
    group.workById.get(parent.id).items.push(task);
  }
  return [...clients.values()].map(({workById, ...group}) => group);
}

// Use the same completed/total convention as Planner, but limit the count to
// the current dashboard's permitted staff. Live task statuses override the read snapshot.
export function queueWorkProgress(work, liveTasks, permittedOwners) {
  const owners = new Set(permittedOwners);
  let completed = 0, total = 0;
  for (const link of work.links || []) {
    const live = liveTasks.get(link.id);
    if (!owners.has(live ? live.owner_id : link.ownerId)) continue;
    if (live && live.client_id !== work.clientId) continue;
    total++;
    if ((live ? live.status : link.status) === 'submitted') completed++;
  }
  return {completed, total};
}

export function readQueueExpansion(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([,v]) => typeof v === 'boolean').slice(-2000));
  } catch (_) { return {}; }
}

export function saveQueueExpansion(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(value).slice(-2000)))); } catch (_) { /* browser storage is optional */ }
}

// Collapsing a group must never hide a running timer in In Progress.
// Keep the original task objects so all existing actions receive the same data.
export function collapsedGroupTasks(tasks, inProgressMode = false) {
  return inProgressMode ? tasks.filter(task => task.status === 'running') : [];
}

// Match every partial keyword across the visible task and its authorised parent.
export function matchesDashboardSearch(task, query, parent, extraLabels = []) {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const parentName = parent && parent.clientId === task.client_id ? parent.name : '';
  const fields = [task.client_name, task.name, task.source_template_name, task.bank_account_name, parentName, ...extraLabels]
    .map(value => String(value || '').toLowerCase());
  return terms.every(term => fields.some(field => field.includes(term)));
}
