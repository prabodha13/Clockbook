// Hook lifecycle checks with a deterministic WebSocket/React hook harness.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {webcrypto,createHmac} = require('node:crypto');
const {transformSync} = require('esbuild');
const react = require('react');
const source = transformSync(fs.readFileSync(require('node:path').join(__dirname,'../src/QuickSwitch.jsx'),'utf8'),{loader:'jsx',format:'cjs'}).code;
const storage = new Map();
let deviceModule;
const records=new Map();
// Simulate IndexedDB transactions; real WebCrypto is used for every proof.
global.indexedDB={open(){
  const request={};
  const db={objectStoreNames:{contains:()=>true},close(){},transaction(){
    const tx={objectStore(){return {
      get(k){const r={};setImmediate(()=>{r.result=records.get(k);r.onsuccess?.()});return r},
      put(v,k){records.set(k,v)},delete(k){records.delete(k)}
    }}};
    setImmediate(()=>setImmediate(()=>tx.oncomplete?.()));
    return tx;
  }};
  setImmediate(()=>{request.result=db;request.onsuccess?.()});
  return request;
}};
function proof(key,mode,side,client,server){
 return createHmac('sha256',key).update(`clockbook-device-v3|${mode}|${side}|${client}|${server}`).digest('hex');
}
const storageApi = {getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const key = 'clockbook-quick-switch-resume-v2';
const code = 'a'.repeat(64);
const identity = {scope:'workspace:member:employee',token:'session-secret',canConnect:()=>true,ready:()=>false};
function harness(navigation, initial=identity) {
  const states=[], refs=[], effects=[], listeners=new Map(), sockets=[], timers=new Map();
  let si=0,ri=0,ei=0,ti=0,queue=[], options=initial;
  const React={...react,
    useState(init){const i=si++;if(!(i in states))states[i]=init;return [states[i],v=>states[i]=v]},
    useRef(init){const i=ri++;return refs[i]??(refs[i]={current:init})},
    useEffect(fn,deps){const i=ei++;const prev=effects[i];if(!prev||deps.some((v,n)=>v!==prev.deps[n]))queue.push(()=>{prev?.cleanup?.();effects[i]={deps,cleanup:fn()}})}
  };
  class Socket {
    static OPEN=1;
    constructor(){this.readyState=0;this.sent=[];sockets.push(this)}
    send(raw){this.sent.push(JSON.parse(raw))}
    open(){this.readyState=1;this.onopen?.()}
    ack(v){return this.onmessage({data:JSON.stringify({v,type:'paired'})})}
    close(){this.readyState=3;this.onclose?.()}
  }
  const win={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};win.top=win;
  const ctx={module:{exports:{}},require:mod=>mod==='react'?React:mod==='lucide-react'?{}:mod==='./quickSwitch.js'?{}:mod==='./quickSwitchDevice.js'?deviceModule:require(mod),
    sessionStorage:storageApi,crypto:webcrypto,TextEncoder,window:win,location:{origin:'https://clockbook.up.railway.app'},performance:{getEntriesByType:()=>[{type:navigation}]},WebSocket:Socket,
    setTimeout(fn,ms){timers.set(++ti,{fn,ms});return ti},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(source,ctx);
  function render(next=options){options=next;si=ri=ei=0;const result=ctx.module.exports.useQuickSwitch(options);const pending=queue;queue=[];pending.forEach(f=>f());return result}
  return {render,sockets,emit:(k,v={})=>listeners.get(k)?.(v),runRetry(){const t=[...timers].find(([,v])=>v.ms!==12000);assert(t);timers.delete(t[0]);t[1].fn()}};
}
const wait=async fn=>{for(let i=0;i<100&&!fn();i++)await new Promise(r=>setTimeout(r,5));assert(fn())};
(async()=>{
  deviceModule=await import('../src/quickSwitchDevice.js');
  const first=harness('navigate');await first.render().connect(code);
  const s=first.sockets[0];s.open();assert.equal(s.sent[0].v,2);assert.equal(s.sent[0].type,'pair');assert.equal(s.sent[0].code,code);
  await s.ack(2);assert.equal(first.render().status,'Connected');
  const saved=JSON.parse(storage.get(key));assert.equal(saved.key,s.sent[0].next);assert(!storage.get(key).includes(identity.token));assert(!storage.get(key).includes(code));
  first.emit('pagehide');assert.equal(s.readyState,3);assert(storage.has(key));
  const reload=harness('reload',{...identity,scope:''});reload.render();assert.equal(reload.sockets.length,0);assert(storage.has(key));
  reload.render(identity);await wait(()=>reload.sockets.length===1);
  const r=reload.sockets[0];r.open();assert.equal(r.sent[0].type,'resume');assert.equal(r.sent[0].key,saved.key);assert.notEqual(r.sent[0].next,saved.key);
  await r.ack(2);assert.equal(reload.render().status,'Connected');assert.equal(JSON.parse(storage.get(key)).key,r.sent[0].next);
  reload.render().disconnect();assert.equal(r.sent.at(-1).type,'forget');assert(!storage.has(key));
  storage.set(key,JSON.stringify(saved));
  const different=harness('reload',{...identity,token:'different-session'});different.render();await wait(()=>!storage.has(key));assert.equal(different.sockets.length,0);
  storage.set(key,JSON.stringify(saved));const reopened=harness('navigate');reopened.render();assert(!storage.has(key));assert.equal(reopened.sockets.length,0);
  const legacy=harness('navigate');await legacy.render().connect(code);legacy.sockets[0].open();legacy.sockets[0].close();legacy.runRetry();
  const l=legacy.sockets[1];l.open();assert.equal(l.sent[0].v,1);assert.equal(l.sent[0].code,code);await l.ack(1);assert.equal(legacy.render().status,'Connected');assert(!storage.has(key));
  legacy.emit('clockbook-session-revoked');assert.equal(l.readyState,3);
  const logout=harness('navigate');await logout.render().connect(code);const lo=logout.sockets[0];lo.open();await lo.ack(2);
  logout.render({...identity,token:null,scope:''});assert.equal(lo.sent.at(-1).type,'forget');assert(!storage.has(key));
  console.log('PASS: same-session reload, rotation, no raw auth token or pairing code in storage, different session rejected, fresh navigation rejected, legacy fallback, logout and explicit disconnect');

  const deviceScope='workspace:member:employee';
  const withDevice={...identity,rememberScope:deviceScope};
  const enroll=harness('navigate',withDevice);
  await enroll.render().connect(code,true);
  const e=enroll.sockets[0];e.open();
  assert.equal(e.sent[0].type,'enroll');assert(!JSON.stringify(e.sent).includes(code));
  const c=e.sent[0].client, server='b'.repeat(64), codeBytes=Buffer.from(code,'hex');
  await e.onmessage({data:JSON.stringify({v:3,type:'challenge',server,proof:proof(codeBytes,'enroll','server',c,server)})});
  assert.equal(e.sent[1].proof,proof(codeBytes,'enroll','client',c,server));
  await e.ack(3);
  assert.equal(enroll.render().status,'Connected');
  assert(enroll.render().remembered);
  const stored=await deviceModule.readDevice(deviceScope);
  assert.equal(stored.key.extractable,false);
  await assert.rejects(webcrypto.subtle.exportKey('raw',stored.key));
  assert.equal(await deviceModule.readDevice('other-account'),null);
  const derived=Buffer.from(proof(codeBytes,'enroll','key',c,server),'hex');
  enroll.render({...withDevice,token:null,scope:'',rememberScope:''});assert.equal(e.readyState,3);
  assert(await deviceModule.readDevice(deviceScope));
  const differentAccount=harness('navigate',{...withDevice,rememberScope:'different-account',scope:'different-account'});
  differentAccount.render();await new Promise(r=>setTimeout(r,30));assert.equal(differentAccount.sockets.length,0);
  // Browser restoration may retain an obsolete same-tab resume credential.
  // The durable device must take precedence, even with a different login.
  storage.set(key,JSON.stringify(saved));
  const tomorrow=harness('reload',{...withDevice,token:'fresh-session-token',scope:'new-tab-scope'});tomorrow.render();await wait(()=>tomorrow.sockets.length===1);
  assert(!storage.has(key));
  // Windows companion may not be ready until well after the original retry limit.
  for(let i=0;i<7;i++){tomorrow.sockets.at(-1).close();tomorrow.runRetry();}
  assert.match(tomorrow.render().status,/Waiting for Quick Switch/);
  assert(tomorrow.render().remembered);
  const t=tomorrow.sockets.at(-1);t.open();assert.equal(t.sent[0].type,'remember');
  const c2=t.sent[0].client, s2='c'.repeat(64);
  await t.onmessage({data:JSON.stringify({v:3,type:'challenge',server:s2,proof:proof(derived,'remember','server',c2,s2)})});
  assert.equal(t.sent[1].proof,proof(derived,'remember','client',c2,s2));await t.ack(3);
  assert.equal(tomorrow.render().status,'Connected');
  tomorrow.emit('offline');assert.equal(t.readyState,3);
  const beforeOnline=tomorrow.sockets.length;
  tomorrow.emit('online');await wait(()=>tomorrow.sockets.length===beforeOnline+1);
  const online=tomorrow.sockets.at(-1);online.open();
  const c3=online.sent[0].client,s3='d'.repeat(64);
  await online.onmessage({data:JSON.stringify({v:3,type:'challenge',server:s3,proof:proof(derived,'remember','server',c3,s3)})});await online.ack(3);
  assert.equal(tomorrow.render().status,'Connected');
  // A suspended desktop drops the socket; returning to the signed-in tab
  // uses the durable key rather than prompting for pairing.
  online.close(); // no focus event needed
  assert.match(tomorrow.render().status,/Waiting for Quick Switch/);
  tomorrow.runRetry();await wait(()=>tomorrow.sockets.length===beforeOnline+2);
  tomorrow.render().disconnect();tomorrow.emit('offline');tomorrow.emit('online');tomorrow.emit('focus');
  await new Promise(r=>setTimeout(r,20));assert.equal(tomorrow.sockets.length,beforeOnline+2);
  await tomorrow.render().reconnectRemembered();
  const manual=tomorrow.sockets.at(-1);manual.open();
  const c4=manual.sent[0].client,s4='e'.repeat(64);
  await manual.onmessage({data:JSON.stringify({v:3,type:'challenge',server:s4,proof:proof(derived,'remember','server',c4,s4)})});await manual.ack(3);
  // The same mounted App can sign out and re-enter with a new token, not
  // just reload or mount a new browser tab. Persistent trust is unchanged.
  tomorrow.render().disconnect();
  tomorrow.render({...withDevice,token:null,scope:'',rememberScope:''});
  assert.equal(manual.readyState,3);
  assert(await deviceModule.readDevice(deviceScope));
  const count=tomorrow.sockets.length;
  const freshLogin={...withDevice,scope:'next-login-tab',token:'next-login-token'};
  tomorrow.render(freshLogin);
  await wait(()=>tomorrow.sockets.length===count+1);
  const fresh=tomorrow.sockets.at(-1);fresh.open();
  const c5=fresh.sent[0].client,s5='f'.repeat(64);
  await fresh.onmessage({data:JSON.stringify({v:3,type:'challenge',server:s5,proof:proof(derived,'remember','server',c5,s5)})});await fresh.ack(3);
  assert.equal(tomorrow.render().status,'Connected');
  // Closing a remembered connection and immediately logging out cancels the
  // pending automatic reconnect; no unauthorized transport can be reopened.
  fresh.close();
  tomorrow.render().disconnect();
  tomorrow.render({...freshLogin,token:null,scope:'',rememberScope:''});
  assert(await deviceModule.readDevice(deviceScope));
  tomorrow.render(freshLogin);
  await wait(()=>tomorrow.sockets.length===count+2);
  const last=tomorrow.sockets.at(-1);last.open();
  const c6=last.sent[0].client,s6='1'.repeat(64);
  await last.onmessage({data:JSON.stringify({v:3,type:'challenge',server:s6,proof:proof(derived,'remember','server',c6,s6)})});await last.ack(3);
  await tomorrow.render().forgetRemembered();
  assert.equal(last.sent.at(-1).type,'forget-device');
  assert.equal(await deviceModule.readDevice(deviceScope),null);
  const fake=await deviceModule.pairingSecret(code);
  await assert.rejects(deviceModule.answerDeviceChallenge(fake,'enroll',c,{v:3,type:'challenge',server,proof:'0'.repeat(64)}));
  await assert.rejects(deviceModule.answerDeviceChallenge(fake,'enroll','f'.repeat(64),{v:3,type:'challenge',server,proof:proof(codeBytes,'enroll','server',c,server)}));
  await assert.rejects(deviceModule.answerDeviceChallenge(fake,'enroll',c,{v:3,type:'challenge',server,proof:proof(codeBytes,'enroll','client',c,server)}));
  await deviceModule.saveDevice(deviceScope,fake);
  const revoked=harness('navigate',withDevice);
  revoked.render();await wait(()=>revoked.sockets.length===1);
  // Railway may return a generic 401 while replacing instances. The transport
  // must close, but the 90-day key remains and a fresh valid session can reconnect.
  const originalExpiry=(await deviceModule.readDevice(deviceScope)).expires;
  revoked.emit('clockbook-session-revoked',{detail:{forgetQuickSwitchDevice:false}});
  assert.equal(revoked.sockets[0].readyState,3);
  assert.equal((await deviceModule.readDevice(deviceScope)).expires,originalExpiry);
  revoked.render({...withDevice,token:null,scope:'',rememberScope:''});
  assert.equal(revoked.sockets.length,1);
  revoked.render({...withDevice,token:'post-deploy-login'});
  await wait(()=>revoked.sockets.length===2);
  const postDeploy=revoked.sockets[1];
  postDeploy.open();
  assert.equal(postDeploy.sent[0].type,'remember');
  // Explicit security rejection still clears the credential, even before pairing.
  revoked.emit('clockbook-session-revoked',{detail:{forgetQuickSwitchDevice:true}});
  await wait(()=>!records.has('remembered'));
  assert.equal(postDeploy.readyState,3);
  assert.equal(revoked.sockets[0].readyState,3);
  await deviceModule.saveDevice(deviceScope,fake);
  records.get('remembered').expires=Date.now()-1;
  assert.equal(await deviceModule.readDevice(deviceScope),null);
  await deviceModule.forgetDevice(deviceScope);
  console.log('PASS: remembered opt-in, mutual proof, nonextractable key, fresh login, restored browser, slow Windows startup, network recovery, manual disconnect, account isolation, forget, replay/reflection rejection and expiry');
})().catch(error=>{console.error(error);process.exitCode=1});

