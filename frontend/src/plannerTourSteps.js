export function plannerTourSteps({karbonEnabled=false,studioEnabled=false,plannedView=false}={}) {
  return [
    {target:'.ww-week-tabs',title:'Plan your work',body:'Use This week and Next week to organise your workload. Today returns you to the current week.'},
    ...(!plannedView?[{target:'.ww-available .ww-lane-heading',title:'Available work',body:'Unplanned tasks appear here. Drag a task or work group into a working day, or select tasks and use the Move controls.'},{target:'.ww-calendar .ww-lane-heading',title:'Your working days',body:'Move unstarted work between eligible days. Work planned for today appears in your Dashboard To-Do. Moving work does not change its deadline.'}]:[]),
    {target:'.ww-week-tabs',title:'Planned and missed work',body:'Planned work shows outstanding dated tasks, including missed work. Reschedule outstanding tasks to an eligible day; past days cannot receive new work.'},
    {target:'.ww-search',title:'Find your tasks',body:'Search by client or task name. Expand a client or work group to see its individual tasks.'},
    {target:'[data-tour-new-task]',title:'Create a task',body:'New task opens the usual task form with Plan for later selected. Leave it selected to add the task to Available work.'},
    ...(studioEnabled?[{target:'[data-tour-studio-tab]',title:'Plan Studio',body:'Draft and refine plans from Claude or existing work. Your actual Planner is unchanged until you approve. '+(karbonEnabled?'The tour will visit Plan Studio after Karbon work.':'Next opens Plan Studio.') }]:[]),
    ...(karbonEnabled?[{target:'[data-tour-karbon-tab]',title:'Work from Karbon',body:'Next opens Karbon work and continues this tour with the actions you are authorised to use. No work will be changed.'}]:[]),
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
    {target:'[data-tour-studio-controls]',title:'Plan across weeks',body:'Use This week, Next week or the date arrows to choose a week. Show following week displays two weeks together. Tick Show weekends to include Saturday and Sunday. Hidden weekend work is flagged. Refresh retrieves the latest proposals.'},
    {target:'.mcp-day-list .mcp-day-head',title:'Refine your plan',body:'Expand clients and linked work to see their tasks. Drag eligible work into today or future days, or back to Available work. Drag near the top or bottom to scroll. Linked tasks move together; past days cannot receive work.'},
    {target:'[data-tour-studio-approve]',title:'Review and approve',body:'The count shows individual draft tasks and the number of proposals, including linked tasks. Select draft changes to approve or remove. Approval updates My work. Rescheduling moves the original tasks. If permitted, Close in Karbon immediately updates the status of genuinely completed work after a separate confirmation.'},
  ];
}

// Only visit sections that are available to the current employee.
export function tourPhases({karbonEnabled=false,studioEnabled=false}={}){
  return ['planner',...(karbonEnabled?['karbon']:[]),...(studioEnabled?['studio']:[])];
}
export function adjacentTourPhase(phases,phase,direction){
  const i=phases.indexOf(phase);
  return i<0?null:phases[i+direction]??null;
}
export const tourPhaseLabel=phase=>phase==='studio'?'Plan Studio':phase==='karbon'?'Karbon work':'Planner';
