const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
let ts;
try { ts = require('typescript'); }
catch { ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript'); }
const dir = path.resolve(__dirname, '..', 'src');
for (const filename of ['App.jsx','SeasonalCelebrations.jsx']) {
  const ast = ts.createSourceFile(filename, fs.readFileSync(path.join(dir, filename), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  assert.equal(ast.parseDiagnostics.length, 0, filename + ': ' + ast.parseDiagnostics.map(x => x.messageText).join(', '));
}
const ast = ts.createSourceFile('SeasonalCelebrations.jsx', fs.readFileSync(path.join(dir, 'SeasonalCelebrations.jsx'),'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
const fn = ast.statements.find(stmt => ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'seasonalOccasions');
const context = vm.createContext({});
vm.runInContext(fn.getText(ast).replace(/^export\s+/, '') + ';this.seasonalOccasions=seasonalOccasions;', context);
for (const [y,m,d,want] of [[2026,10,31,[]],[2026,11,2,['halloween']],[2027,10,31,[]],[2027,11,1,['halloween']],[2028,10,31,['halloween']],[2026,12,1,[]],[2026,12,24,['christmas']],[2026,12,26,['christmas']],[2026,12,27,[]],[2026,12,31,['yearend']],[2027,1,1,['newyear']],[2027,1,2,[]]]) {
  assert.deepEqual(Array.from(context.seasonalOccasions({year:y,month:m,day:d})), want);
}
const prefs = {yearend_dates:{2026:'2026-12-24'},newyear_dates:{2027:'2027-01-04'}};
assert.deepEqual(Array.from(context.seasonalOccasions({year:2026,month:12,day:24},prefs)), ['christmas','yearend']);
assert.deepEqual(Array.from(context.seasonalOccasions({year:2026,month:12,day:31},prefs)), []);
assert.deepEqual(Array.from(context.seasonalOccasions({year:2027,month:1,day:4},prefs)), ['newyear']);
assert.deepEqual(Array.from(context.seasonalOccasions({year:2028,month:1,day:1},prefs)), ['newyear']);
console.log('Seasonal JSX syntax and date boundaries passed');

// Execute the actual snowfall components with controlled hooks and a fake clock.
const source = fs.readFileSync(path.join(dir, 'SeasonalCelebrations.jsx'), 'utf8');
const componentSource = ['Snowflakes', 'DashboardSnowfall'].map(name => astFor(source, name)).join('\n');
function astFor(source, name) {
  const tree = ts.createSourceFile('snow.jsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  return tree.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name).getText(tree);
}
let reduced = false, timeout, delay, cleaned = false, effectRuns = 0;
const snowContext = vm.createContext({
  React: { createElement: (type, props, ...children) => ({type, props, children}) },
  useState: () => [reduced, next => { reduced = next; }],
  useEffect: (effect, deps) => { if (effectRuns++ === 0) { assert.equal(deps.length, 0); snowContext.cleanup = effect(); } },
  window: { setTimeout: (fn, ms) => { timeout = fn; delay = ms; return 7; }, clearTimeout: id => { assert.equal(id, 7); cleaned = true; } },
});
vm.runInContext(ts.transpileModule(componentSource, {compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020}}).outputText, snowContext);
assert.equal(timeout, undefined, 'No countdown before snowfall mounts');
let intro = snowContext.DashboardSnowfall();
assert.equal(intro.props.subtle, false);
assert.equal(delay, 30000);
assert.equal(snowContext.Snowflakes(intro.props).children[0].length, 30);
assert.equal(snowContext.DashboardSnowfall().props.subtle, false);
timeout();
assert.equal(snowContext.DashboardSnowfall().props.subtle, true);
assert.equal(snowContext.Snowflakes({subtle:true}).children[0].length, 12);
assert.equal(snowContext.Snowflakes({preview:true,subtle:true}).children[0].length, 30);
snowContext.cleanup();
assert.equal(cleaned, true);
assert.match(source, /showSnow && <DashboardSnowfall key=/);
const css = fs.readFileSync(path.join(dir,'seasonalCelebrations.css'),'utf8');
assert.match(css, /\.cb-season-snow\{[^}]*opacity:\.85;mask-image:none/);
assert.match(css, /\.cb-season-snow-subtle\{opacity:\.5;mask-image:none/);
assert.match(css, /prefers-reduced-motion:reduce\)\{\.cb-season-snow\{display:none\}/);
console.log('Snowfall mount timing, 30-second transition, particle counts, cleanup and accessibility checks passed');

const continuous = snowContext.Snowflakes({subtle:true}).children[0];
for (const [i, flake] of continuous.entries()) {
  const left = parseFloat(flake.props.style.left);
  assert.ok(i % 2 === 0 ? left >= 2 && left <= 15 : left >= 83 && left <= 96, 'Continuous particles stay at both edges');
  assert.ok(parseFloat(flake.props.style.animationDuration) >= 22);
}
assert.match(css, /animation:cb-season-drift linear infinite/);
assert.doesNotMatch(css, /(?:^|[}\n])\.cb-season-snow-subtle span:nth-child\(n\+6\)/);
console.log('Continuous snowfall edge placement, slower speed and infinite animation declaration passed');

// Exercise the actual hat component with the existing local timezone helper.
const clockSource = fs.readFileSync(path.join(dir, 'DashboardEnhancements.jsx'), 'utf8');
const hatContext = vm.createContext({ React: { createElement: (type, props, ...children) => ({type, props, children}) } });
vm.runInContext(ts.transpileModule([astFor(clockSource, 'userLocalClock'), astFor(source, 'SeasonalLogoHat')].map(x => x.replace(/^export\s+/, '')).join('\n'), {compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2020}}).outputText, hatContext);
for (const [instant, zone, visible] of [
  ['2026-11-30T18:29:59Z','Asia/Colombo',false],
  ['2026-11-30T18:30:00Z','Asia/Colombo',true],
  ['2026-11-30T18:30:00Z','Europe/Dublin',false],
  ['2026-12-02T12:00:00Z','Europe/Dublin',true],
  ['2026-12-31T18:29:59Z','Asia/Colombo',true],
  ['2026-12-31T18:30:00Z','Asia/Colombo',false],
  ['2026-12-31T18:30:00Z','Europe/Dublin',true],
  ['2027-01-01T00:00:00Z','Europe/Dublin',false],
]) {
  const hat = hatContext.SeasonalLogoHat({now: Date.parse(instant), timezoneName: zone});
  assert.equal(Boolean(hat), visible);
  if (hat) { assert.equal(hat.type,'svg'); assert.equal(hat.props['aria-hidden'],'true'); }
}
const appSource = fs.readFileSync(path.join(dir,'App.jsx'),'utf8');
assert.match(appSource, /<LoginScreen onLogin=\{handleLogin\} now=\{now\}/);
// Prop order is not part of the Sidebar contract (the scoped collapse preference
// adds props before the clock). Verify both clock props on that same element.
const sidebarCall = appSource.match(/<Sidebar\b[^>]*\/>/)?.[0] || '';
assert.match(sidebarCall, /\bnow=\{now\}/);
assert.match(sidebarCall, /\btimezoneName=\{currentUser\.timezone_name\}/);
assert.equal((appSource.match(/<SeasonalLogoHat\b/g)||[]).length,2);
assert.match(css, /\.cb-season-logo-hat\{[^}]*pointer-events:none/);
console.log('Seasonal logo hat local December boundaries, placements and non-interactive overlay passed');

const scheduleContext = vm.createContext({});
vm.runInContext(astFor(source, 'upcomingCelebrationDate').replace(/^export\s+/, ''), scheduleContext);
const nextDate = scheduleContext.upcomingCelebrationDate;
const dec = {year:2026,dayKey:'2026-12-08'};
assert.equal(nextDate(dec, {}, '12-31'), '2026-12-31');
assert.equal(nextDate(dec, {}, '01-01'), '2027-01-01');
assert.equal(nextDate(dec, {2027:'2027-01-04'}, '01-01'), '2027-01-04');
assert.equal(nextDate(dec, {2026:'2026-12-18'}, '12-31'), '2026-12-18');
assert.equal(nextDate({year:2027,dayKey:'2027-01-01'}, {}, '01-01'), '2027-01-01');
assert.equal(nextDate({year:2027,dayKey:'2027-01-02'}, {2027:'2027-01-04'}, '01-01'), '2027-01-04');
assert.doesNotMatch(source, /Celebration year <select/);
assert.match(source, /onClick=\{saveSchedule\}/);
assert.match(source, /next\[field\] = \{ \.\.\.prefs\[field\] \}/);
assert.match(css, /\.cb-season-schedule-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,260px\)\)/);
console.log('Independent upcoming celebration dates and schedule layout source checks passed');
