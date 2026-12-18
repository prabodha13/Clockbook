export function plannerTourSteps({karbonEnabled=false,studioEnabled=false,plannedView=false}={}) {
  return [
    {target:'.ww-week-nav',title:'Plan your work',body:'Use the arrows or open the date range to choose This week or Next week. Today returns you to the current week. The same controls stay in place in Work Radar.'},
    ...(!plannedView?[{target:'.ww-available .ww-lane-heading',title:'Available work',body:'Unplanned tasks appear here. Drag tasks or groups into a day, or select them and use the Move controls. Collapse this panel for more room, and expand it whenever needed.'},{target:'[data-tour-calendar-switch]',title:'Calendar and Board',body:'Click an empty time slot to create a task directly, or drag Available work onto the calendar to choose its start time, estimate and reminder before saving. Dragging an already scheduled task moves it directly. No time stays visible above the hours for date-only work. The calendar shows all 24 hours by default and opens at 08:00 in the selected employee’s time zone. Open the Calendar dropdown for Board, weekends or to turn off Full day. Task colours show the configured task-type categories. Each date heading shows recorded time separately from estimated work. Click a task once to select it and Start from the toolbar, or double-click to edit its start time and hours/minutes estimate. Today’s selected task can be started from the toolbar; future tasks show their recorded time with Start disabled. Switching from another running task requires confirmation, and the central timer takes over once started. Connected Google Calendar busy times are read-only and trigger an overlap warning when you plan timed work.'}]:[]),
    {target:'[data-tour-radar-tab]',title:'Work Radar',body:'Work Radar shows all outstanding scheduled tasks, not just this week. Its deadline groups help you see what needs attention first. We will visit it next.'},
    {target:'.ww-search',title:'Find your tasks',body:'Search by client or task name. Expand a client or work group to see its individual tasks.'},
    {target:'[data-tour-new-task]',title:'Create a task',body:'Click a slot to create work on that date. Start time and estimate are optional; choose Remind me for a timed task. Open your own task planned for today to start it using the normal timer. New task still offers Plan for later.'},
    ...(studioEnabled?[{target:'[data-tour-studio-tab]',title:'Plan Studio',body:'Draft and refine plans from Claude or existing work. Your actual Planner is unchanged until you approve. The tour will visit Plan Studio after Work Radar and any available Karbon section.' }]:[]),
    ...(karbonEnabled?[{target:'[data-tour-karbon-tab]',title:'Work from Karbon',body:'After Work Radar, the tour visits your Karbon work and explains the actions you are authorised to use. No work will be changed.'}]:[]),
  ];
}
export function radarTourSteps(){
  return [
    {target:'[data-tour-radar-heading]',title:'All your scheduled work',body:'Work Radar includes every unstarted task with a planning date, even in future weeks or months. Work without a planning date is still in Available work, and ungenerated automation occurrences are not shown.'},
    {target:'[data-tour-radar-list]',title:'Prioritise by deadline',body:'Expand Overdue, Due today, Due this week, Due next week, Due later or No deadline when they contain work. Client and linked-task groups stay together. The planned date is separate from the deadline and remains visible.'},
    {target:'[data-tour-radar-move]',title:'Bring work forward or reschedule',body:'Select tasks to move them to today, another eligible date or Available work. These changes apply immediately without changing deadlines. To review a draft plan before applying changes, use Plan Studio if available.'},
  ];
}

export function karbonTourSteps({allowStatus=false,allowClose=false}={}) {
  return [
    {target:'.kw-header',title:'Your assigned Karbon work',body:'Search by client or task. Sync now retrieves updated work from Karbon when you need it.'},
    {target:'.kw-status',title:'Find priority work',body:'Use the status cards and filters to narrow your work. Overdue items are highlighted in red.'},
    {target:'.kw-filter-row',title:'Narrow your list',body:'Filter by deadline, work type or start date. Clear filters to see the full list again.'},
    {target:'.kw-planning-controls',title:'Plan selected work',body:'Select up to 10 work items, choose Available work or a date, then select Plan selected work.'},
    {target:'.kw-planning-controls',title:'Templates and periods',body:'During import, choose the template tasks you need. Mandatory mappings apply automatically. Select bank accounts when required; use Select later for periods that can be entered at completion.'},
    {target:'.kw-secondary-toolbar',title:'Return work if needed',body:'Include imported or linked work to find previously imported items. Return to Karbon removes the entire imported group only if its tasks have no protected activity or recorded time. You can also return eligible groups directly from Planner.'},
    ...(allowStatus?[{target:'.kw-action-mode',title:'Update Karbon status',body:'Use individual status dropdowns or Bulk status / close to update selected items. Bulk updates offer statuses shared by all selected work types; review the confirmation before applying.'}]:[]),
    ...(allowClose?[{target:'.kw-header',title:'Complete Karbon work',body:'Where available, Submit & Close completes linked Karbon work subject to its completion requirements. Complete required tasks and enter required periods first.'}]:[]),
  ];
}


export function studioTourSteps(){
  return [
    {target:'[data-tour-studio-heading]',title:'Your draft planning workspace',body:'Plan Studio collects pending proposals from Claude automatically. You can also draft your own changes using existing work. Nothing is applied until you approve.'},
    {target:'[data-tour-studio-controls]',title:'Plan across weeks',body:'Use the date dropdown or arrows to choose a week, or Today to return to this week. Open Display to show the following week or weekends. Hidden weekend work is flagged. Refresh retrieves the latest proposals.'},
    {target:'.mcp-day-list .mcp-day-head',title:'Refine your plan',body:'Expand clients and linked work to see their tasks. Drag eligible work into today or future days, or back to Available work. Drag near the top or bottom to scroll. Linked tasks move together; past days cannot receive work.'},
    {target:'[data-tour-studio-approve]',title:'Review and approve',body:'The count shows individual draft tasks and the number of proposals, including linked tasks. If work needs template setup, choose Configure work to select an allowed template, its tasks and existing bank accounts. Add a missing bank account yourself if needed; Claude cannot create these records. Select configured draft changes to approve or remove. Approval updates My work. Rescheduling moves the original tasks. If permitted, Close in Karbon immediately updates the status of genuinely completed work after a separate confirmation.'},
  ];
}

// Only visit sections that are available to the current employee.
export function tourPhases({karbonEnabled=false,studioEnabled=false}={}){
  return ['planner','radar',...(karbonEnabled?['karbon']:[]),...(studioEnabled?['studio']:[])];
}
export function adjacentTourPhase(phases,phase,direction){
  const i=phases.indexOf(phase);
  return i<0?null:phases[i+direction]??null;
}
export const tourPhaseLabel=phase=>phase==='studio'?'Plan Studio':phase==='karbon'?'Karbon work':phase==='radar'?'Work Radar':'Planner';
