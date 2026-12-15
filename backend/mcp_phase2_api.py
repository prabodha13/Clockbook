"""Private, separately gated OAuth-authenticated read endpoint.

Never accepts an employee, tenant, or browser session identifier from the caller.
The gateway passes the employee's original OAuth token for live verification.
"""
import hmac
import json
import time

from fastapi import Request, HTTPException
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
import httpx

import models
from mcp_phase2_contracts import CONTRACTS
from mcp_phase2_reads import execute_read, Unavailable, core

MAX_REQUEST = 32768
MAX_RESPONSE = 1024 * 1024


def denied(status=401):
    return JSONResponse({'error':'unavailable'},status_code=status,headers={'Cache-Control':'no-store'})


def _unique_pairs(pairs):
    result={}
    for k,v in pairs:
        if k in result:raise ValueError('Duplicate field')
        result[k]=v
    return result


def _nonfinite(value):
    raise ValueError('Invalid number')


def parse_request(raw):
    body=json.loads(raw,object_pairs_hook=_unique_pairs,parse_constant=_nonfinite)
    if not isinstance(body,dict) or set(body)!={'tool','arguments'} or not isinstance(body['tool'],str) or body['tool'] not in CONTRACTS:
        raise ValueError('Invalid request')
    name=body['tool']
    # Normalize and validate before entering the operational adapter.
    model=CONTRACTS[name][0].model_validate(body['arguments'])
    return name,model.model_dump(mode='json')


def audit(db,member,tool,outcome):
    db.add(models.AuditEvent(tenant_id=member.tenant_id,actor_member_id=member.id,action='mcp_read',
        entity_type='mcp_phase2',entity_id=None,changes={'source':'mcp','tool':tool if tool in CONTRACTS else 'unknown','outcome':outcome}))
    db.commit()


def actor_scope(member):
    # Internal comparison only; these values are NEVER in responses or metadata.
    return member.tenant_id,member.id,member.user_id,member.pod_id,member.role,member.email


def read_authenticated(factory,resolver,config,claims,raw):
    with factory() as db:
        member=resolver(db,config,claims,int(time.time()),return_member=True)
        if not member:return None,401
        initial=actor_scope(member)
        name=None
        try:
            name,args=parse_request(raw)
            core._enforce_rate_limit(db,f'mcp-read-member:{member.tenant_id}:{member.id}',60,60)
            core._enforce_rate_limit(db,f'mcp-read-tenant:{member.tenant_id}',300,60)
            data=execute_read(db,member,name,args)
            # Do not publish an oversized result even to the trusted gateway.
            if len(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf-8'))>MAX_RESPONSE:
                raise Unavailable()
        except (Unavailable,ValidationError,ValueError,TypeError,HTTPException,SQLAlchemyError,httpx.HTTPError) as exc:
            db.rollback()
            audit(db,member,name,'rejected')
            return None,429 if isinstance(exc,HTTPException) and exc.status_code==429 else 404
        except Exception:
            # Never disclose exception text, internal paths, SQL or configuration.
            db.rollback()
            audit(db,member,name,'failed')
            return None,503
        # Close the initial transaction and recheck the live grant and identity
        # before returning data, including after a slow upstream Karbon read.
        db.rollback()
        with factory() as check_db:
            check=resolver(check_db,config,claims,int(time.time()),return_member=True)
            if not check or actor_scope(check)!=initial:
                audit(db,member,name,'rejected')
                return None,401
        audit(db,member,name,'success')
        return data,200


def register_reads(app,config,inspect_token,session_factory,resolver):
    @app.post('/internal/mcp/read',include_in_schema=False)
    async def read(request:Request):
        service=request.headers.get('X-MCP-Gateway','')
        if not service.isascii() or not hmac.compare_digest(service,config.gateway_secret):return denied()
        auth=request.headers.get('Authorization','')
        if not auth.startswith('Bearer '):return denied()
        token=auth[7:]
        if not token or len(token)>8192 or not token.isascii() or any(c.isspace() for c in token):return denied()
        if request.headers.get('Content-Type','').split(';',1)[0].lower()!='application/json':return denied(415)
        try:
            raw=bytearray()
            async for chunk in request.stream():
                if len(raw)+len(chunk)>MAX_REQUEST:return denied(413)
                raw.extend(chunk)
            claims=await inspect_token(config,token)
            data,status=await run_in_threadpool(read_authenticated,session_factory,resolver,config,claims,bytes(raw))
            if data is None:return denied(status)
            return JSONResponse(data,headers={'Cache-Control':'no-store'})
        except Exception:
            # Errors and outages are fail-closed and intentionally opaque.
            return denied(503)
