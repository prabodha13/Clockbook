import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupReportModes, auditPodOptions, auditMembersForPod, filterAuditRecords, groupAuditActivity, UNASSIGNED_POD } from "../src/reportPresentation.js";

const all = ["help","overrides","inactivity","integrity","workload","diagnostics","activity-trends"]
  .map(value => ({ value, label: value }));
const members = [
  {id:"a",name:"A",pod_id:"one"},
  {id:"b",name:"B",pod_id:"two"},
  {id:"c",name:"C",pod_id:null},
];
const pods = [{id:"one",name:"Pod One"},{id:"two",name:"Pod Two"},{id:"hidden",name:"Hidden Pod"}];
const rows = [
  {member_id:"a",date:"2026-12-23",timezone_name:"Asia/Colombo",first_login_to_shutdown_seconds:32},
  {member_id:"a",date:"2026-12-22",timezone_name:"Asia/Colombo",inactivity_seconds:4},
  {member_id:"b",date:"2026-12-23",timezone_name:"Europe/Dublin",net_first_login_to_shutdown_seconds:16},
  {member_id:"c",date:"2026-12-23",timezone_name:"Europe/Dublin"},
  {member_id:"historical",date:"2026-12-23",timezone_name:"Asia/Colombo"},
];
test("all 128 permission combinations expose exactly the supplied reports and no empty categories", () => {
  for(let mask=0;mask<2**all.length;mask++){
    const available=all.filter((_,i)=>mask & (1<<i));
    const groups=groupReportModes(available);
    const visible=groups.flatMap(group=>group.items);
    assert.deepEqual(visible.map(i=>i.value).sort(),available.map(i=>i.value).sort());
    assert.ok(groups.every(g=>g.items.length>0));
    assert.ok(visible.every(i=>available.includes(i)));
  }
  assert.deepEqual(groupReportModes([]),[]);
  assert.deepEqual(groupReportModes([{value:"inactivity",label:"Audit"}]).map(g=>g.id),["audit"]);
});
test("pod options only include pods represented by the already permitted directory",()=>{
  assert.deepEqual(auditPodOptions(members,pods),[
    {id:"one",label:"Pod One"},{id:"two",label:"Pod Two"},{id:UNASSIGNED_POD,label:"Unassigned"},
  ]);
  assert.deepEqual(auditPodOptions([members[0]],pods),[{id:"one",label:"Pod One"}]);
  assert.deepEqual(auditPodOptions([],pods),[]);
  assert.deepEqual(auditMembersForPod(members,"two"),[members[1]]);
});
test("default keeps all authorised records including historical records; filters only narrow",()=>{
  assert.deepEqual(filterAuditRecords(rows,members),rows);
  assert.deepEqual(filterAuditRecords(rows,members,"","a"),rows.slice(0,2));
  assert.deepEqual(filterAuditRecords(rows,members,"one"),rows.slice(0,2));
  assert.deepEqual(filterAuditRecords(rows,members,"one","b"),[]);
  assert.deepEqual(filterAuditRecords(rows,members,UNASSIGNED_POD),[rows[3]]);
  assert.deepEqual(filterAuditRecords(rows,members,"hidden"),[]);
});
test("time zone grouping preserves all rows, values and dates including different dates for one person",()=>{
  const before=JSON.stringify(rows);
  const groups=groupAuditActivity(rows);
  assert.equal(groups[0].timezone,"Asia/Colombo");
  assert.equal(groups[0].people,2);
  assert.equal(groups[1].timezone,"Europe/Dublin");
  assert.equal(groups[1].people,2);
  assert.equal(groups.flatMap(g=>g.rows).length,rows.length);
  assert.ok(groups.flatMap(g=>g.rows).every(r=>rows.includes(r)));
  assert.equal(JSON.stringify(rows),before);
  assert.deepEqual(groupAuditActivity(rows,false)[0].rows,rows);
  assert.equal(groupAuditActivity([{member_id:"x"}])[0].timezone,"Time zone not set");
});
test("existing report permission gate and report API calls remain wired",()=>{
  const app=readFileSync(new URL("../src/App.jsx",import.meta.url),"utf8");
  assert.match(app,/canViewReports \? \[\{ id: "reports"/);
  assert.match(app,/view === "reports" && canViewReports && <SuperAdminReportsView/);
  assert.match(app,/\.filter\(\(item\) => allowedModes\.includes\(item\.value\)\)/);
  assert.match(app,/available\.length > 1 && <div/);
  assert.match(app,/if \(!available\.length \|\| !available\.some\(item => item\.value === mode\)\) return null/);
  assert.match(app,/api\.getAuditActivitySummary\(auditDateRange\.from, auditDateRange\.to\)/);
  assert.match(app,/api\.getInactivityEvents\(auditDateRange\.from, auditDateRange\.to\)/);
  assert.match(app,/row\.seconds \+= e\.seconds/);
});
