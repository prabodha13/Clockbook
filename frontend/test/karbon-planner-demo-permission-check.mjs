import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../src/KarbonPlannerSettings.jsx',import.meta.url),'utf8');
const api=fs.readFileSync(new URL('../src/api.js',import.meta.url),'utf8');
const expression=app.match(/const canManageKarbonPlanner = ([^;]+);/)[1];
const permission='manage_karbon_planner';
const gate=Function('isSuperAdmin','currentUser','hasAdditionalPermission','ACCESS_PERMISSION','return '+expression);
for(const role of ['admin','member','super_admin']) {
  for(const granted of [false,true]){
    assert.equal(gate(role==='super_admin',{role,additional_permissions:granted?[permission]:[]},
      (member,key)=>member.additional_permissions.includes(key),{MANAGE_KARBON_PLANNER:permission}),
      role==='super_admin'||(role==='admin'&&granted));
  }
}
assert.match(app,/const demoKarbonPlannerAdmin = realIsSuperAdmin && viewMode === "admin";/);
const mounts=app.match(/<KarbonPlannerSettings[^\n]+\/>/g);
assert.equal(mounts.length,2);
for(const mount of mounts){
  assert.match(mount,/demoAdmin=\{demoKarbonPlannerAdmin\}/);
  assert.match(mount,/\$\{viewMode\}/);
  assert.doesNotMatch(mount,/readOnly=/);
}
assert.match(app,/canManageKarbonPlanner && !canManageIntegrations/);
assert.match(ui,/api\.getKarbonPlannerSettings\(demoAdmin\)/);
assert.match(ui,/record_completion_notes:completionNotes\},demoAdmin\)/);
assert.match(ui,/disabled=\{busy\|\|readOnly\|\|!nativePolicy\}/);
assert.match(ui,/disabled=\{busy\|\|readOnly\|\|!workspacePolicy\}/);
assert.equal((api.match(/planner-settings" \+ \(demoAdmin \? "\?demo_admin=true" : ""\)/g)||[]).length,2);
console.log('PASS: demo and ordinary Admin permission gates, both settings locations, mode-keyed reload, scoped reads/writes, and native/workspace control restrictions');
