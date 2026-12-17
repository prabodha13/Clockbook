"""Private OAuth-authenticated proposal preparation and receipt lookup only."""
import hmac
import json
import time
from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from mcp_phase1_identity import validate_claims, subject_key
from mcp_phase2_api import _unique_pairs, _nonfinite, denied, MAX_REQUEST, MAX_RESPONSE
from mcp_write_contracts import WRITE_CONTRACTS
from mcp_write_service import prepare, receipt, model_pending_proposals, audit, enabled
from mcp_write_actions import reads, require


def parse(raw):
    body=json.loads(raw,object_pairs_hook=_unique_pairs,parse_constant=_nonfinite)
    require(isinstance(body,dict) and set(body)=={'tool','arguments'} and isinstance(body['tool'],str) and body['tool'] in WRITE_CONTRACTS)
    tool=body['tool']
    return tool,WRITE_CONTRACTS[tool][0].model_validate(body['arguments']).model_dump(mode='json')


def authenticated(factory,resolver,config,claims,raw):
    if not enabled():return None,403
    valid=validate_claims(claims,config,int(time.time()))
    if not valid:return None,401
    sub,issued,expires=valid
    with factory() as db:
        member=resolver(db,config,claims,int(time.time()),return_member=True)
        if not member:return None,401
        try:
            tool,args=parse(raw)
            if tool=='execute_approved_action':
                reads.core._enforce_rate_limit(db,f'mcp-receipt-member:{member.tenant_id}:{member.id}',30,60)
                data=receipt(db,member,args['proposal_id'])
            elif tool=='get_my_pending_proposals':
                reads.core._enforce_rate_limit(db,f'mcp-pending-member:{member.tenant_id}:{member.id}',30,60)
                reads.core._enforce_rate_limit(db,f'mcp-pending-tenant:{member.tenant_id}',120,60)
                data=model_pending_proposals(db,member,grant_key=subject_key(config.issuer,sub),issued=issued,expires=expires)
                audit(db,member,'mcp_proposal_list','success');db.commit()
            else:
                data=prepare(reads.core,db,member,tool,args,subject_key(config.issuer,sub),issued,expires)
            if len(json.dumps(data,ensure_ascii=False).encode('utf-8'))>MAX_RESPONSE:return None,503
            return data,200
        except Exception:
            db.rollback()
            try:
                audit(db,member,'mcp_proposal_request','rejected');db.commit()
            except Exception:
                db.rollback()
            return None,409


def register_proposals(app,config,inspect_token,session_factory,resolver):
    @app.post('/internal/mcp/proposal',include_in_schema=False)
    async def proposal(request:Request):
        if not enabled():return denied(403)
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
            data,status=await run_in_threadpool(authenticated,session_factory,resolver,config,claims,bytes(raw))
            return JSONResponse(data,headers={'Cache-Control':'no-store'}) if data is not None else denied(status)
        except Exception:
            return denied(503)
