// Hook lifecycle checks with a deterministic WebSocket/React hook harness.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {transformSync} = require('esbuild');
const react = require('react');
const source = transformSync(fs.readFileSync(require('node:path').join(__dirname,'../src/QuickSwitch.jsx'),'utf8'),{loader:'jsx',format:'cjs'}).code;
const storage = new Map();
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
  const ctx={module:{exports:{}},require:mod=>mod==='react'?React:mod==='lucide-react'?{}:mod==='./quickSwitch.js'?{}:require(mod),
    sessionStorage:storageApi,crypto:webcrypto,TextEncoder,window:win,location:{origin:'https://clockbook.up.railway.app'},performance:{getEntriesByType:()=>[{type:navigation}]},WebSocket:Socket,
    setTimeout(fn,ms){timers.set(++ti,{fn,ms});return ti},clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(source,ctx);
  function render(next=options){options=next;si=ri=ei=0;const result=ctx.module.exports.useQuickSwitch(options);const pending=queue;queue=[];pending.forEach(f=>f());return result}
  return {render,sockets,emit:(k,v={})=>listeners.get(k)?.(v),runRetry(){const t=[...timers].find(([,v])=>v.ms<12000);assert(t);timers.delete(t[0]);t[1].fn()}};
}
const wait=async fn=>{for(let i=0;i<100&&!fn();i++)await new Promise(r=>setTimeout(r,5));assert(fn())};
(async()=>{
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
})().catch(error=>{console.error(error);process.exitCode=1});
