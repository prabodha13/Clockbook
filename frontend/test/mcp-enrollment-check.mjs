import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');
const app=source('App.jsx'),settings=source('McpSettings.jsx'),api=source('api.js');
assert.match(app,/MANAGE_MCP_ACCESS: "manage_mcp_access"/);
assert.match(app,/currentUser\?\.role === "admin" && hasAdditionalPermission\(currentUser, ACCESS_PERMISSION\.MANAGE_MCP_ACCESS\)/);
assert.match(app,/canManageMcpAccess && activeWorkspaceId/);
assert.match(app,/const demoMcpAdmin = realIsSuperAdmin && viewMode === "admin"/);
assert.doesNotMatch(app,/const canManageMcpAccess = [^;]*!realIsSuperAdmin/);
assert.match(app,/demoAdmin=\{demoMcpAdmin\}/);
assert.match(app,/mcp-settings:\$\{activeWorkspaceId\}:\$\{demoMcpAdmin\}/);
assert.match(settings,/api.getMcpPolicy\(workspaceId,demoAdmin\)/);
assert.match(settings,/api.saveMcpPolicy\(workspaceId, change,demoAdmin\)/);
assert.match(settings,/demoAdmin && result\?\.can_manage_workspace !== false/);
assert.match(settings,/!demoAdmin&&policy.can_manage_workspace&&<label/);
assert.equal((api.match(/\?demo_admin=true/g)||[]).length>=2,true);
assert.match(app,/checkbox\(ACCESS_PERMISSION\.MANAGE_MCP_ACCESS, "Manage MCP access"/);
assert.match(settings,/!policy.can_manage_workspace/);
assert.match(settings,/change\('invite',!e.invited,e\)/);
assert.match(settings,/e.identity_ready\|\|e.can_revoke/);
assert.match(settings,/e.authorized&&<label/);
assert.match(settings,/change\('write',event.target.checked,e\)/);
assert.match(settings,/api.startMcpEnrollment\(\)/);
assert.match(settings,/if\(!alive.current\|\|token!==getToken\(\)\)return/);
assert.match(settings,/window.location.assign\(result.url\)/);
assert.match(settings,/new URL\(redirect\).origin!==window.location.origin/);
assert.match(settings,/window.setInterval\(check,60000\)/);
assert.match(settings,/document.visibilityState==='hidden'/);
assert.match(settings,/window.clearInterval\(interval\)/);
assert.match(settings,/until:Date.now\(\)\+30\*60000/);
assert.match(settings,/className="cb-notice"/);
assert.match(settings,/onClick=\{later\}>Not now/);
assert.match(app,/<McpEnrollmentNotice key=/);
assert.doesNotMatch(app,/McpEnrollmentButton/);
assert.match(settings,/if\(!notice\)return null/);
assert.match(api,/\/integrations\/mcp\/enrollment\/start/);
console.log('PASS: delegated permission visibility, automatic invitation notice, explicit authorisation and proposal controls');

// Exercise callback diagnostics in a simulated browser with no real secrets.
const {runInNewContext}=await import('node:vm');
const enrollment=readFileSync(new URL('../../backend/mcp_enrollment.py',import.meta.url),'utf8');
const html=enrollment.match(/CALLBACK = r"""([\s\S]*?)"""/)[1];
const script=html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1].replace('__MESSAGES__',JSON.stringify({
  'SESSION':'Sign in again.', 'EMAIL-VERIFIED':'Email verification required.'
}));
async function callback({search='?code=private-test-code&state=private-test-state',haveSession=true,status=200,body={}}={}){
  const labels={status:{textContent:''},reference:{textContent:''}};
  let sent=0,cleaned=false;
  await runInNewContext(script,{
    URLSearchParams,location:{search,pathname:'/mcp-link/callback'},
    history:{replaceState:(_a,_b,path)=>{assert.equal(path,'/mcp-link/callback');cleaned=true;}},
    document:{getElementById:id=>labels[id]},
    sessionStorage:{getItem:()=>haveSession?'test-browser-session':null},
    fetch:async (path,options)=>{
      sent++;assert.equal(path,'/api/integrations/mcp/enrollment/complete');
      assert.equal(options.cache,'no-store');
      return {ok:status===200,status,json:async()=>body};
    }
  });
  assert.equal(cleaned,true);
  assert.doesNotMatch(labels.status.textContent+labels.reference.textContent,/private-test-code|private-test-state|private-provider-response/);
  return {message:labels.status.textContent,reference:labels.reference.textContent,sent};
}
assert.equal((await callback()).message,'Identity verified. Ask your administrator to authorise MCP access.');
assert.equal((await callback({haveSession:false})).reference,'Reference: MCP-LINK-BROWSER-SESSION');
assert.equal((await callback({search:'?error=private-provider-response'})).sent,0);
assert.equal((await callback({search:'?code=private-test-code'})).reference,'Reference: MCP-LINK-CALLBACK');
assert.equal((await callback({status:401})).reference,'Reference: MCP-LINK-SESSION');
assert.equal((await callback({status:429})).reference,'Reference: MCP-LINK-RATE-LIMIT');
assert.equal((await callback({status:409,body:{detail:'private-provider-response [MCP-LINK-EMAIL-VERIFIED]'}})).message,'Email verification required.');
assert.equal((await callback({status:409,body:{detail:'private-provider-response [MCP-LINK-UNKNOWN]'}})).reference,'Reference: MCP-LINK-HTTP-409');
console.log('PASS: callback success, browser/session/provider failures and allowlisted diagnostics without secret echo');
