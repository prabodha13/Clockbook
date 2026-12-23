const BASE = "/api";
const TOKEN_KEY = "clockbook-token";
const INSTANCE_KEY = "clockbook-instance-id";

export function getInstanceId() {
  let value = sessionStorage.getItem(INSTANCE_KEY);
  if (!value) {
    value = (globalThis.crypto?.randomUUID?.() || `cb_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    sessionStorage.setItem(INSTANCE_KEY, value);
  }
  return value;
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

async function request(path, options = {}, timeoutMs = 0) {
  const token = getToken();
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  headers["X-ClockBook-Instance"] = getInstanceId();

  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { ...options, headers, ...(controller ? { signal: controller.signal } : {}) });
  } catch (err) {
    if (err?.name === "AbortError" && timeoutMs > 0) {
      const timeoutError = new Error("Request timed out");
      timeoutError.code = "REQUEST_TIMEOUT";
      throw timeoutError;
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body.detail) message = body.detail;
    } catch (e) {
      // response had no JSON body, keep the generic message
    }
    if (res.status === 401 && token && getToken() === token) {
      // Recheck after reading the response: never clear a newer login/token.
      // An invalid or expired session is not in itself a device-trust revocation.
      // Preserve the 90-day credential across ordinary session loss (including
      // rolling deployments), but explicitly forget it on known account,
      // membership or browser-instance security failures.
      const forgetQuickSwitchDevice = [
        "Account no longer exists in this workspace",
        "Account no longer exists",
        "Session membership is no longer valid",
        "This ClockBook session is active in another browser instance",
      ].includes(message);
      clearToken();
      window.dispatchEvent(new CustomEvent("clockbook-session-revoked", {
        detail: { forgetQuickSwitchDevice },
      }));
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  getHolidayAnnouncements: () => request("/me/holiday-announcements", {cache:"no-store"}, 30000),
  getWorkSchedules: demo => request("/work-schedules?demo_admin="+Boolean(demo), {cache:"no-store"}),
  getCalamariHolidays: (member,year,demo,refresh) => request("/work-schedules/calamari-holidays?"+new URLSearchParams({member_id:member,year,demo_admin:Boolean(demo),refresh:Boolean(refresh)}), {cache:"no-store"}),
  saveWorkSchedules: (payload,demo) => request("/work-schedules?demo_admin="+Boolean(demo), {method:"POST",body:JSON.stringify(payload)}),
  getMcpProposalAccess: () => request("/mcp/proposals/available", {cache:"no-store"}, 8000),
  getPendingMcpProposals: (details=false) => request(`/mcp/proposals/pending?details=${details}`, {cache:"no-store"}, 12000),
  stageMcpPlan: payload => request("/mcp/proposals/plan", {method:"POST",body:JSON.stringify(payload)}, 45000),
  editMcpProposal: (id,payload) => request(`/mcp/proposals/${encodeURIComponent(id)}/draft`, {method:"POST",body:JSON.stringify(payload)}, 45000),
  getMcpTemplateSetup: (id,digest) => request(`/mcp/proposals/${encodeURIComponent(id)}/setup/context`, {method:"POST",body:JSON.stringify({digest}),cache:"no-store"}, 45000),
  completeMcpTemplateSetup: (id,payload) => request(`/mcp/proposals/${encodeURIComponent(id)}/setup/complete`, {method:"POST",body:JSON.stringify(payload)}, 45000),
  addMcpSetupBankAccount: (id,payload) => request(`/mcp/proposals/${encodeURIComponent(id)}/setup/bank-account`, {method:"POST",body:JSON.stringify(payload)}, 45000),
  getMcpProposal: id => request(`/mcp/proposals/${encodeURIComponent(id)}`, {cache:"no-store"}, 10000),
  approveMcpProposal: (id,payload) => request(`/mcp/proposals/${encodeURIComponent(id)}/approve`, {method:"POST",body:JSON.stringify(payload)}, 90000),
  getMcpEnrollment: () => request("/integrations/mcp/enrollment", {cache:"no-store"}, 8000),
  startMcpEnrollment: () => request("/integrations/mcp/enrollment/start", {method:"POST"}, 15000),
  getMcpPolicy: (workspace,demoAdmin=false) => request(`/integrations/mcp/policy/${encodeURIComponent(workspace)}${demoAdmin?"?demo_admin=true":""}`, {cache:"no-store"}, 8000),
  saveMcpPolicy: (workspace, payload,demoAdmin=false) => request(`/integrations/mcp/policy/${encodeURIComponent(workspace)}${demoAdmin?"?demo_admin=true":""}`, {method:"PUT",body:JSON.stringify(payload)}, 10000),
  returnKarbonPlannerWork: work_key => request("/integrations/karbon/planner-return", {method:"POST",body:JSON.stringify({work_key})}, 30000),
  retryKarbonClosure: work_key => request("/integrations/karbon/work-close-retry", {method:"POST",body:JSON.stringify({work_key,confirm_clear_secondary:true})}, 30000),
  changeKarbonStatus: payload => request("/integrations/karbon/work-status", {method:"POST",body:JSON.stringify(payload)}, 30000),
  getKarbonCloseCapability: id => request(`/integrations/karbon/task-close/${encodeURIComponent(id)}`, {cache:"no-store"}),
  closeKarbonTask: id => request(`/integrations/karbon/task-close/${encodeURIComponent(id)}`, {method:"POST",body:JSON.stringify({confirm_clear_secondary:true})}, 30000),
  getKarbonPlannerSettings: (demoAdmin=false) => request("/integrations/karbon/planner-settings" + (demoAdmin ? "?demo_admin=true" : ""), {cache:"no-store"}),
  saveKarbonPlannerSettings: (payload,demoAdmin=false) => request("/integrations/karbon/planner-settings" + (demoAdmin ? "?demo_admin=true" : ""), {method:"PUT",body:JSON.stringify(payload)}),
  getKarbonPlannerAvailability: () => request("/integrations/karbon/planner-availability", {cache:"no-store"}, 8000),
  linkKarbonPlannerClient: payload => request("/integrations/karbon/planner-client-link", {method:"POST",body:JSON.stringify(payload)}, 20000),
  getKarbonPlannerPreview: (refresh=false,compare=false) => request(`/integrations/karbon/planner-preview?refresh=${refresh?"true":"false"}&compare_statuses=${compare?"true":"false"}`, {cache:"no-store"}, 35000),
  getKarbonPlannerTaskContext: work_key => request("/integrations/karbon/planner-task-context", {method:"POST",body:JSON.stringify({work_key})}, 20000),
  importKarbonPlannerWork: payload => request("/integrations/karbon/planner-import", {method:"POST",body:JSON.stringify(payload)}, 25000),
  getPlanner: (includeWork = true) => request(includeWork ? "/planner" : "/planner?include_work=false", {cache:"no-store"}),
  getPlannerPresets: () => request('/planner/presets',{cache:'no-store'}),
  createPlannerPreset: payload => request('/planner/presets',{method:'POST',body:JSON.stringify(payload)}),
  editPlannerPreset: (id,version,payload) => request(`/planner/presets/${encodeURIComponent(id)}?version=${version}`,{method:'PUT',body:JSON.stringify(payload)}),
  archivePlannerPreset: (id,version,archived) => request(`/planner/presets/${encodeURIComponent(id)}?version=${version}&archived=${archived}`,{method:'PATCH'}),
  deletePlannerPreset: (id,version) => request(`/planner/presets/${encodeURIComponent(id)}?version=${version}`,{method:'DELETE'}),
  deletePlanner: (id,version,removeUnused=false) => request(`/planner/${encodeURIComponent(id)}?version=${version}&remove_unused=${removeUnused}`,{method:'DELETE'}),
  createPlannerBulk: plans => request('/planner/bulk',{method:'POST',body:JSON.stringify({plans})}),
  restartPlanner: (id,version,payload) => request(`/planner/${encodeURIComponent(id)}/restart?version=${version}`,{method:'POST',body:JSON.stringify(payload)}),
  duplicatePlanner: (id,version,payload) => request(`/planner/${encodeURIComponent(id)}/duplicate?version=${version}`,{method:'POST',body:JSON.stringify(payload)}),
  createPlanner: payload => request("/planner", {method:"POST",body:JSON.stringify(payload)}),
  editPlanner: (id,version,payload) => request(`/planner/${encodeURIComponent(id)}?version=${version}`, {method:"PUT",body:JSON.stringify(payload)}),
  changePlanner: (id,version,state) => request(`/planner/${encodeURIComponent(id)}?version=${version}&state=${encodeURIComponent(state)}`, {method:"PATCH"}),
  getTeamUtilisation: (demoAdmin = false) => request('/team/utilisation' + (demoAdmin ? '?demo_admin=true' : ''), {cache:'no-store'}, 90000),
  getMyUtilisation: () => request('/my-utilisation', {cache:'no-store'}, 90000),
  getPersonalUtilisationVisibility: id => request(`/activity-utilisation-visibility/${encodeURIComponent(id)}`, {cache:'no-store'}),
  setPersonalUtilisationVisibility: (id, enabled) => request(`/activity-utilisation-visibility/${encodeURIComponent(id)}`, {method:'PUT', body:JSON.stringify({enabled})}),
  getActivityUtilisation: (demoAdmin = false) => request('/activity-utilisation' + (demoAdmin ? '?demo_admin=true' : '')),
  saveActivityUtilisation: (id, percentage, effective_from, billable_percentage) => request(`/activity-utilisation/${encodeURIComponent(id)}`, {method:'PUT', body:JSON.stringify({percentage,effective_from,billable_percentage})}),
  deleteActivityUtilisation: (id, date) => request(`/activity-utilisation/${encodeURIComponent(id)}/${encodeURIComponent(date)}`, {method:'DELETE'}),
  getActivityTimeTrends: filters => request('/reports/activity-time-trends?'+new URLSearchParams(filters), {}, 120000),
  getSeasonalSettings: () => request("/seasonal/settings"),
  updateSeasonalSettings: (payload) => request("/seasonal/settings", { method: "PUT", body: JSON.stringify(payload) }),
  getBirthday: (memberId) => request(`/birthday/${encodeURIComponent(memberId)}`),
  saveBirthday: (memberId, payload) => request(`/birthday/${encodeURIComponent(memberId)}`, { method: "PUT", body: JSON.stringify(payload) }),
  acknowledgeBirthday: () => request("/birthday/acknowledge", { method: "POST" }),
  manageBirthdayWishes: () => request("/birthday-wishes/manage"),
  createBirthdayWish: (payload) => request("/birthday-wishes/manage", { method: "POST", body: JSON.stringify(payload) }),
  updateBirthdayWish: (id, payload) => request(`/birthday-wishes/manage/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }),
  getPerspectives: () => request("/perspectives"),
  managePerspectives: () => request("/perspectives/manage"),
  createPerspective: (payload) => request("/perspectives/manage", { method: "POST", body: JSON.stringify(payload) }),
  updatePerspective: (id, payload) => request(`/perspectives/manage/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }),
  getAuthStatus: () => request("/auth/status"),
  getServerTime: () => request("/time"),
  getGoogleConnectUrl: () => request("/auth/google/connect-url"),
  getPods: () => request("/pods"),
  getTeamLeaveToday: () => request("/team/leave-today"),
  getPlannerReminderAvailability: () => request("/planner/reminder-availability"),
  createPod: (name) => request("/pods", { method: "POST", body: JSON.stringify({ name }) }),
  deletePod: (id) => request(`/pods/${id}`, { method: "DELETE" }),
  updateMemberPod: (memberId, podId, expectedVersion) => request(`/members/${memberId}/pod`, { method: "PATCH", body: JSON.stringify({ pod_id: podId, expected_version: expectedVersion }) }),
  updateMemberTimezone: (memberId, timezoneName, expectedVersion) => request(`/members/${memberId}/timezone`, { method: "PATCH", body: JSON.stringify({ timezone_name: timezoneName, expected_version: expectedVersion }) }),
  setInitialTimezone: (timezoneName) => request("/auth/timezone", { method: "PATCH", body: JSON.stringify({ timezone_name: timezoneName }) }),
  updateMemberWorkArrangement: (memberId, workArrangement, expectedVersion) => request(`/members/${memberId}/work-arrangement`, { method: "PATCH", body: JSON.stringify({ work_arrangement: workArrangement, expected_version: expectedVersion }) }),
  updateMemberInsightsPermission: (memberId, enabled, expectedVersion) => request(`/members/${memberId}/insights-permission`, { method: "PATCH", body: JSON.stringify({ enabled, expected_version: expectedVersion }) }),
  updateMemberAdditionalPermissions: (memberId, permissions, expectedVersion) => request(`/members/${memberId}/additional-permissions`, { method: "PATCH", body: JSON.stringify({ permissions, expected_version: expectedVersion }) }),
  disconnectGoogleCalendar: () => request("/auth/google/disconnect", { method: "POST" }),
  connectSlack: (memberId, slackEmail) => request(`/members/${memberId}/slack`, { method: "PATCH", body: JSON.stringify({ slack_email: slackEmail }) }),
  disconnectSlack: (memberId) => request(`/members/${memberId}/slack/disconnect`, { method: "POST" }),
  testSlack: (memberId) => request(`/members/${memberId}/slack/test`, { method: "POST" }),
  updateNotificationChannel: (memberId, channel) => request(`/members/${memberId}/notification-channel`, { method: "PATCH", body: JSON.stringify({ channel }) }),
  scanCorruptedTasks: () => request("/admin/scan-corrupted-tasks"),
  repairTaskSegments: (taskId) => request(`/tasks/${taskId}/repair-segments`, { method: "POST" }),
  relayNotification: (text) => request("/notifications/relay", { method: "POST", body: JSON.stringify({ text }) }),
  getMeetingNow: () => request("/calendar/meeting-now"),
  getCalendarEvents: (start = null, end = null) => {
    const q = new URLSearchParams();
    if (start) q.set("start", start);
    if (end) q.set("end", end);
    return request(`/calendar/events${q.toString() ? `?${q.toString()}` : ""}`);
  },
  createCalendarEvent: (payload) => request("/calendar/events", { method: "POST", body: JSON.stringify(payload) }),
  updateCalendarEvent: (eventId, payload) => request(`/calendar/events/${eventId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteCalendarEvent: (eventId) => request(`/calendar/events/${eventId}`, { method: "DELETE" }),
  createQuickMeeting: (payload) => request("/calendar/quick-meeting", { method: "POST", body: JSON.stringify(payload) }),
  checkCalendarAvailability: (payload) => request("/calendar/availability", { method: "POST", body: JSON.stringify(payload) }),
  getSuggestedTasks: () => request("/calendar/suggested-tasks"),
  dismissSuggestedTask: (eventId) => request(`/calendar/suggested-tasks/${eventId}/dismiss`, { method: "POST" }),
  claimAccount: (payload) => request("/auth/claim", { method: "POST", body: JSON.stringify(payload) }),
  login: (email, password, takeover = false) => request("/auth/login", { method: "POST", body: JSON.stringify({ email, password, takeover: !!takeover, instance_id: getInstanceId() }) }),
  logout: () => request("/auth/logout", { method: "POST" }),
  getMe: () => request("/auth/me"),
  sendInstanceHeartbeat: () => request("/auth/instance-heartbeat", { method: "POST" }),
  checkKarbonPilotAvailability: () => request("/auth/karbon-pilot-availability", { cache: "no-store" }, 4000),
  checkKarbonPilotWork: (workKey) => request("/auth/karbon-pilot-work", { method: "POST", body: JSON.stringify({ work_key: workKey }), cache: "no-store" }, 9000),
  checkKarbonPilotTaskContext: (workKey) => request("/auth/karbon-pilot-task-context", { method: "POST", body: JSON.stringify({ work_key: workKey }), cache: "no-store" }, 9000),
  createKarbonPilotTasks: (workKey, tasks, mappingRevision) => request("/auth/karbon-pilot-create-tasks", { method: "POST", body: JSON.stringify({ work_key: workKey, tasks, ...(mappingRevision ? { mapping_revision: mappingRevision } : {}) }), cache: "no-store" }, 12000),
  getWorkspaces: () => request("/auth/workspaces"),
  switchWorkspace: (tenantId) => request(`/auth/switch-workspace/${tenantId}`, { method: "POST" }),
  getWorkspaceBranding: () => request("/workspace/branding"),
  updateWorkspaceBranding: (logoDataUrl) => request("/workspace/branding", { method: "PUT", body: JSON.stringify({ logo_data_url: logoDataUrl || null }) }),
  getPlatformTenants: () => request("/platform/tenants"),
  createPlatformTenant: (name, slug = "") => request("/platform/tenants", { method: "POST", body: JSON.stringify({ name, slug: slug || null }) }),
  getInvitation: (token) => request(`/invitations/${encodeURIComponent(token)}`),
  acceptInvitation: (token, password, name = null) => request(`/invitations/${encodeURIComponent(token)}/accept`, { method: "POST", body: JSON.stringify({ password, name: name || null }) }),
  getTenantInvitations: () => request("/tenant-invitations"),
  createTenantInvitation: (name, email, role = "member") => request("/tenant-invitations", { method: "POST", body: JSON.stringify({ name, email, role }) }),
  regenerateTenantInvitation: (invitationId) => request(`/tenant-invitations/${invitationId}/regenerate`, { method: "POST" }),
  revokeTenantInvitation: (invitationId) => request(`/tenant-invitations/${invitationId}`, { method: "DELETE" }),
  setStaffTourCompleted: (completed = true) => request("/auth/tour", { method: "PATCH", body: JSON.stringify({ completed: !!completed }) }),

  getMembers: () => request("/members"),
  createMember: (name, email, password) =>
    request("/members", { method: "POST", body: JSON.stringify({ name, email, password }) }),
  updateMemberRole: (memberId, role, expectedVersion) =>
    request(`/members/${memberId}/role`, { method: "PATCH", body: JSON.stringify({ role, expected_version: expectedVersion }) }),
  updateMemberCapacity: (memberId, weeklyCapacityHours, capacityEffectiveFrom = null, expectedVersion) =>
    request(`/members/${memberId}/capacity`, { method: "PATCH", body: JSON.stringify({ weekly_capacity_hours: weeklyCapacityHours, capacity_effective_from: capacityEffectiveFrom || null, expected_version: expectedVersion }) }),
  setMemberCredentials: (memberId, email, password) =>
    request(`/members/${memberId}/credentials`, { method: "PATCH", body: JSON.stringify({ email, password }) }),
  deleteMember: (memberId) => request(`/members/${memberId}`, { method: "DELETE" }),

  getClients: () => request("/clients"),
  setClientPod: (id, podId, expectedVersion) => request(`/clients/${id}/pod`, { method: "PATCH", body: JSON.stringify({ pod_id: podId || null, expected_version: expectedVersion }) }),
  getClientWorkload: (grouping, clientId, dateFrom, dateTo) => request(`/reports/client-workload?${new URLSearchParams({ grouping, client_id: clientId || "", date_from: dateFrom || "", date_to: dateTo || "" })}`),
  createClient: (name, code) => request("/clients", { method: "POST", body: JSON.stringify({ name, code }) }),
  importClients: (rows) => request("/clients/import", { method: "POST", body: JSON.stringify({ rows }) }),
  updateClient: (id, name, code, expectedVersion) => request(`/clients/${id}`, { method: "PATCH", body: JSON.stringify({ name, code, expected_version: expectedVersion }) }),
  mergeClients: (keepId, duplicateId) => request(`/clients/${keepId}/merge/${duplicateId}`, { method: "POST" }),
  deleteClient: (id) => request(`/clients/${id}`, { method: "DELETE" }),

  getBankAccounts: () => request("/bank-accounts"),
  createBankAccount: (clientId, name) =>
    request("/bank-accounts", { method: "POST", body: JSON.stringify({ client_id: clientId, name }) }),
  deleteBankAccount: (id) => request(`/bank-accounts/${id}`, { method: "DELETE" }),

  getRoles: () => request("/roles"),
  createRole: (name) => request("/roles", { method: "POST", body: JSON.stringify({ name }) }),
  deleteRole: (id) => request(`/roles/${id}`, { method: "DELETE" }),

  getTaskTypes: () => request("/task-types"),
  createTaskType: (name, isBillable = false) => request("/task-types", { method: "POST", body: JSON.stringify({ name, is_billable: !!isBillable }) }),
  updateTaskTypeBilling: (id, isBillable, expectedVersion) => request(`/task-types/${id}/billing`, { method: "PATCH", body: JSON.stringify({ is_billable: !!isBillable, expected_version: expectedVersion }) }),
  updateTaskTypePeriod: (id, periodTypes, periodRequired, expectedVersion) => request(`/task-types/${id}/period`, { method: "PATCH", body: JSON.stringify({ period_types: periodTypes, period_required: periodRequired, expected_version: expectedVersion }) }),
  deleteTaskType: (id) => request(`/task-types/${id}`, { method: "DELETE" }),

  getTrackedMetrics: () => request("/tracked-metrics"),
  createTrackedMetric: (name) => request("/tracked-metrics", { method: "POST", body: JSON.stringify({ name }) }),
  deleteTrackedMetric: (id) => request(`/tracked-metrics/${id}`, { method: "DELETE" }),

  getTemplates: () => request("/templates"),
  createTemplate: (field, name, category = "") => request("/templates", { method: "POST", body: JSON.stringify({ field, name, category: category || null }) }),
  updateTemplate: (id, field, name, category = "", expectedVersion) => request(`/templates/${id}`, { method: "PATCH", body: JSON.stringify({ field, name, category: category || null, expected_version: expectedVersion }) }),
  deleteTemplate: (id) => request(`/templates/${id}`, { method: "DELETE" }),
  addTemplateTask: (templateId, task) =>
    request(`/templates/${templateId}/tasks`, { method: "POST", body: JSON.stringify(task) }),
  updateTemplateTask: (templateId, taskId, task, expectedVersion) =>
    request(`/templates/${templateId}/tasks/${taskId}`, { method: "PUT", body: JSON.stringify({ ...task, expected_version: expectedVersion }) }),
  reorderTemplateTasks: (templateId, taskIds) =>
    request(`/templates/${templateId}/tasks-order`, { method: "PUT", body: JSON.stringify({ task_ids: taskIds }) }),
  deleteTemplateTask: (templateId, taskId) =>
    request(`/templates/${templateId}/tasks/${taskId}`, { method: "DELETE" }),

  getInsights: (memberId = "", dateFrom = "", dateTo = "", capacityPodId = "") => {
    const q = new URLSearchParams();
    if (memberId) q.set("member_id", memberId);
    if (dateFrom) q.set("date_from", dateFrom);
    if (dateTo) q.set("date_to", dateTo);
    if (capacityPodId) q.set("capacity_pod_id", capacityPodId);
    return request(`/insights${q.toString() ? `?${q.toString()}` : ""}`);
  },
  getInsightsClientWork: (memberId = "", view = "this_month", dateFrom = "", dateTo = "") => {
    const q = new URLSearchParams();
    if (memberId) q.set("member_id", memberId);
    if (view) q.set("view", view);
    if (dateFrom) q.set("date_from", dateFrom);
    if (dateTo) q.set("date_to", dateTo);
    return request(`/insights/client-work${q.toString() ? `?${q.toString()}` : ""}`);
  },
  getDelegationSuggestionExclusions: () => request("/insights/delegation-exclusions"),
  setDelegationSuggestionExclusions: (exclusions) => request("/insights/delegation-exclusions", { method: "PUT", body: JSON.stringify({ exclusions }) }),
  getLearningCategories: (includeArchived = false) => request(`/learning/categories${includeArchived ? "?include_archived=true" : ""}`),
  createLearningCategory: (name) => request("/learning/categories", { method: "POST", body: JSON.stringify({ name }) }),
  updateLearningCategory: (id, changes, expectedVersion) => request(`/learning/categories/${id}`, { method: "PATCH", body: JSON.stringify({ ...changes, expected_version: expectedVersion }) }),
  deleteLearningCategory: (id) => request(`/learning/categories/${id}`, { method: "DELETE" }),
  getLearningLibrary: (keyword = "", category = "", letter = "") => {
    const q = new URLSearchParams();
    if (keyword) q.set("keyword", keyword);
    if (category) q.set("category", category);
    if (letter) q.set("letter", letter);
    return request(`/learning/library${q.toString() ? `?${q.toString()}` : ""}`);
  },
  getLearningReport: (dateFrom = "", dateTo = "", personId = "", category = "", keyword = "") => {
    const q = new URLSearchParams();
    if (dateFrom) q.set("date_from", dateFrom);
    if (dateTo) q.set("date_to", dateTo);
    if (personId) q.set("person_id", personId);
    if (category) q.set("category", category);
    if (keyword) q.set("keyword", keyword);
    return request(`/learning/report${q.toString() ? `?${q.toString()}` : ""}`);
  },
  updateLearningReportCategory: (id, category) => request(`/learning/report/${id}/category`, { method: "PATCH", body: JSON.stringify({ category }) }),
  getWorkweekCalendar: week => request(`/workweek/calendar?week_start=${encodeURIComponent(week)}`, {cache:"no-store"}, 25000),
  getWorkweekPlanningCapacity: (week,busy,calendar_verified=true) => request("/workweek/planning-capacity", {method:"POST",body:JSON.stringify({week_start:week,busy,calendar_verified}),cache:"no-store"}, 90000),
  getWorkweekSummary: (ownerId, week) => request(`/workweek/summary?owner_id=${encodeURIComponent(ownerId)}&week_start=${encodeURIComponent(week)}`, {cache:"no-store"}, 15000),
  moveWorkweek: payload => request("/workweek", {method:"PATCH",body:JSON.stringify(payload)}),
  moveActiveWorkweekSlot: payload => request("/workweek/active-slot", {method:"PATCH",body:JSON.stringify(payload)}),
  getTasks: () => request("/tasks"),
  quickSwitchAction: (payload) => request("/quick-switch/action", { method: "POST", body: JSON.stringify(payload) }, 8000),
  getTasksForTimerReconcile: () => request("/tasks", {}, 6000),
  createTask: (task) => request("/tasks", { method: "POST", body: JSON.stringify(task) }),
  startTask: (id, startCount, startAt) => {
    const body = {};
    if (startCount != null) body.start_count = startCount;
    if (startAt) body.start_at = startAt;
    return request(`/tasks/${id}/start`, { method: "POST", body: JSON.stringify(body) });
  },
  startTaskInteractive: (id, startCount, startAt) => {
    const body = {};
    if (startCount != null) body.start_count = startCount;
    if (startAt) body.start_at = startAt;
    return request(`/tasks/${id}/start`, { method: "POST", body: JSON.stringify(body) }, 8000);
  },
  recoverTaskTime: (id, seconds, windowEndAt = null) =>
    request(`/tasks/${id}/recover-time`, { method: "POST", body: JSON.stringify({ seconds, ...(windowEndAt ? { window_end_at: windowEndAt } : {}) }) }),
  createHelpEvent: (colleagueId, direction, seconds, source, adjusted = false, context = "", inactivityEventId = null) =>
    request("/help-events", { method: "POST", body: JSON.stringify({ colleague_id: colleagueId, direction, seconds, source, adjusted, context, inactivity_event_id: inactivityEventId }) }),
  startAdHocMeeting: (colleagueId = null) =>
    request("/ad-hoc-meetings/start", { method: "POST", body: JSON.stringify({ colleague_id: colleagueId }) }),
  finishAdHocMeeting: (taskId, colleagueId, interaction, context) =>
    request(`/ad-hoc-meetings/${taskId}/finish`, { method: "POST", body: JSON.stringify({ colleague_id: colleagueId, interaction, context }) }),
  getHelpEventsSummary: () => request("/help-events/summary"),
  getHelpEventsDetail: () => request("/help-events/detail"),
  createInactivityEvent: (kind, startedAt, endedAt, taskId = null) =>
    request("/inactivity-events", { method: "POST", body: JSON.stringify({ kind, started_at: startedAt, ended_at: endedAt, task_id: taskId }) }),
  getInactivityAuditStatus: () => request("/inactivity-events/status"),
  getRecoveryNotificationPolicy: () => request("/recovery-notifications/policy", {cache:"no-store"}, 8000),
  getRecoveryNotificationSettings: () => request("/recovery-notifications/settings", {cache:"no-store"}, 8000),
  saveRecoveryNotificationSettings: (payload) => request("/recovery-notifications/settings", {method:"PUT",body:JSON.stringify(payload)}, 8000),
  getAuditActivitySummary: (dateFrom = "", dateTo = "") => { const q = new URLSearchParams(); if (dateFrom) q.set("date_from", dateFrom); if (dateTo) q.set("date_to", dateTo); return request(`/audit/activity-summary${q.toString() ? `?${q.toString()}` : ""}`); },
  getTimeIntegrityAudit: (filters = {}) => {
    const q = new URLSearchParams();
    const setMany = (key, values) => {
      const list = Array.isArray(values) ? values.filter(Boolean) : (values ? [values] : []);
      if (list.length) q.set(key, list.join(","));
    };
    if (filters.dateFrom) q.set("date_from", filters.dateFrom);
    if (filters.dateTo) q.set("date_to", filters.dateTo);
    setMany("member_id", filters.memberIds ?? filters.memberId);
    setMany("pod_id", filters.podIds ?? filters.podId);
    setMany("client_id", filters.clientIds ?? filters.clientId);
    setMany("entry_source", filters.entrySources ?? filters.entrySource);
    setMany("recorded_location", filters.recordedLocations);
    if (filters.onlyUnreconciled) q.set("only_unreconciled", "true");
    setMany("edited", filters.editedValues ?? (filters.edited && filters.edited !== "all" ? filters.edited : null));
    setMany("entry_timing", filters.entryTimings ?? (filters.entryTiming && filters.entryTiming !== "all" ? filters.entryTiming : null));
    return request(`/reports/time-integrity-audit${q.toString() ? `?${q.toString()}` : ""}`);
  },
  previewLockedTimeReconciliation: (memberId, workDate) => {
    const q = new URLSearchParams({ member_id: memberId, work_date: workDate });
    return request(`/reports/locked-time-reconciliation/preview?${q.toString()}`);
  },
  applyLockedTimeReconciliation: (memberId, workDate, previewToken, reason, selectedTaskIds) =>
    request("/reports/locked-time-reconciliation/apply", { method: "POST", body: JSON.stringify({
      member_id: memberId, work_date: workDate, preview_token: previewToken, reason, selected_task_ids: selectedTaskIds,
    }) }),
  sendPresenceHeartbeat: () => request("/audit/presence-heartbeat", { method: "POST" }),
  sendConnectionObservation: (event_type, details = {}) => request("/audit/connection-observation", { method: "POST", body: JSON.stringify({ event_type, details }) }),
  getConnectionDiagnostics: (dateFrom, dateTo, memberId = "") => {
    const q = new URLSearchParams();
    if (dateFrom) q.set("date_from", dateFrom);
    if (dateTo) q.set("date_to", dateTo);
    if (memberId) q.set("member_id", memberId);
    return request(`/reports/connection-diagnostics?${q.toString()}`);
  },
  sendTrackedTotalDiagnostic: (payload) => request("/audit/tracked-total-check", { method: "POST", body: JSON.stringify(payload) }),
  getKarbonReconciliation: (memberId, dateFrom, dateTo) => { const q = new URLSearchParams(); if (memberId) q.set("member_id", memberId); if (dateFrom) q.set("date_from", dateFrom); if (dateTo) q.set("date_to", dateTo); return request(`/karbon/reconciliation?${q.toString()}`); },
  saveKarbonReconciliationNote: (memberId, date, note) => request("/karbon/reconciliation/note", { method: "PUT", body: JSON.stringify({ member_id: memberId, date, note }) }),
  getIntegrationStatus: () => request("/integrations/status", {cache:"no-store"}, 8000),
  getKarbonIntegration: () => request("/integrations/karbon"),
  getKarbonWorkTypes: (refresh = false) => request(`/integrations/karbon/work-types?refresh=${refresh}`, { cache: "no-store" }),
  getKarbonWorkTypeRules: () => request("/integrations/karbon/work-type-rules", { cache: "no-store" }),
  saveKarbonWorkTypeRules: (rules, revision) => request("/integrations/karbon/work-type-rules", { method: "PUT", body: JSON.stringify({ rules, revision }), cache: "no-store" }),
  saveKarbonIntegration: (applicationId, accessKey, expectedVersion = null) => request("/integrations/karbon", { method: "PUT", body: JSON.stringify({ application_id: applicationId, access_key: accessKey, expected_version: expectedVersion }) }),
  testKarbonIntegration: () => request("/integrations/karbon/test", { method: "POST" }),
  disconnectKarbonIntegration: (expectedVersion = null) => request(`/integrations/karbon${expectedVersion == null ? "" : `?expected_version=${encodeURIComponent(expectedVersion)}`}`, { method: "DELETE" }),
  getCalamariIntegration: () => request("/integrations/calamari"),
  saveCalamariIntegration: (tenant, apiKey, expectedVersion = null) => request("/integrations/calamari", { method: "PUT", body: JSON.stringify({ tenant, api_key: apiKey, expected_version: expectedVersion }) }),
  testCalamariIntegration: () => request("/integrations/calamari/test", { method: "POST" }),
  disconnectCalamariIntegration: (expectedVersion = null) => request(`/integrations/calamari${expectedVersion == null ? "" : `?expected_version=${encodeURIComponent(expectedVersion)}`}`, { method: "DELETE" }),
  setInactivityAuditStatus: (enabled) => request("/inactivity-events/status", { method: "PUT", body: JSON.stringify({ enabled }) }),
  getInactivityEvents: (dateFrom = "", dateTo = "") => {
    const params = new URLSearchParams();
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    const qs = params.toString();
    return request(`/inactivity-events${qs ? `?${qs}` : ""}`);
  },
  sendHeartbeat: (id) => request(`/tasks/${id}/heartbeat`, { method: "POST" }),
  pauseTask: (id, endAt) => request(`/tasks/${id}/pause`, { method: "POST", body: JSON.stringify(endAt ? { end_at: endAt } : {}) }),
  pauseTaskForInactivity: (id, endAt, expectedSegmentStart) => request(`/tasks/${id}/pause`, { method: "POST", body: JSON.stringify({ end_at: endAt, expected_segment_start: expectedSegmentStart }) }, 8000),
  pauseTaskInteractive: (id, endAt) => request(`/tasks/${id}/pause`, { method: "POST", body: JSON.stringify(endAt ? { end_at: endAt } : {}) }, 8000),
  resetTask: (id) => request(`/tasks/${id}/reset`, { method: "POST" }),
  getExportOptions: () => request("/export/options"),
  getExportRows: (clientId, pushed, dateFrom, dateTo, submittedBy, podId) =>
    request(`/export?${exportQueryParams(clientId, pushed, dateFrom, dateTo, submittedBy, podId)}`),
  submitTask: (id, note, endCount, adjustedSeconds, role, taskType, clientId, period, learning = null, reductionWorkDate = null, continueWork = false) =>
    request(`/tasks/${id}/${continueWork ? "submit-continue" : "submit"}`, {
      method: "POST",
      body: JSON.stringify({
        note, client_id: clientId || null, end_count: endCount != null ? endCount : null,
        adjusted_seconds: adjustedSeconds != null ? adjustedSeconds : null,
        reduction_work_date: reductionWorkDate || null,
        role: role != null ? role : null, task_type: taskType != null ? taskType : null,
        period_type: period?.type || null, period_year: period?.year || null, period_number: period?.number || null,
        period_start: period?.start || null, period_end: period?.end || null,
        learning_category: learning?.category || null, learning_topic: learning?.topic || null,
        what_i_learned: learning?.whatILearned || null,
        tdm_references: learning?.tdmReferences || [], article_references: learning?.articleReferences || [],
      }),
    }),
  editTask: (id, payload) => request(`/tasks/${id}/edit`, { method: "PATCH", body: JSON.stringify(payload) }),
  correctTaskClient: (id, clientId, expectedClientId) =>
    request(`/tasks/${id}/client`, { method: "PATCH", body: JSON.stringify({ client_id: clientId, expected_client_id: expectedClientId }) }),
  reassignTask: (id, ownerId) =>
    request(`/tasks/${id}/reassign`, { method: "PATCH", body: JSON.stringify({ owner_id: ownerId }) }),
  togglePushed: (id) => request(`/tasks/${id}/toggle-pushed`, { method: "PATCH" }),
  updateSubmittedTaskPeriod: (id, period) => request(`/tasks/${id}/period`, { method: "PATCH", body: JSON.stringify(period) }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: "DELETE" }),
};

function exportQueryParams(clientId, pushed, dateFrom, dateTo, submittedBy, podId) {
  const params = new URLSearchParams({ client_id: clientId, pushed });
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  if (submittedBy) params.set("submitted_by", submittedBy);
  if (podId && podId !== "all") params.set("pod_id", podId);
  return params.toString();
}

export function exportCsvUrl(clientId, pushed, dateFrom, dateTo, submittedBy, podId) {
  return `${BASE}/export.csv?${exportQueryParams(clientId, pushed, dateFrom, dateTo, submittedBy, podId)}`;
}

// Export now requires a login, and a plain browser navigation cannot carry the
// Authorization header, so the CSV is fetched here and turned into a real download
// instead of just pointing the browser at the URL.
export async function downloadCsvFile(clientId, pushed, dateFrom, dateTo, filename, submittedBy, podId) {
  const token = getToken();
  const res = await fetch(exportCsvUrl(clientId, pushed, dateFrom, dateTo, submittedBy, podId), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function fetchCsvText(clientId, pushed, dateFrom, dateTo, submittedBy, podId) {
  const token = getToken();
  const res = await fetch(exportCsvUrl(clientId, pushed, dateFrom, dateTo, submittedBy, podId), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.text();
}
