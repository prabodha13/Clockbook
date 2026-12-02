import assert from 'node:assert/strict';
import { createKarbonPilotBridge } from '../src/karbonPilotBridge.js';

function event() {
  const listeners=[];
  return {addListener:fn=>listeners.push(fn), emit:async (...args)=>{for(const fn of listeners) await fn(...args);}};
}
let ready=true, calls=0, connections=0, response={protocol:1,available:true,reason:"available"}, time=1000;
const replies=[];
let port;
globalThis.window=globalThis;
globalThis.top=globalThis;
globalThis.location={origin:'https://clockbook.up.railway.app',pathname:'/',search:'',hash:''};
Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});
globalThis.chrome={runtime:{connect(id,options){
  assert.match(id,/^[a-p]{32}$/); assert.equal(options.name,'clockbook-karbon-availability-v1');
  connections++; port={onMessage:event(),onDisconnect:event(),postMessage:msg=>replies.push(msg),disconnect(){this.onDisconnect.emit();}};
  return port;
}}};
const nonce='12345678-1234-4234-8234-123456789abc';
const challenge={type:'availability-challenge',protocol:1,nonce};
const bridge=createKarbonPilotBridge({localStatus:()=>ready?"ready":"monitoring_inactive",checkServer:async()=>{calls++;if(response instanceof Error) throw response;return response;}});
ready=false;
ready=true;location.origin='https://example.invalid';bridge.connectIfNeeded();assert.equal(connections,0);
location.origin='https://clockbook.up.railway.app';ready=false;bridge.connectIfNeeded();bridge.connectIfNeeded();assert.equal(connections,1);await port.onMessage.emit(challenge);assert.equal(replies.at(-1).reason,"monitoring_inactive");assert.equal(calls,0);time+=4000;ready=true;
await port.onMessage.emit({...challenge,type:'start-timer'});await port.onMessage.emit({...challenge,extra:'x'});await port.onMessage.emit({...challenge,nonce:'bad'});assert.equal(calls,0);
await port.onMessage.emit(challenge);assert.deepEqual(replies.at(-1),{type:'availability-response',protocol:1,nonce,available:true,reason:"available"});assert.equal(calls,1);
await port.onMessage.emit(challenge);assert.equal(replies.at(-1).available,false);assert.equal(replies.at(-1).reason,"local_cooldown");assert.equal(calls,1);
time+=4000;ready=false;await port.onMessage.emit(challenge);assert.equal(replies.at(-1).available,false);assert.equal(calls,1);
time+=4000;ready=true;response=new Error('network failure');await port.onMessage.emit(challenge);assert.equal(replies.at(-1).available,false);assert.equal(calls,2);
time+=4000;response={protocol:2,available:true};await port.onMessage.emit(challenge);assert.equal(replies.at(-1).available,false);
await port.onDisconnect.emit();bridge.connectIfNeeded();assert.equal(connections,2);
const count=replies.length;bridge.dispose();await port.onMessage.emit(challenge);bridge.connectIfNeeded();assert.equal(replies.length,count);assert.equal(connections,2);
console.log('PASS: application bridge readiness, origin, protocol, strict schema, throttling, network failure, disconnect, reconnect and disposal');
