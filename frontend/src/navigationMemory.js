// Only keep navigation preferences, never task data, credentials or unsaved forms.
// One record per browser tab, bound to the authenticated member and workspace.
const KEY = 'clockbook.navigation.v1';
const COMMON = ['dashboard', 'workweek', 'templates', 'clients', 'calendar', 'insights', 'export', 'learning', 'staff'];
const PAGES = [...COMMON, 'planner', 'settings', 'reports', 'reconcile', 'work-schedules'];
const TABS = ['week', 'planned', 'karbon', 'studio'];

export function navigationScope(member, workspaceId) {
  const tenant = member?.tenant_id || workspaceId;
  return member?.id && tenant ? JSON.stringify([tenant, member.id]) : '';
}

export function allowedNavigationPage(page, {isAdmin=false, alwaysShowSettings=false, canViewReports=false, canManageWorkSchedules=false, karbonConnected=false}={}) {
  return COMMON.includes(page) ||
    (page === 'planner' && isAdmin) ||
    (page === 'work-schedules' && isAdmin && canManageWorkSchedules) ||
    (page === 'settings' && (isAdmin || alwaysShowSettings)) ||
    (page === 'reports' && canViewReports) ||
    (page === 'reconcile' && karbonConnected);
}

export function allowedPlannerTab(tab, {karbonEnabled=false, mcpProposalsAvailable=false}={}) {
  return tab === 'planned' || (tab === 'karbon' && karbonEnabled) || (tab === 'studio' && mcpProposalsAvailable) ? tab : 'week';
}

function safeDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const date = new Date(day + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day ? day : undefined;
}

export function sanitizeNavigation(value) {
  const v = value && typeof value === 'object' ? value : {};
  return {
    page: PAGES.includes(v.page) ? v.page : 'dashboard',
    // Remember only the employee's personal dashboard focus while Dashboard is active.
    // Fresh logins and workspace changes already clear this session record.
    dashboardView: v.page === 'dashboard' && v.dashboardView === 'my-tasks' ? 'my-tasks' : 'mine',
    // Restore temporary Planner navigation only while Planner is active.
    // Leaving that section clears its week and tab; display preferences remain.
    // The weekly Planner derives the current week from the employee's timezone.
    plannerTab: v.page === 'workweek' && TABS.includes(v.plannerTab) ? v.plannerTab : 'week',
    plannerWeek: v.page === 'workweek' ? safeDay(v.plannerWeek) : undefined,
    // New sessions start compact. An explicitly expanded sidebar stays expanded.
    sidebarCollapsed: v.sidebarCollapsed !== false,
    plannerWeekends: v.plannerWeekends === true,
    plannerView: v.plannerView === "board" ? "board" : "calendar",
    plannerBacklogCollapsed: v.plannerBacklogCollapsed === true,
    // Older records have no full-day preference, so they get the new default.
    plannerFullDay: v.plannerFullDay !== false,
    studioWeek: safeDay(v.studioWeek),
    studioWeekends: v.studioWeekends === true,
    studioFollowing: v.studioFollowing === true,
    mappingsOpen: v.mappingsOpen === true,
  };
}

export function readNavigation(scope, storage) {
  try {
    const record = JSON.parse((storage ?? window.sessionStorage).getItem(KEY) || 'null');
    if (scope && record?.scope === scope) return sanitizeNavigation(record);
  } catch (_) {}
  return sanitizeNavigation(null);
}

export function saveNavigation(scope, patch, storage) {
  if (!scope) return;
  try {
    const target = storage ?? window.sessionStorage;
    target.setItem(KEY, JSON.stringify({scope, ...sanitizeNavigation({...readNavigation(scope, target), ...patch})}));
  } catch (_) {}
}

export function clearNavigation(storage) {
  try { (storage ?? window.sessionStorage).removeItem(KEY); } catch (_) {}
}
