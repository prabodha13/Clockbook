import assert from 'node:assert/strict';
import { createKarbonPilotBridge } from '../src/karbonPilotBridge.js';
const event=()=>{let f;return {addListener:x=>f=x,emit:(...args)=>f?.(...args)};};
let jobs=new Map(), id=0, connections=0, port, calls=0;
globalThis.window=globalThis;globalThis.top=globalThis;
globalThis.location={origin:'https://clockbook.up.railway.app',pathname:'/',search:'',hash:''};
globalThis.setTimeout=(f,delay)=>{jobs.set(++id,{f,delay});return id;};
globalThis.clearTimeout=id=>jobs.delete(id);
globalThis.chrome={runtime:{connect(){connections++;return port={onDisconnect:event(),onMessage:event(),disconnect(){this.onDisconnect.emit();},postMessage(){}};}}};
const bridge=createKarbonPilotBridge({localStatus:()=> 'local_lease',checkServer:async()=>{calls++;}});
const run=(delay)=>{assert.equal(jobs.size,1);const [key,job]=jobs.entries().next().value;assert.equal(job.delay,delay);jobs.delete(key);job.f();};
bridge.connectIfNeeded();assert.equal(connections,1);
for(const delay of [1000,3000,10000]){port.onDisconnect.emit();run(delay);}
port.onDisconnect.emit();assert.equal(jobs.size,0);assert.equal(connections,4);
bridge.connectIfNeeded();assert.equal(connections,5);port.onDisconnect.emit();assert.equal(jobs.size,1);
bridge.dispose();assert.equal(jobs.size,0);bridge.connectIfNeeded();assert.equal(connections,5);assert.equal(calls,0);
console.log('PASS: bounded retries, lifecycle recovery, disposal and no server polling');
