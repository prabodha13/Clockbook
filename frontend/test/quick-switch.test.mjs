import test from 'node:test';
import assert from 'node:assert/strict';
import {quickSwitchRows,quickSwitchEligible,parseQuickSwitchRequest,isWindowsQuickSwitchPlatform} from '../src/quickSwitch.js';
import {matchesDashboardSearch} from '../src/dashboardTodoGroups.js';
const day = '2026-12-18';
const t = (id, status, x={}) => ({id,status,owner_id:'me',execution_date:day,client_name:'Acme',name:id,segments:[],...x});
const paused = t('prior','paused',{segments:[{start:'2026-12-18T09:00:00Z',end:'2026-12-18T09:05:00Z'}]});
const running = t('running','running',{segments:[{start:'2026-12-18T09:06:00Z',end:null}]});
const tasks = [t('planned','todo'),t('future','todo',{execution_date:'2026-12-19'}),t('other','running',{owner_id:'other'}),t('submitted','submitted'),paused,running,t('metric','todo',{tracks_number_label:'Bills'})];
const rows = q => quickSwitchRows(tasks,'me',day,q,t=>t.client_name,t=>t.name,matchesDashboardSearch,()=>45);
test('personal tasks only, correct recent priority and running timer',()=>{
  const s = rows('');
  assert.equal(s.running.id,'running');
  assert.equal(s.previous,'prior');
  assert.deepEqual(s.rows.map(x=>x.id),['prior','planned','metric']);
  assert.equal(s.rows.find(x=>x.id==='metric').blocked,true);
  assert.equal(quickSwitchEligible(tasks[2],'me',day),false);
});
test('uses existing dashboard search, does not return other employee or future work',()=>{
  assert.deepEqual(rows('acme planned').rows.map(x=>x.id),['planned']);
  assert.deepEqual(rows('future').rows,[]);
  assert.deepEqual(rows('other').rows,[]);
  assert.deepEqual(Object.keys(rows('planned').rows[0]).sort(),['blocked','client','elapsed','id','name','reason','segment','status']);
});
test('strict requests reject unsupported actions, payloads, versions and oversized input',()=>{
  const base={v:1,id:'a'.repeat(32)};
  assert.ok(parseQuickSwitchRequest(JSON.stringify({...base,type:'act',task:'abc'})));
  assert.ok(parseQuickSwitchRequest(JSON.stringify({...base,type:'read',query:'abc',refresh:true})));
  assert.ok(parseQuickSwitchRequest(JSON.stringify({...base,type:'clear'})));
  for(const x of [{...base,type:'complete',task:'abc'},{...base,type:'act',task:'abc',endAt:'yesterday'},{...base,type:'read',query:'x'.repeat(161),refresh:true},{...base,v:2,type:'clear'},{...base,type:'act',task:'../secret'}]) assert.equal(parseQuickSwitchRequest(JSON.stringify(x)),null);
});
test('prior-day recorded task is blocked and never preselected', () => {
  const s = quickSwitchRows(tasks,'me',day,'',t=>t.client_name,t=>t.name,matchesDashboardSearch,()=>45,t=>t.id==='prior');
  assert.equal(s.previous,null);
  assert.equal(s.rows[0].reason,'Submit previous day in ClockBook');
  assert.equal(s.rows[0].blocked,true);
});

test('Quick Switch tour is visible on Windows only',()=>{
  assert.equal(isWindowsQuickSwitchPlatform({userAgentData:{platform:'Windows',mobile:false}}),true);
  assert.equal(isWindowsQuickSwitchPlatform({platform:'Win32'}),true);
  assert.equal(isWindowsQuickSwitchPlatform({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}),true);
  for(const nav of [undefined,{platform:'MacIntel'},{platform:'Linux x86_64'},{userAgent:'Windows Phone 10.0; Windows NT 10.0'},{userAgentData:{platform:'Windows',mobile:true}},{userAgentData:{platform:'Android'},platform:'Win32'}]) assert.equal(isWindowsQuickSwitchPlatform(nav),false);
});


test('remembered device challenge uses mutual proofs and a nonextractable derived key',async()=>{
  const {pairingSecret,answerDeviceChallenge}=await import('../src/quickSwitchDevice.js');
  const key=await pairingSecret('aa'.repeat(32));
  const client='1'.repeat(64), server='2'.repeat(64);
  const challenge={v:3,type:'challenge',server,proof:'0a6c0154cb31b8cb3a91825c4b47199b322b023e36e88dc24caf1a59d92b5c17'};
  const result=await answerDeviceChallenge(key,'enroll',client,challenge);
  assert.equal(result.response.length,64);
  assert.notEqual(result.response,challenge.proof);
  assert.equal(result.derived.extractable,false);
  await assert.rejects(crypto.subtle.exportKey('raw',result.derived));
  await assert.rejects(answerDeviceChallenge(key,'enroll','3'.repeat(64),challenge));
  await assert.rejects(answerDeviceChallenge(key,'remember',client,challenge));
  await assert.rejects(answerDeviceChallenge(key,'enroll',client,{...challenge,proof:result.response}));
});
