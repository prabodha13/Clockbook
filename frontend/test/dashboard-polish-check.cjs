const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { transformSync } = require('esbuild');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
const app = read('App.jsx');
const handlerSource = app.match(/const focusDashboardSearch = \(event\) => \{([\s\S]*?)\n    \};/)[1];
const makeHandler = new Function('quickSearchRef', 'document', 'tourOpen', 'setQuickSearchOpen', 'return (event) => {' + handlerSource + '}');
function run({ overrides = {}, modal = false, tour = false, visible = true, disabled = false, missing = false } = {}) {
  const calls = [];
  const input = { value: 'payroll', disabled, getClientRects: () => visible ? [{}] : [], focus: () => calls.push('focus'), select: () => calls.push('select') };
  const handler = makeHandler({current: missing ? null : {querySelector: () => input}}, {querySelector: () => modal ? {} : null}, tour, v => calls.push(v));
  handler({key: 'k', ctrlKey: true, preventDefault: () => calls.push('preventDefault'), ...overrides});
  assert.equal(input.value, 'payroll');
  return calls;
}
assert.deepEqual(run(), ['preventDefault','focus','select',true]);
assert.deepEqual(run({overrides:{key:'K'}}), ['preventDefault','focus','select',true]);
for (const overrides of [{key:'j'},{ctrlKey:false},{altKey:true},{shiftKey:true},{metaKey:true},{repeat:true},{isComposing:true},{defaultPrevented:true}]) assert.deepEqual(run({overrides}), []);
for (const options of [{modal:true},{tour:true},{visible:false},{disabled:true},{missing:true}]) assert.deepEqual(run(options), []);
assert.match(app, /return \(\) => window.removeEventListener\("keydown", focusDashboardSearch\)/);
assert.match(app, /aria-keyshortcuts="Control\+K"/);
assert.match(app, /task\.status === "running" \? " cb-task-row-running" : ""/);
assert.match(read('styles.css'), /\.cb-content\[data-view="dashboard"\] \.cb-task-row-running/);

const panel = read('PersonalUtilisation.jsx');
const helpers = panel.slice(panel.indexOf('const fmt'), panel.indexOf('// Visibility'));
const bar = panel.slice(panel.indexOf('export function UtilisationBar'), panel.indexOf('// Keep the snapshot')).replace('export function', 'function');
const js = transformSync(helpers + bar + '\nreturn UtilisationBar;', {loader:'jsx', jsx:'transform'}).code;
const UtilisationBar = new Function('React', js)(React);
const metric = {utilisation:21.1, expected_utilisation:80, target_achieved:26.4, progress_seconds:4560, target_seconds:17280};
function render(options) { return renderToStaticMarkup(React.createElement(UtilisationBar, {name:'Billable utilisation', metric, ...options})); }
const compact = render({compact:true, partial:true});
for (const value of ['21.1%', 'Actual utilisation', 'Minimum target: 80.0%', '26.4% of minimum target', '1h 16m / 4h 48m', 'Variance: −3h 32m', 'Configured target days only', 'width:26.4%', 'aria-valuenow="26.4"']) assert.ok(compact.includes(value), value);
assert.ok(!compact.includes('cb-personal-value cb-mono'));
assert.ok(render({}).includes('cb-personal-value cb-mono'));
assert.ok(render({compact:true, metric:{...metric, target_achieved:125, utilisation:100, progress_seconds:21600}}).includes('width:100%'));
assert.ok(render({compact:true, metric:{...metric, target_seconds:0,target_achieved:null, utilisation:null}}).includes('Target progress: N/A'));
assert.ok(render({compact:true, dayClosed:true}).includes('cb-utilisation-shortfall'));
console.log('Dashboard shortcut, modal guards, running highlight, and utilisation presentation checks passed');

// The segmented display may change, but the role checks and actions must not.
const toolbar = app.slice(app.indexOf('<div className="cb-dashboard-view-controls">'), app.indexOf('{viewFilter !== "team" && taskSearchControl}'));
assert.match(toolbar, /\{canUseTeamView && <button[^\n]+setViewFilter\("everyone"\)/);
assert.match(toolbar, /\{canUseTeamView && <button[^\n]+setViewFilter\("team"\)/);
assert.match(toolbar, /\{canUseTeamView && \(!focusTasks \|\| canPickFocusedMember\) && pickableMembers\.length > 0 && \(/);
assert.match(toolbar, /options=\{pickableMembers\}/);
assert.match(toolbar, /onChange=\{\(memberId\) => focusTasks \? chooseFocusedMember\(memberId\) : setViewFilter\(memberId \|\| "everyone"\)\}/);
assert.match(toolbar, /setViewFilter\("mine"\)/);
assert.match(toolbar, /setViewFilter\("my-tasks"\)/);
const css = read('styles.css');
assert.match(css, /\.cb-tracking \{[^}]*background: var\(--green-soft\)/);
assert.match(css, /\.cb-tracking\.paused \{[^}]*background: var\(--amber-soft\)/);
assert.match(css, /\.cb-dashboard-sticky \{[^}]*--cb-dashboard-control-height: 38px;[^}]*align-items: center/);
assert.match(css, /\.cb-dashboard-view-controls \.cb-dashboard-segments \{[^}]*padding: 2px;[^}]*border: 1px solid/);
assert.match(css, /\.cb-dashboard-sticky \.cb-dashboard-segments \.cb-tab \{[^}]*height: calc\(var\(--cb-dashboard-control-height\) - 6px\)/);
assert.match(css, /\.cb-dashboard-sticky \.cb-dashboard-person-picker \.cb-input,\s*\.cb-dashboard-sticky \.cb-dashboard-task-search \.cb-input \{[^}]*height: var\(--cb-dashboard-control-height\)/);
console.log('Dashboard toolbar roles, selection actions, colour states and shared control height checks passed');
