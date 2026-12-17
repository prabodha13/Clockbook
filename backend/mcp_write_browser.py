"""Normal ClockBook browser-only review and confirmation; never registered as MCP tools."""
import os
from fastapi import Depends, HTTPException, Response
from mcp_write_contracts import ProposalId, BrowserApproval, BrowserDraftEdit, PlanProposal, SetupReference, SetupComplete, SetupBank


def proposal_access_available(db,member):
    """Non-secret capability for the existing app-wide integration status."""
    if os.environ.get('CLOCKBOOK_MCP_PHASE34_ENABLED')!='true':
        return False
    try:
        from mcp_write_service import active_grant
        active_grant(db,member)
        return True
    except Exception:
        db.rollback()
        return False


def register(app,core):
    def unavailable():
        return HTTPException(409,'Proposal unavailable, expired or changed. Review your work and prepare a new proposal if needed.')

    @app.get('/api/mcp/proposals/available',include_in_schema=False)
    def availability(response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        return {'available':proposal_access_available(db,member)}

    def handle(db,member,action,identifier,approval=None):
        from mcp_write_service import review,approve,audit,enabled
        if not enabled():raise unavailable()
        try:
            return review(db,member,identifier) if action=='review' else approve(core,db,member,identifier,approval)
        except Exception:
            db.rollback()
            # Never disclose a SQL exception, private role, credential or another
            # employee's identity through a proposal error.
            try:
                audit(db,member,'mcp_proposal_'+action,'rejected');db.commit()
            except Exception:
                db.rollback()
            raise unavailable() from None

    @app.get('/api/mcp/proposals/pending',include_in_schema=False)
    def list_pending(response:Response,details:bool=False,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        from mcp_write_service import pending_proposals
        try:
            return pending_proposals(db,member,details=details)
        except Exception:
            db.rollback()
            raise unavailable() from None

    @app.post('/api/mcp/proposals/plan',include_in_schema=False)
    def stage_existing_work(payload:PlanProposal,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        from mcp_write_service import prepare_browser_plan, audit
        try:
            return prepare_browser_plan(core,db,member,payload)
        except Exception:
            db.rollback()
            try:
                audit(db,member,'mcp_proposal_browser_prepare','rejected');db.commit()
            except Exception:
                db.rollback()
            raise unavailable() from None

    @app.get('/api/mcp/proposals/{proposal_id}',include_in_schema=False)
    def read_proposal(proposal_id:ProposalId,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        return handle(db,member,'review',proposal_id)

    @app.post('/api/mcp/proposals/{proposal_id}/approve',include_in_schema=False)
    def approve_proposal(proposal_id:ProposalId,payload:BrowserApproval,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        return handle(db,member,'approve',proposal_id,payload)


    @app.post('/api/mcp/proposals/{proposal_id}/draft',include_in_schema=False)
    def edit_proposal(proposal_id:ProposalId,payload:BrowserDraftEdit,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        response.headers['Cache-Control']='no-store'
        from mcp_write_service import edit_draft, audit
        try:
            return edit_draft(core,db,member,proposal_id,payload)
        except Exception:
            db.rollback()
            try:
                audit(db,member,'mcp_proposal_edit','rejected',proposal_id);db.commit()
            except Exception:
                db.rollback()
            raise unavailable() from None

    def setup_action(db,member,identifier,payload,action):
        try:
            return action(core,db,member,identifier,payload)
        except Exception:
            db.rollback()
            raise HTTPException(409,'Template setup unavailable or changed. Refresh Plan Studio and check the selected template, tasks and bank accounts.') from None

    @app.post('/api/mcp/proposals/{proposal_id}/setup/context',include_in_schema=False)
    def template_context(proposal_id:ProposalId,payload:SetupReference,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        from mcp_template_setup import context
        response.headers['Cache-Control']='no-store'
        return setup_action(db,member,proposal_id,payload,context)

    @app.post('/api/mcp/proposals/{proposal_id}/setup/complete',include_in_schema=False)
    def template_complete(proposal_id:ProposalId,payload:SetupComplete,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        from mcp_template_setup import complete
        response.headers['Cache-Control']='no-store'
        return setup_action(db,member,proposal_id,payload,complete)

    @app.post('/api/mcp/proposals/{proposal_id}/setup/bank-account',include_in_schema=False)
    def template_bank(proposal_id:ProposalId,payload:SetupBank,response:Response,member=Depends(core.get_current_member),db=Depends(core.get_db)):
        from mcp_template_setup import add_bank
        response.headers['Cache-Control']='no-store'
        return setup_action(db,member,proposal_id,payload,add_bank)
