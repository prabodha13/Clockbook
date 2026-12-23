// Exercise the actual API request layer and App logout handler, including a
// concurrent background 401 delivered while server logout is still pending.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {api,getToken,setToken,clearToken} from '../src/api.js';
const entries=new Map();
globalThis.sessionStorage={getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
globalThis.window=new EventTarget();
let revocations=0;
window.addEventListener('clockbook-session-revoked',()=>revocations++);
const requests=[];
globalThis.fetch=(url,options)=>new Promise(resolve=>requests.push({url,options,resolve}));
const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const start=app.indexOf('  async function handleLogout()');
const end=app.indexOf('  // Keeps the dashboard',start);
assert(start>=0&&end>start);
const noop=()=>{};
let disconnects=0, auth='ready';
const sandbox=vm.createContext({
  api,clearToken,sessionStorage,quickSwitch:{disconnect:()=>disconnects++},
  setAuthState:v=>auth=v,clearNavigation:noop,setView:noop,setNavigationReady:noop,
  writeSessionJson:noop,PENDING_RECOVERY_STORAGE_KEY:'recovery',PENDING_AWAY_STORAGE_KEY:'away',
  clearMeetingAlert:noop,setMeetingTrackPrompt:noop,NO_TRACK_PENDING_KEY:'pending',
  clearNoTrackCountdownStart:noop,setCurrentUser:noop,setWorkspaces:noop,setActiveWorkspaceId:noop,
  setIntegrationStatus:noop,setMembers:noop,setClients:noop,setTemplates:noop,setTasks:noop,setPods:noop,setDataLoading:noop
});
vm.runInContext(app.slice(start,end)+'\nthis.logout=handleLogout;',sandbox);
setToken('previous-session');
const background=api.getTasks().catch(e=>e);
const logout=sandbox.logout();
assert.equal(disconnects,1);
assert.equal(getToken(),null,'browser token cleared before waiting for logout');
assert.equal(auth,'loading');
assert.equal(requests[1].url,'/api/auth/logout');
assert.equal(requests[1].options.headers.Authorization,'Bearer previous-session');
requests[0].resolve(new Response('{"detail":"Session no longer valid"}',{status:401}));
assert.equal((await background).status,401);
assert.equal(revocations,0,'intentional logout must not trigger unexpected revocation');
requests[1].resolve(new Response(null,{status:204}));
await logout;
assert.equal(auth,'login');
// Real unexpected 401s still revoke the current session and invoke the
// Quick Switch trust-forgetting listener, tested by the lifecycle check.
setToken('new-session');
const unexpected=api.getTasks().catch(e=>e);
requests[2].resolve(new Response('{"detail":"Session no longer valid"}',{status:401}));
assert.equal((await unexpected).status,401);
assert.equal(revocations,1);
assert.equal(getToken(),null);
console.log('PASS: logout race preserves remembered trust; unexpected revocation remains enforced');
