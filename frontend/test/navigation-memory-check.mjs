import assert from 'node:assert/strict';
import {mondayOf} from '../src/workweekDates.js';
import {navigationScope, allowedNavigationPage, allowedPlannerTab, readNavigation, saveNavigation, clearNavigation} from '../src/navigationMemory.js';
const map = new Map();
const storage = {getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k)};
const scope=navigationScope({id:'member1',tenant_id:'tenant1'}, 'tenant1');
const other=navigationScope({id:'member1',tenant_id:'tenant2'}, 'tenant2');
const otherUser=navigationScope({id:'member2',tenant_id:'tenant1'}, 'tenant1');
assert.equal(readNavigation(scope,storage).page,'dashboard');
// Personal dashboard focus survives refresh in the same authenticated tab only.
assert.equal(readNavigation(scope,storage).dashboardView,'mine');
saveNavigation(scope,{page:'dashboard',dashboardView:'my-tasks'},storage);
assert.equal(readNavigation(scope,storage).dashboardView,'my-tasks');
assert.equal(readNavigation(other,storage).dashboardView,'mine');
assert.equal(readNavigation(otherUser,storage).dashboardView,'mine');
saveNavigation(scope,{dashboardView:'team'},storage);
assert.equal(readNavigation(scope,storage).dashboardView,'mine');
saveNavigation(scope,{dashboardView:'my-tasks'},storage);
saveNavigation(scope,{page:'clients'},storage);
saveNavigation(scope,{page:'dashboard'},storage);
assert.equal(readNavigation(scope,storage).dashboardView,'mine');
saveNavigation(scope,{dashboardView:'my-tasks'},storage);
clearNavigation(storage);
assert.equal(readNavigation(scope,storage).dashboardView,'mine');

assert.equal(readNavigation(scope,storage).plannerFullDay,true);
assert.equal(readNavigation(scope,storage).sidebarCollapsed,true);
saveNavigation(scope,{page:'workweek',plannerTab:'studio',plannerWeek:'2026-12-21',plannerWeekends:true,plannerView:'board',plannerBacklogCollapsed:true,plannerFullDay:false,sidebarCollapsed:true},storage);
saveNavigation(scope,{studioWeek:'2026-12-28',studioFollowing:true,studioWeekends:true,mappingsOpen:true},storage);
const restored=readNavigation(scope,storage);
assert.equal(restored.page,'workweek');
assert.equal(restored.plannerTab,'studio');
assert.equal(restored.plannerWeek,'2026-12-21');
assert.equal(restored.plannerWeekends,true);
assert.equal(restored.plannerView,'board');
assert.equal(restored.sidebarCollapsed,true);
assert.equal(restored.plannerBacklogCollapsed,true);
assert.equal(restored.plannerFullDay,false);
assert.equal(restored.studioWeek,'2026-12-28');
assert.equal(restored.studioFollowing,true);
assert.equal(restored.studioWeekends,true);
assert.equal(restored.mappingsOpen,true);

// Refresh and tab switches retain the selected week while Planner is active.
const today='2026-12-18';
const currentWeek=day=>mondayOf(day || today);
for (const tab of ['week','studio','karbon','planned']) {
  saveNavigation(scope,{page:'workweek',plannerTab:tab,plannerWeek:'2026-12-21'},storage);
  assert.equal(readNavigation(scope,storage).plannerTab,tab);
  assert.equal(readNavigation(scope,storage).plannerWeek,'2026-12-21');
  saveNavigation(scope,{plannerTab:'week'},storage);
  assert.equal(readNavigation(scope,storage).plannerWeek,'2026-12-21');
  for (const page of ['dashboard','clients','settings','planner','work-schedules']) {
    saveNavigation(scope,{page:'workweek',plannerTab:tab,plannerWeek:'2026-12-21'},storage);
    saveNavigation(scope,{page},storage);
    assert.equal(readNavigation(scope,storage).plannerTab,'week');
    assert.equal(readNavigation(scope,storage).plannerWeek,undefined);
    assert.equal(readNavigation(scope,storage).studioWeek,'2026-12-28');
    assert.equal(readNavigation(scope,storage).plannerWeekends,true);
    assert.equal(readNavigation(scope,storage).plannerView,'board');
    assert.equal(readNavigation(scope,storage).sidebarCollapsed,true);
    assert.equal(readNavigation(scope,storage).plannerBacklogCollapsed,true);
    assert.equal(readNavigation(scope,storage).mappingsOpen,true);
    assert.equal(readNavigation(scope,storage).plannerFullDay,false);
    // Return to the current week rather than an old date.
    saveNavigation(scope,{page:'workweek'},storage);
    assert.equal(readNavigation(scope,storage).plannerTab,'week');
    assert.equal(currentWeek(readNavigation(scope,storage).plannerWeek),'2026-12-14');
  }
}
// The only way to expand is the manual toggle; subsequent navigation preserves it.
saveNavigation(scope,{sidebarCollapsed:false},storage);
for (const page of ['clients','dashboard','workweek']) {
  saveNavigation(scope,{page},storage);
  assert.equal(readNavigation(scope,storage).sidebarCollapsed,false);
}
saveNavigation(scope,{sidebarCollapsed:true},storage);
assert.equal(readNavigation(scope,storage).sidebarCollapsed,true);
// Existing browser records from before the fix must not reopen a stale week or tab.
const key=[...map.keys()][0];
map.set(key,JSON.stringify({scope,page:'dashboard',plannerTab:'studio',plannerWeek:'2026-12-21'}));
assert.equal(readNavigation(scope,storage).plannerFullDay,true);
assert.equal(readNavigation(scope,storage).plannerTab,'week');
assert.equal(readNavigation(scope,storage).plannerWeek,undefined);
saveNavigation(scope,{page:'workweek'},storage);
assert.equal(readNavigation(scope,storage).plannerTab,'week');
assert.equal(readNavigation(scope,storage).plannerWeek,undefined);
saveNavigation(scope,{page:'workweek',plannerTab:'studio'},storage);
assert.equal(readNavigation(scope,storage).plannerTab,'studio');
for(const s of [other,otherUser,'']) {
  assert.equal(readNavigation(s,storage).page,'dashboard');
  assert.equal(readNavigation(s,storage).plannerFullDay,true);
  assert.equal(readNavigation(s,storage).plannerTab,'week');
  assert.equal(readNavigation(s,storage).sidebarCollapsed,true);
}
for(const page of ['dashboard','workweek','templates','clients','calendar','insights','export','learning','staff']) assert.equal(allowedNavigationPage(page),true);
for(const page of ['planner','reports','settings','reconcile','work-schedules','invalid']) assert.equal(allowedNavigationPage(page),false);
assert.equal(allowedNavigationPage('planner',{isAdmin:true}),true);
assert.equal(allowedNavigationPage('work-schedules',{isAdmin:true}),false);
assert.equal(allowedNavigationPage('work-schedules',{canManageWorkSchedules:true}),false);
assert.equal(allowedNavigationPage('work-schedules',{isAdmin:true,canManageWorkSchedules:true}),true);
saveNavigation(scope,{page:'work-schedules'},storage);
assert.equal(readNavigation(scope,storage).page,'work-schedules');
assert.equal(readNavigation(other,storage).page,'dashboard');
assert.equal(allowedNavigationPage('settings',{alwaysShowSettings:true}),true);
assert.equal(allowedNavigationPage('reports',{canViewReports:true}),true);
assert.equal(allowedNavigationPage('reconcile',{karbonConnected:true}),true);
assert.equal(allowedPlannerTab('studio',{mcpProposalsAvailable:true}),'studio');
assert.equal(allowedPlannerTab('studio'),'week');
assert.equal(allowedPlannerTab('karbon',{karbonEnabled:true}),'karbon');
assert.equal(allowedPlannerTab('karbon'),'week');
assert.equal(allowedPlannerTab('planned'),'planned');
saveNavigation(scope,{page:'unknown',plannerTab:'bad',studioWeek:'2026-02-30',secret:'never store'},storage);
assert.equal(readNavigation(scope,storage).page,'dashboard');
assert.equal(readNavigation(scope,storage).plannerTab,'week');
assert.equal(readNavigation(scope,storage).studioWeek,undefined);
assert.ok(![...map.values()][0].includes('never store'));
saveNavigation(other,{page:'clients'},storage);
assert.equal(readNavigation(scope,storage).page,'dashboard');
assert.equal(readNavigation(other,storage).page,'clients');
clearNavigation(storage);
assert.equal(readNavigation(other,storage).page,'dashboard');
assert.equal(readNavigation(other,storage).sidebarCollapsed,true);
const broken={getItem(){throw Error('unavailable')},setItem(){throw Error('unavailable')},removeItem(){throw Error('unavailable')}};
assert.doesNotThrow(()=>saveNavigation(scope,{page:'clients'},broken));
assert.equal(readNavigation(scope,broken).page,'dashboard');
assert.doesNotThrow(()=>clearNavigation(broken));
console.log('PASS: scoped refresh preferences, access fallbacks, malformed records, workspace/user isolation and storage failures');

// The checklist must overlay the mapping row, rather than become a taller grid cell.
const {readFileSync}=await import('node:fs');
const css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
assert.match(css,/\.cb-mapping-row\s*\{[^}]*align-items: start/);
assert.match(css,/\.cb-mapping-row > \.cb-select,\s*\.cb-mapping-trigger,\s*\.cb-mapping-remove\s*\{ height: 38px/);
assert.match(css,/\.cb-mapping-popover\s*\{[^}]*position: absolute/);
assert.match(css,/\.cb-integrations-card\s*\{ overflow: visible/);
assert.match(app,/className="cb-mapping-picker"/);
assert.match(app,/className="cb-mapping-popover"/);
assert.match(app,/className="cb-tmpl-card cb-integrations-card"/);
console.log('PASS: aligned equal-height controls, non-displacing picker and integration card overflow');
// Work schedules uses a distinct sidebar glyph and a single permission-gated page.
const sidebar=app.slice(app.indexOf('function Sidebar('),app.indexOf('function WorkspaceLogo('));
const navItems=Array.from(sidebar.matchAll(/id: "([^"]+)", label: "[^"]+", icon: (\w+)/g),m=>({id:m[1],icon:m[2]}));
assert.equal(new Set(navItems.map(item=>item.icon)).size,navItems.length);
assert.equal(navItems.findIndex(item=>item.id==='work-schedules'),navItems.findIndex(item=>item.id==='calendar')+1);
assert.equal(navItems.find(item=>item.id==='work-schedules').icon,'AlarmClock');
assert.match(sidebar,/canManageWorkSchedules \? \[\{ id: "work-schedules"/);
assert.match(app,/view === "work-schedules" && canManageWorkSchedules/);
assert.equal((app.match(/<WorkScheduleSettings /g)||[]).length,1);
console.log('PASS: unique sidebar icons, placement after Calendar, and one permission-gated Work schedules page');
