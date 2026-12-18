// One short, actionable guide per section. Permissions control which
// sections and privileged actions are included, not just their visibility.
export function plannerTourSteps({calendarView=true}={}) {
  return [
    {target:'.ww-week-nav',title:'Choose your week',body:'Navigate with the arrows or date range. Today returns to the current week. Past days are locked.'},
    {target:'.ww-available .ww-lane-heading',title:'Available work',body:'Unplanned work appears here. Drag unstarted tasks back here (even when collapsed), then schedule them in any future week. Their estimates and deadlines are kept.'},
    {target:'[data-tour-calendar-switch]',title:'Create and schedule work',body:calendarView?'Click a time slot or Add task to create work. Drop Available work into a slot to set its time, estimate and reminder. Drag scheduled tasks to move them or double-click and choose Move to Available work. Resize to change the estimate. The dropdown includes Board, weekends and Full day.':'Use Add task in a day or drag Available work into it. Select tasks to move them together. Switch to Calendar to arrange individual times and estimates.'},
    {target:calendarView?'.ww-time-calendar':'.ww-calendar',title:'Start and track work',body:calendarView?'Click a task to show its clock and Start (today only). Double-click to edit the schedule. Start switches the shared timer automatically. Started work stays visible and can only move to a time on the same date. Day headings separate recorded and planned hours; Google Calendar busy times warn of conflicts.':'Expand a task planned for today to start the shared timer. Use Calendar for recorded and estimated daily hours and Google Calendar busy times.'},
  ];
}
export function radarTourSteps(){
  return [
    {target:'[data-tour-radar-heading]',title:'Prioritise by deadline',body:'Work Radar shows all scheduled, unstarted work, grouped by deadline rather than week. Expand groups to see planned dates and overdue tasks.'},
    {target:'[data-tour-radar-move]',title:'Reschedule work',body:'Select tasks to move them to today, another date or Available work. Changes apply immediately without changing deadlines. Use Plan Studio to draft changes first.'},
  ];
}

export function karbonTourSteps({allowStatus=false,allowClose=false}={}) {
  return [
    {target:'.kw-header',title:'Find your Karbon work',body:'Sync now to retrieve updated work. Use search, status cards and deadline filters to find what needs attention.'},
    {target:'.kw-planning-controls',title:'Plan from Karbon',body:'Select up to 10 work items and choose a date or Available work. Follow required template mappings, choose tasks and bank accounts if needed, and select periods when required.'},
    {target:'.kw-secondary-toolbar',title:'Return unstarted work',body:'Find imported work and use Return to Karbon only when the full linked group has no protected activity or recorded time.'},
    ...(allowStatus?[{target:'.kw-action-mode',title:'Update Karbon status',body:'Change individual statuses or make a bulk update. Review the confirmation before applying shared status changes.'}]:[]),
    ...(allowClose?[{target:'.kw-header',title:'Complete Karbon work',body:'Submit & close can complete linked work when its required tasks and periods are complete.'}]:[]),
  ];
}

export function studioTourSteps(){
  return [
    {target:'[data-tour-studio-heading]',title:'Draft your plan',body:'Review pending proposals from Claude or draft changes yourself. Nothing is applied to Planner until you approve.'},
    {target:'.mcp-day-list .mcp-day-head',title:'Arrange proposed work',body:'Drag proposed work to eligible dates or back to Available work. Linked tasks move together and past days stay locked. Open Display to show the following week or weekends.'},
    {target:'[data-tour-studio-approve]',title:'Review and approve',body:'Check individual tasks and linked groups. Choose required templates and bank accounts before approval. Add missing bank accounts yourself; Claude cannot create these records. Remove unwanted drafts, then approve selected changes. Return to My week to see applied work.'},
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
