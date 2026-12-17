"""Browser-only, invitation-gated Keycloak identity linking.

The OAuth authorization code is exchanged by ClockBook against its configured
HTTPS realm token endpoint. No OAuth token is accepted from the browser, no
operational MCP access is created until an authorised administrator grants it.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import Depends, HTTPException, Response
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

import models as m
from database import get_db
from mcp_phase1_policy import (setting, write_setting, lock_workspace, member_grants,
                              bump_revision, policy_audit)

# Do not import the identity application (it constructs an independent FastAPI service).
GRANT_PREFIX = 'mcp_phase1_grant_'
INVITE_PREFIX = 'mcp_enrollment_invite_'
ATTEMPT_PREFIX = 'mcp_enrollment_attempt_'
INVITE_TTL = 7 * 86400
ATTEMPT_TTL = 600


# Fixed diagnostic codes only. Never include provider response bodies, credentials,
# subject identifiers, user emails, authorization codes or state values in errors.
DIAGNOSTICS = {
    'CONFIG': 'Identity linking is not configured for this deployment.',
    'ACCOUNT': 'Your ClockBook account could not be verified.',
    'SESSION': 'Your ClockBook session has changed or expired. Sign in again.',
    'INVITE': 'The invitation is no longer available. Ask your administrator.',
    'ATTEMPT': 'Verification has expired or was replaced. Start again from ClockBook.',
    'STATE': 'Verification could not be matched to this browser session. Start again.',
    'TOKEN-REQUEST': 'The identity provider rejected the verification request.',
    'TOKEN-RESPONSE': 'The identity provider returned an invalid verification response.',
    'TOKEN-FORMAT': 'The verification token format is not accepted.',
    'ISSUER': 'The identity provider does not match the configured provider.',
    'AUDIENCE': 'The verification token is not intended for ClockBook enrollment.',
    'NONCE': 'The verification token could not be matched to this attempt.',
    'TOKEN-TIME': 'The verification token is expired or outside the accepted time window.',
    'AUTH-TIME': 'A recent sign-in could not be confirmed.',
    'EMAIL-VERIFIED': 'The identity provider has not confirmed your email as verified.',
    'EMAIL-MATCH': 'Sign in with the same work email you use in ClockBook.',
    'SUBJECT': 'The identity provider did not return a valid account identity.',
    'USERINFO-REQUEST': 'The identity provider could not confirm your account details.',
    'USERINFO-RESPONSE': 'The identity provider returned invalid account details.',
    'USERINFO-SUBJECT': 'The identity provider returned inconsistent account details.',
    'USERINFO-VERIFIED': 'The identity provider account details do not confirm a verified email.',
    'USERINFO-EMAIL': 'The confirmed work email does not match ClockBook.',
    'PROVIDER-UNREACHABLE': 'ClockBook could not reach the identity provider.',
    'LINK-UNAVAILABLE': 'Identity linking could not be completed. Ask your administrator.',
}


def unavailable(reason='LINK-UNAVAILABLE'):
    if reason not in DIAGNOSTICS: reason='LINK-UNAVAILABLE'
    logging.getLogger(__name__).warning('mcp_enrollment_failed code=MCP-LINK-%s', reason)
    return HTTPException(409, f'{DIAGNOSTICS[reason]} [MCP-LINK-{reason}]',
                         headers={'Cache-Control':'no-store'})


def config():
    if os.getenv('CLOCKBOOK_MCP_ENROLLMENT_ENABLED') != 'true':
        return None
    issuer = os.getenv('CLOCKBOOK_MCP_ISSUER', '')
    client = os.getenv('CLOCKBOOK_MCP_ENROLLMENT_CLIENT', '')
    redirect = os.getenv('CLOCKBOOK_MCP_ENROLLMENT_REDIRECT_URI', '')
    def valid(url):
        u = urlsplit(url)
        return u.scheme == 'https' and u.hostname and not (u.username or u.password or u.query or u.fragment)
    try:
        if not (valid(issuer) and valid(redirect) and issuer == issuer.rstrip('/') and
                urlsplit(redirect).path == '/mcp-link/callback' and client and
                client != os.getenv('CLOCKBOOK_MCP_OAUTH_CLIENT') and
                client != os.getenv('CLOCKBOOK_MCP_INTROSPECTION_CLIENT')):
            return None
    except ValueError:
        return None
    return issuer, client, redirect


def now():
    return int(time.time())


def obj(row):
    try:
        value = json.loads(row.value) if row else None
        return value if isinstance(value, dict) else {}
    except (ValueError, TypeError):
        return {}


def invitation(db, member):
    data = obj(setting(db, member.tenant_id, INVITE_PREFIX + member.id))
    if data.get('user_id') == member.user_id and type(data.get('expires')) is int and data['expires'] > now() and isinstance(data.get('id'), str):
        return data
    return {}


def invite_employee(db, member, enabled):
    key = INVITE_PREFIX + member.id
    if enabled:
        write_setting(db, member.tenant_id, key, json.dumps({'id':secrets.token_urlsafe(32),
            'user_id':member.user_id, 'expires':now()+INVITE_TTL}))
    else:
        row = setting(db, member.tenant_id, key)
        if row: db.delete(row)
    attempt = setting(db, member.tenant_id, ATTEMPT_PREFIX+member.id)
    if attempt: db.delete(attempt)


def active_member(db, member, *, lock=False):
    q=db.query(m.Member).filter_by(tenant_id=member.tenant_id,id=member.id).populate_existing()
    if lock:q=q.with_for_update()
    actual=q.first()
    if not actual or not actual.user_id or actual.user_id!=member.user_id:
        raise unavailable('ACCOUNT')
    q=db.query(m.User).filter_by(id=actual.user_id,status='active').populate_existing()
    if lock:q=q.with_for_update()
    user=q.first()
    if not user or not user.email or actual.email and actual.email.strip().casefold()!=user.email.strip().casefold():
        raise unavailable('ACCOUNT')
    return actual,user


def session_binding(db, member, *, lock=False):
    token, instance = db.info.get('session_token'), db.info.get('clockbook_instance_id')
    if not token or not instance: raise unavailable('SESSION')
    q=db.query(m.Session).filter_by(token=token,tenant_id=member.tenant_id,member_id=member.id,
                                  user_id=member.user_id,instance_id=instance).populate_existing()
    if lock:q=q.with_for_update()
    if not q.first():raise unavailable('SESSION')
    return hashlib.sha256(json.dumps([token,instance],separators=(',',':')).encode()).hexdigest()


def self_status(db, member):
    if not config():return {'available':False}
    try:
        actual,_=active_member(db,member)
        invite=invitation(db,actual)
        if not invite or member_grants(db,actual.tenant_id).get(actual.id):
            return {'available':False}
        return {'available':True,'invitation_ref':hashlib.sha256(invite['id'].encode()).hexdigest()}
    except HTTPException:
        return {'available':False}


def start(db, member):
    cfg=config()
    if not cfg or not lock_workspace(db,member.tenant_id):raise unavailable('CONFIG')
    actual,user=active_member(db,member,lock=True)
    session=session_binding(db,actual,lock=True)
    invite=invitation(db,actual)
    if not invite or member_grants(db,actual.tenant_id).get(actual.id):raise unavailable('INVITE')
    issuer,client,redirect=cfg
    verifier=secrets.token_urlsafe(48)
    state=secrets.token_urlsafe(32)
    nonce=secrets.token_urlsafe(32)
    challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    data=dict(state=state,nonce=nonce,verifier=verifier,session=session,invitation=invite['id'],
              user_id=user.id,email=user.email.strip().casefold(),expires=now()+ATTEMPT_TTL,
              config=list(cfg))
    write_setting(db,actual.tenant_id,ATTEMPT_PREFIX+actual.id,json.dumps(data))
    db.commit()
    return {'url':issuer+'/protocol/openid-connect/auth?'+urlencode(dict(client_id=client,redirect_uri=redirect,
        response_type='code',scope='openid email',state=state,nonce=nonce,code_challenge=challenge,
        code_challenge_method='S256',prompt='login',max_age=0))}


def decode_part(part):
    return json.loads(base64.urlsafe_b64decode(part+'='*(-len(part)%4)))


def exchange(cfg, code, data):
    """OIDC Core 3.1.3.7: direct TLS token response from the pinned issuer
    permits validation using the TLS server instead of JWT signature checking.
    The browser never supplies an ID token. Verify all relevant claims and
    cross-check the subject with the issuer's TLS userinfo endpoint."""
    issuer,client,redirect=cfg
    with httpx.Client(timeout=8,follow_redirects=False,trust_env=False) as http:
        r=http.post(issuer+'/protocol/openid-connect/token',data=dict(grant_type='authorization_code',
            client_id=client,redirect_uri=redirect,code=code,code_verifier=data['verifier']))
        if r.status_code!=200:raise unavailable('TOKEN-REQUEST')
        if len(r.content)>65536:raise unavailable('TOKEN-RESPONSE')
        try:body=r.json()
        except (ValueError,TypeError):raise unavailable('TOKEN-RESPONSE') from None
        if not isinstance(body,dict):raise unavailable('TOKEN-RESPONSE')
        token=body.get('id_token')
        access=body.get('access_token')
        if (not isinstance(body.get('token_type'),str) or body['token_type'].casefold()!='bearer' or
            not isinstance(token,str) or not isinstance(access,str) or not access or len(token)>16384 or len(access)>16384):
            raise unavailable('TOKEN-RESPONSE')
        parts=token.split('.')
        if len(parts)!=3 or not parts[2]:raise unavailable('TOKEN-FORMAT')
        try:header,claims=decode_part(parts[0]),decode_part(parts[1])
        except (ValueError,TypeError):raise unavailable('TOKEN-FORMAT') from None
        if (not isinstance(header,dict) or not isinstance(claims,dict) or
            header.get('alg') not in ('RS256','RS384','RS512','PS256','PS384','PS512','ES256','ES384','ES512')):
            raise unavailable('TOKEN-FORMAT')
        n=now()
        if claims.get('iss')!=issuer:raise unavailable('ISSUER')
        if claims.get('aud') not in (client,[client]) or claims.get('azp',client)!=client:raise unavailable('AUDIENCE')
        if claims.get('nonce')!=data['nonce']:raise unavailable('NONCE')
        if (type(claims.get('iat')) is not int or type(claims.get('exp')) is not int or
            not n-ATTEMPT_TTL<=claims['iat']<=n+30 or not n<claims['exp']<=n+ATTEMPT_TTL or
            ('nbf' in claims and (type(claims['nbf']) is not int or claims['nbf']>n+30))):
            raise unavailable('TOKEN-TIME')
        if type(claims.get('auth_time')) is not int or not n-ATTEMPT_TTL<=claims['auth_time']<=n+30:
            raise unavailable('AUTH-TIME')
        if claims.get('email_verified') is not True:raise unavailable('EMAIL-VERIFIED')
        if not isinstance(claims.get('email'),str) or claims['email'].strip().casefold()!=data['email']:
            raise unavailable('EMAIL-MATCH')
        sub=claims.get('sub')
        if not isinstance(sub,str) or not sub.strip() or len(sub)>512:raise unavailable('SUBJECT')
        info=http.get(issuer+'/protocol/openid-connect/userinfo',headers={'Authorization':'Bearer '+access})
        if info.status_code!=200:raise unavailable('USERINFO-REQUEST')
        if len(info.content)>65536:raise unavailable('USERINFO-RESPONSE')
        try:identity=info.json()
        except (ValueError,TypeError):raise unavailable('USERINFO-RESPONSE') from None
        if not isinstance(identity,dict):raise unavailable('USERINFO-RESPONSE')
        if identity.get('sub')!=sub:raise unavailable('USERINFO-SUBJECT')
        if identity.get('email_verified') is not True:raise unavailable('USERINFO-VERIFIED')
        if not isinstance(identity.get('email'),str) or identity['email'].strip().casefold()!=data['email']:
            raise unavailable('USERINFO-EMAIL')
        return sub


def finish(db, member, state, code):
    cfg=config()
    if not cfg or not lock_workspace(db,member.tenant_id):raise unavailable('CONFIG')
    actual,user=active_member(db,member,lock=True)
    session=session_binding(db,actual,lock=True)
    row=setting(db,actual.tenant_id,ATTEMPT_PREFIX+actual.id)
    data=obj(row);invite=invitation(db,actual)
    if not invite:raise unavailable('INVITE')
    if (not row or data.get('invitation')!=invite['id'] or data.get('config')!=list(cfg) or
        type(data.get('expires')) is not int or data['expires']<=now()):
        raise unavailable('ATTEMPT')
    if data.get('session')!=session:raise unavailable('SESSION')
    if data.get('user_id')!=user.id or data.get('email')!=user.email.strip().casefold():
        raise unavailable('ACCOUNT')
    if not isinstance(data.get('state'),str) or not hmac.compare_digest(data['state'],state):
        raise unavailable('STATE')
    # Consume before the network request. Replay and parallel completion fail closed.
    db.delete(row);db.commit()
    try:sub=exchange(cfg,code,data)
    except httpx.HTTPError:raise unavailable('PROVIDER-UNREACHABLE') from None
    except (ValueError,TypeError,KeyError,AttributeError):raise unavailable('TOKEN-RESPONSE') from None
    key=GRANT_PREFIX+hashlib.sha256(json.dumps([cfg[0],sub],separators=(',',':')).encode()).hexdigest()
    # Same global subject lock as the operator provisioning tool; lock order is subject then workspace.
    if db.bind.dialect.name=='postgresql':
        lock_id=int.from_bytes(hashlib.sha256(key.encode()).digest()[:8],'big',signed=True)
        db.execute(text('SELECT pg_advisory_xact_lock(:key)'),{'key':lock_id})
    if not lock_workspace(db,member.tenant_id):raise unavailable('CONFIG')
    actual,user=active_member(db,member,lock=True)
    if (data['expires']<=now() or session_binding(db,actual,lock=True)!=session or invitation(db,actual).get('id')!=data['invitation'] or
        user.email.strip().casefold()!=data['email'] or member_grants(db,actual.tenant_id).get(actual.id)):
        raise unavailable()
    # Global uniqueness check only; never expose the other tenant or subject.
    if db.query(m.TenantSetting.id).filter_by(key=key).execution_options(skip_tenant_scope=True).first():
        logging.getLogger(__name__).warning('mcp_enrollment_failed internal=binding_conflict')
        raise unavailable()
    write_setting(db,actual.tenant_id,key,json.dumps(dict(member_id=actual.id,user_id=user.id,
        enabled=False,write_enabled=False,not_before=now()+1)))
    invite_employee(db,actual,False)
    bump_revision(db,actual.tenant_id)
    policy_audit(db,actual.tenant_id,actual.id,'bind',actual.id,'verified_browser_enrollment')
    db.commit()
    return {'linked':True}


class Complete(BaseModel):
    model_config=ConfigDict(extra='forbid')
    state:str=Field(min_length=20,max_length=128,pattern=r'^[A-Za-z0-9_-]+$')
    code:str=Field(min_length=1,max_length=4096)


# Fixed callback document; no third-party resources, no tokens embedded, no user HTML.
CALLBACK = r"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClockBook account linking</title>
<h2>ClockBook account linking</h2><p id="status" role="status">Verifying your identity…</p><p id="reference"></p><a href="/">Return to ClockBook</a>
<script nonce="__NONCE__">
(async()=>{const p=new URLSearchParams(location.search);history.replaceState(null,'',location.pathname);
const status=document.getElementById('status'),reference=document.getElementById('reference');
const messages=__MESSAGES__;
const fail=(reason,message)=>{status.textContent=message||messages[reason]||'Identity could not be linked. Return to ClockBook and try again, or ask your administrator.';reference.textContent='Reference: MCP-LINK-'+reason;};
try{
if(p.has('error'))return fail('PROVIDER-CANCELLED','The sign-in provider did not complete verification. Return to ClockBook and retry.');
const token=sessionStorage.getItem('clockbook-token'),instance=sessionStorage.getItem('clockbook-instance-id');
if(!token||!instance)return fail('BROWSER-SESSION','The original ClockBook browser session was not found. Return to ClockBook and start verification in the same tab.');
if(!p.get('code')||!p.get('state'))return fail('CALLBACK','The sign-in response was incomplete. Start again from ClockBook.');
const r=await fetch('/api/integrations/mcp/enrollment/complete',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'X-ClockBook-Instance':instance},body:JSON.stringify({code:p.get('code'),state:p.get('state')})});
if(r.ok){status.textContent='Identity verified. Ask your administrator to authorise MCP access.';return;}
if(r.status===401)return fail('SESSION');
if(r.status===429)return fail('RATE-LIMIT','Too many verification attempts. Wait 10 minutes before trying again.');
if(r.status===409){let body;try{body=await r.json();}catch{}
const match=typeof body?.detail==='string'&&body.detail.match(/\[MCP-LINK-([A-Z-]+)\]$/);
if(match&&Object.hasOwn(messages,match[1]))return fail(match[1]);}
return fail('HTTP-'+r.status);
}catch{return fail('BROWSER-REQUEST','Could not complete the verification request. Return to ClockBook and retry.');}})();
</script></html>""".replace('__MESSAGES__',json.dumps(DIAGNOSTICS))


def register(app,get_current_member,rate_limit):
    @app.get('/api/integrations/mcp/enrollment',include_in_schema=False)
    def get_enrollment(response:Response,member=Depends(get_current_member),db=Depends(get_db)):
        response.headers['Cache-Control']='no-store'
        return self_status(db,member)

    @app.post('/api/integrations/mcp/enrollment/start',include_in_schema=False)
    def begin(response:Response,member=Depends(get_current_member),db=Depends(get_db)):
        response.headers['Cache-Control']='no-store'
        rate_limit(db,f'mcp-enrollment-start:{member.tenant_id}:{member.id}',5,600)
        return start(db,member)

    @app.post('/api/integrations/mcp/enrollment/complete',include_in_schema=False)
    def complete(payload:Complete,response:Response,member=Depends(get_current_member),db=Depends(get_db)):
        response.headers['Cache-Control']='no-store'
        rate_limit(db,f'mcp-enrollment-complete:{member.tenant_id}:{member.id}',5,600)
        return finish(db,member,payload.state,payload.code)

    @app.get('/mcp-link/callback',include_in_schema=False)
    def callback():
        nonce=secrets.token_urlsafe(24)
        return HTMLResponse(CALLBACK.replace('__NONCE__',nonce),headers={'Cache-Control':'no-store',
            'Referrer-Policy':'no-referrer','Content-Security-Policy':f"default-src 'none'; script-src 'nonce-{nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
            'X-Content-Type-Options':'nosniff'})
