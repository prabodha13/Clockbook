"""Fixed proposal tools and read-only draft discovery. Only the normal browser can approve and execute."""
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.fastmcp.exceptions import ToolError
from mcp.types import ToolAnnotations
from mcp_phase2_contracts import CONTRACTS
from mcp_write_contracts import (WRITE_CONTRACTS, WRITE_DESCRIPTIONS, CreateItem, Move,
                                 RequestId, ProposalId, ProposalResult, PendingProposalsResult)
from read_tools import StrictReadMCP
from proposal_transport import remote_proposal, ProposalUnavailable


class StrictProposalMCP(StrictReadMCP):
    contracts={**CONTRACTS,**WRITE_CONTRACTS}


PREPARE=ToolAnnotations(readOnlyHint=False,destructiveHint=False,idempotentHint=True,openWorldHint=True)
RECEIPT=ToolAnnotations(readOnlyHint=True,destructiveHint=False,idempotentHint=True,openWorldHint=False)


def register_proposal_tools(server,endpoint,secret):
    async def call(name,args):
        token=get_access_token()
        if not token:raise ToolError('Proposal unavailable.')
        try:
            return await remote_proposal(endpoint,secret,token.token,name,args)
        except ProposalUnavailable:
            if name=='get_my_pending_proposals':
                raise ToolError('Pending proposals unavailable. Do not assume Plan Studio is empty; retry the read or ask the employee to verify current drafts.') from None
            if name=='prepare_task_creation':
                raise ToolError('Task proposal unavailable. Read get_task_creation_context with the actual work type, task type and task name (or the Karbon work ID). Check the activity against configured task types, and clarify uncertain classifications with the employee. Resolve mandatory template selections, required bank accounts or other validation issues before retrying. Never substitute a different category just to make the proposal succeed.') from None
            raise ToolError('Proposal unavailable. Review the requirements in ClockBook or prepare a new proposal.') from None

    @server.tool(name='prepare_task_creation',description=WRITE_DESCRIPTIONS['prepare_task_creation'],annotations=PREPARE)
    async def prepare_task_creation(request_id:RequestId,tasks:list[CreateItem])->ProposalResult:
        return await call('prepare_task_creation',{'request_id':request_id,'tasks':[t.model_dump(mode='json') for t in tasks]})

    @server.tool(name='prepare_work_plan',description=WRITE_DESCRIPTIONS['prepare_work_plan'],annotations=PREPARE)
    async def prepare_work_plan(request_id:RequestId,moves:list[Move])->ProposalResult:
        return await call('prepare_work_plan',{'request_id':request_id,'moves':[m.model_dump(mode='json') for m in moves]})

    @server.tool(name='execute_approved_action',description=WRITE_DESCRIPTIONS['execute_approved_action'],annotations=RECEIPT)
    async def execute_approved_action(proposal_id:ProposalId)->ProposalResult:
        return await call('execute_approved_action',{'proposal_id':proposal_id})


    @server.tool(name='get_my_pending_proposals',description=WRITE_DESCRIPTIONS['get_my_pending_proposals'],annotations=RECEIPT)
    async def get_my_pending_proposals()->PendingProposalsResult:
        return await call('get_my_pending_proposals',{})
