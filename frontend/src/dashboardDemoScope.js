// Demo mode changes the displayed role, not the authenticated API privileges.
// Apply the same owner/pod and submitted-history rules as /api/tasks BEFORE
// the Dashboard computes lists, summaries, searches or timer counts.
export function dashboardDemoScope(tasks, members, currentUser, demoAdmin) {
  if (!demoAdmin || currentUser?.role !== "admin") return {tasks, members};
  const pod = currentUser.pod_id;
  const canSeePrivileged = currentUser.additional_permissions?.includes("manage_super_admins") === true;
  const scopedMembers = members.filter(member => {
    if (member.id === currentUser.id) return true;
    if (member.role === "super_admin") return canSeePrivileged;
    return !pod || member.pod_id === pod;
  }).map(member => member.id === currentUser.id ? currentUser : member);
  const owners = new Set(scopedMembers.map(member => member.id));
  owners.add(currentUser.id);
  const scopedTasks = tasks.filter(task =>
    owners.has(task.owner_id) &&
    (!pod || task.status !== "submitted" || task.submitted_pod_id === pod)
  );
  return {tasks: scopedTasks, members: scopedMembers};
}

// Return a member only when the focused selection is still valid in the
// active workspace/role scope and the existing authorised selector.
export function resolveFocusedDashboardMember({focusTasks, canPickFocusedMember, scope, choice, pickableMembers}) {
  if (!focusTasks || !canPickFocusedMember || !choice || choice.scope !== scope) return null;
  return pickableMembers.find(member => member.id === choice.memberId) || null;
}
