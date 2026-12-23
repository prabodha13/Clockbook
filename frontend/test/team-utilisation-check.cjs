const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'../src',name),'utf8');
const app=read('App.jsx'), panel=read('PersonalUtilisation.jsx'), api=read('api.js');
assert.match(app,/canViewTeamUtilisation = canUseTeamView && !forceSelfOnly;/);
assert.match(app,/useTeamUtilisation\(teamUtilisationScope, canViewTeamUtilisation && !showActiveOnly && \(\(viewFilter === "team" && showTeamUtilisation\) \|\| !!selectedUtilisationMember\), demoAdmin\)/);
assert.match(app,/<Fragment key=\{member.id\}>[\s\S]*?<tr className="cb-team-utilisation-row"><td colSpan=\{calamariConnected \? 6 : 5\}>/);
assert.match(app,/teamUtilisation\.members\[member.id\].*period=\{teamUtilisationPeriod\}/);
assert.match(app,/demoAdmin=\{realIsSuperAdmin && effectiveRole === "admin"\}/);
assert.match(panel,/snapshot\?\.scope === scope && snapshot\?\.token === token/);
assert.match(panel,/if \(live && getToken\(\) === token\) setSnapshot\(\{token, scope, unavailable: true\}\)/);
assert.match(panel,/clearInterval\(timer\); document.removeEventListener/);
assert.match(panel,/export function TeamUtilisationBars[\s\S]*?<UtilisationBar name="Overall utilisation" compact[\s\S]*?<UtilisationBar name="Billable utilisation" compact/);
assert.match(api,/getTeamUtilisation: \(demoAdmin = false\) => request\('\/team\/utilisation'/);
assert.match(panel,/of minimum target/);
assert.match(panel,/of target/);
assert.match(panel,/Minimum target/);
assert.match(panel,/targetLabel\} exceeded/);
assert.match(panel,/targetLabel\} achieved/);
console.log('Team utilisation layout, permissions and session-scope source checks passed');

assert.match(app,/\[showTeamUtilisation, setShowTeamUtilisation\] = useState\(true\)/);
assert.match(panel,/Variance: −/);
assert.match(panel,/Variance: 0m/);
assert.match(panel,/Variance: \+/);
assert.match(panel,/dayClosed \? 'cb-utilisation-shortfall' : 'cb-utilisation-pending'/);
assert.equal((panel.match(/dayClosed=\{data.day_closed === true\}/g)||[]).length,4);

const controls = app.slice(app.indexOf('{canViewTeamUtilisation && <div className="cb-team-utilisation-controls">'), app.indexOf('<table className="cb-table">', app.indexOf('{canViewTeamUtilisation && <div className="cb-team-utilisation-controls">')));
assert.doesNotMatch(controls,/Loading utilisation|temporarily unavailable/);
assert.match(app,/!teamUtilisation \? <TeamUtilisationSkeleton\/>/);
assert.match(panel,/export function TeamUtilisationSkeleton[\s\S]*cb-skeleton-bar cb-util-skeleton-track/);
assert.match(app,/teamUtilisation.unavailable \? <div className="cb-team-utilisation" role="status">/);
console.log('Team utilisation skeleton source checks passed');

assert.match(app,/selectedUtilisationMember = canViewTeamUtilisation && viewedMember/);
assert.match(app,/teamUtilisation\?\.members\?\.\[selectedUtilisationMember.id\]/);
assert.match(app,/snapshot=\{selectedUtilisationMember \? selectedUtilisationSnapshot : personalUtilisation\}/);
assert.match(panel,/const heading = memberName/);
assert.match(panel,/!memberName && <div className="cb-hint">Consistent utilisation/);
console.log('Selected employee utilisation checks passed');

// Render the actual shared metric and team panel with representative figures.
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const {transformSync} = require('esbuild');
const helpers = panel.slice(panel.indexOf('const fmt'), panel.indexOf('// Visibility'));
const bar = panel.slice(panel.indexOf('export function UtilisationBar'), panel.indexOf('// Keep the snapshot')).replace('export function','function');
const team = panel.slice(panel.indexOf('export function TeamUtilisationBars')).replaceAll('export function','function');
const js = transformSync(helpers + bar + team + '\nreturn {TeamUtilisationBars,TeamUtilisationSkeleton};',{loader:'jsx',jsx:'transform'}).code;
const components = new Function('React',js)(React);
const overall = {utilisation:86.3, expected_utilisation:100, target_achieved:86.3, progress_seconds:24840, target_seconds:28800};
const billable = {utilisation:82.9, expected_utilisation:80,target_achieved:103.6,progress_seconds:23880,target_seconds:23040};
const data = {today:{has_capacity:true,overall,billable,partial_billable_target:true},week:{has_capacity:false},capacity_may_be_incomplete:true};
const render = period => renderToStaticMarkup(React.createElement(components.TeamUtilisationBars,{data,period}));
const html = render('today');
assert.equal((html.match(/cb-personal-metric-compact/g)||[]).length,2);
for (const value of ['86.3%','82.9%','103.6% of minimum target','Minimum target: 80.0%','6h 38m / 6h 24m','Variance: +0h 14m','Minimum target exceeded','width:100%','Actual utilisation','Configured target days only','Leave or public holiday adjustments may be incomplete.']) assert.ok(html.includes(value),value);
assert.ok(!html.includes('cb-personal-value cb-mono'));
assert.ok(render('week').includes('No scheduled capacity for this period.'));
assert.ok(!render('week').includes('82.9%'));
const skeleton = renderToStaticMarkup(React.createElement(components.TeamUtilisationSkeleton));
assert.equal((skeleton.match(/cb-personal-metric-compact/g)||[]).length,2);
assert.match(skeleton,/cb-util-skeleton-actual[\s\S]*?cb-util-skeleton-track/);
const css=read('personalUtilisation.css');
assert.match(css,/\.cb-team-utilisation \.cb-personal-actual-value > strong \{ font-size: 19px/);
assert.match(css,/\.cb-team-utilisation \.cb-personal-metric-compact \.cb-personal-track \{ height: 6px/);
assert.match(css,/\.cb-util-skeleton-track \{[^}]*height: 6px/);
console.log('Compact team metrics, actual versus target, exceeded target, capacity, and loading layout checks passed');

// Team status uses only the already-authorised running/paused task, including
// the client label already used throughout the dashboard.
const statusSource = app.slice(app.indexOf('function TeamCurrentTaskStatus('), app.indexOf('function Dashboard({ tasks: dashboardTasks,'));
const statusJs = transformSync(statusSource+'\nreturn TeamCurrentTaskStatus;', {loader:'jsx',jsx:'transform'}).code;
const statusComponent = new Function('React','Building2','taskClientLabel','taskDisplayHeading',statusJs)(
  React,require('lucide-react').Building2,t=>t.client_name||'',t=>t.name
);
const renderStatus = props => renderToStaticMarkup(React.createElement(statusComponent,props));
const run = {name:'Year-End Preparation',client_name:'Get Green Leads Ltd'};
const paused = {name:'Review',client_name:'Example Client'};
const runningHtml = renderStatus({runningTask:run,pausedTask:paused});
assert.ok(runningHtml.includes('Tracking: Year-End Preparation'));
assert.ok(runningHtml.includes('Get Green Leads Ltd'));
assert.ok(!runningHtml.includes('Example Client'));
const pausedHtml = renderStatus({pausedTask:paused});
assert.ok(pausedHtml.includes('Paused: Review'));
assert.ok(pausedHtml.includes('Example Client'));
assert.ok(!pausedHtml.includes('Get Green Leads Ltd'));
assert.ok(renderStatus({}).includes('No timer running'));
assert.ok(!renderStatus({}).includes('cb-team-current-client'));
assert.ok(!renderStatus({runningTask:{name:'Internal task'}}).includes('cb-team-current-client'));
assert.match(app,/<TeamCurrentTaskStatus runningTask=\{runningTask\} pausedTask=\{pausedTask\}\/>/);
assert.match(app,/const memberTasks = tasks.filter\(\(t\) => t.owner_id === member.id\)/);
console.log('Team current status: authorised client labels, running/paused priority, empty state and no-client fallback passed');
