const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../src', name), 'utf8');
const app = read('App.jsx'), panel = read('PersonalUtilisation.jsx');
const tour = app.slice(app.indexOf('function GuidedTour('), app.indexOf('const PENDING_RECOVERY_STORAGE_KEY'));
const logic = tour.slice(tour.indexOf('  const steps = ['), tour.indexOf('\n  useEffect(() => {'));
function render(enabled, active, saved = null, karbonConnected = false, automationsVisible = false, quickSwitchVisible = false) {
  let next = null;
  const result = vm.runInNewContext(logic + '\n({titles: steps.map(s => s.title), current: step.title, resumeTitles: resumeSteps.map(s => s.title), bodies: steps.map(s => s.body), moveStep})', {
    personalUtilisationVisible: enabled, calendarConnected: false, karbonConnected, automationsVisible, quickSwitchVisible, notificationPermission: 'default',
    sessionStorage: {getItem: () => saved, removeItem() {}},
    useState: initial => typeof initial === 'function' ? [active ?? initial(), value => {next = value;}] : [initial, () => {}],
  });
  return {...result, move: offset => { result.moveStep(offset); return next; }};
}
for (const karbon of [false, true]) {
  const off = render(false, null, null, karbon), on = render(true, null, null, karbon);
  assert.equal(on.titles.length, off.titles.length + 1);
  assert.deepEqual(Array.from(on.titles).filter(s => s !== 'My utilisation'), Array.from(off.titles));
  assert.equal(on.move(1), 'My utilisation');
  assert.equal(off.move(1), 'Find a client or task quickly');
  assert.equal(render(true, 'My utilisation').move(1), 'Find a client or task quickly');
  assert.equal(render(true, 'Find a client or task quickly').move(-1), 'My utilisation');
  assert.equal(render(false, 'My utilisation').current, 'Find a client or task quickly');
  assert.equal(render(true, 'Your work and timers').current, 'Your work and timers');
  const resume = off.titles.indexOf('Allow notifications');
  assert.equal(render(true, null, String(resume), karbon).current, 'Allow notifications');
  assert.equal(render(false, null, String(resume), karbon).current, 'Allow notifications');
}
assert.match(app, /personalUtilisationVisible=\{!!\(personalUtilisation\?\.enabled && personalUtilisation\?\.data\?\.today && personalUtilisation\?\.data\?\.week\)\}/);
assert.equal((panel.match(/data-tour="personal-utilisation"/g) || []).length, 1);
assert.match(panel, /if \(!snapshot\?\.enabled\) return null/);
assert.match(tour, /resumeSteps\.findIndex\(item => item\.title === step\.title\) \+ 1/);
console.log('Conditional tour navigation and resume checks passed');

for (const admin of [false, true]) {
  const result = render(false, null, null, false, admin);
  assert.equal(result.titles.includes('Automations'), admin);
  assert.ok(result.titles.includes('Plan your week'));
  assert.ok(result.titles.includes('Available and missed work'));
  const body = result.bodies[result.titles.indexOf('Create a task')];
  assert.match(body, /only for work intended for another day/);
  assert.match(body, /leave Plan for later unticked/);
  assert.match(body, /not To Do Today/);
  assert.equal(render(false, null, String(result.titles.indexOf('Allow notifications')), false, admin).current, 'Allow notifications');
}
assert.match(app, /automationsVisible=\{isAdmin\}/);
console.log('Planner and administrator tour checks passed');

for (const windows of [false, true]) {
  const result = render(false, null, null, true, true, windows);
  assert.equal(result.titles.at(-1), windows ? 'Meet Quick Switch' : 'You are ready');
  assert.equal(result.titles.includes('Meet Quick Switch'), windows);
  const resume = result.titles.indexOf('Allow notifications');
  assert.equal(render(true, null, String(resume), true, true, windows).current, 'Allow notifications');
}
assert.match(tour, /target: '\[data-tour="quick-switch"\]'/);
assert.match(tour, /isQuickSwitchStep \? "Maybe later" : "Skip tour"/);
assert.match(tour, /isQuickSwitchStep \? runStepAction\(\)/);
assert.match(tour, /onOpenQuickSwitch\(\);/);
assert.match(app, /quickSwitchVisible=\{isWindowsQuickSwitchPlatform\(navigator\)\}/);
assert.match(app, /function openQuickSwitchFromTour\(\) \{[\s\S]*?closeGuidedTour\(\);[\s\S]*?setQuickSwitchSetupRequest\(value => value \+ 1\);/);
const quickSwitch = read('QuickSwitch.jsx');
assert.match(quickSwitch, /data-tour="quick-switch"/);
assert.match(quickSwitch, /lastOpenRequest.current !== openRequest[\s\S]*?setOpen\(true\)/);
console.log('Windows-only final Quick Switch step and optional setup checks passed');
