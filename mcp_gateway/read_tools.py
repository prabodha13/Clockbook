"""Explicitly registered read-only tools; no generic MCP dispatch tool."""
from typing import Literal
from mcp.server.fastmcp import FastMCP
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.fastmcp.exceptions import ToolError
from mcp.types import ToolAnnotations
from mcp_phase2_contracts import (CONTRACTS, DESCRIPTIONS, Id, Query, State, ClientsPage, TemplatesPage, AccountsPage,
    KarbonPage, TasksPage, PlanPage, ContextResult)
from read_transport import remote_read, ReadUnavailable


class StrictReadMCP(FastMCP):
    """Validate the original MCP argument object before SDK coercion or dropping fields."""
    contracts=CONTRACTS

    async def list_tools(self):
        tools=await super().list_tools()
        # Shared contracts are the source of truth for both advertised schemas.
        return [t.model_copy(update={'inputSchema':self.contracts[t.name][0].model_json_schema(),
                                    'outputSchema':self.contracts[t.name][1].model_json_schema()})
                for t in tools if t.name in self.contracts]

    async def call_tool(self,name,arguments):
        try:
            if name not in self.contracts:raise ValueError()
            validated=self.contracts[name][0].model_validate(arguments).model_dump(mode='json')
            return await super().call_tool(name,validated)
        except Exception:
            # Avoid reflecting attacker-controlled arguments or SDK error details.
            raise ToolError('Requested information is unavailable. Check your access, or retry with a smaller page.') from None


ANNOTATIONS=ToolAnnotations(readOnlyHint=True,destructiveHint=False,idempotentHint=True,openWorldHint=True)


def register_read_tools(server,endpoint,secret):
    async def call(name,args):
        token=get_access_token()
        if not token:raise ToolError('Requested information is unavailable.')
        try:
            return await remote_read(endpoint,secret,token.token,name,args)
        except ReadUnavailable:
            raise ToolError('Requested information is unavailable. Check your access, or retry with a smaller page.') from None

    @server.tool(name='search_clients',description=DESCRIPTIONS['search_clients'],annotations=ANNOTATIONS)
    async def search_clients(query:Query='',limit:int=25,offset:int=0)->ClientsPage:
        return await call('search_clients',dict(query=query,limit=limit,offset=offset))

    @server.tool(name='get_task_templates',description=DESCRIPTIONS['get_task_templates'],annotations=ANNOTATIONS)
    async def get_task_templates(client_id:Id,query:Query='',template_id:Id|None=None,limit:int=5,offset:int=0)->TemplatesPage:
        return await call('get_task_templates',dict(client_id=client_id,query=query,template_id=template_id,limit=limit,offset=offset))

    @server.tool(name='get_client_bank_accounts',description=DESCRIPTIONS['get_client_bank_accounts'],annotations=ANNOTATIONS)
    async def get_client_bank_accounts(client_id:Id,limit:int=25,offset:int=0)->AccountsPage:
        return await call('get_client_bank_accounts',dict(client_id=client_id,limit=limit,offset=offset))

    @server.tool(name='get_my_karbon_work',description=DESCRIPTIONS['get_my_karbon_work'],annotations=ANNOTATIONS)
    async def get_my_karbon_work(client_id:Id|None=None,work_type:Query='',status:Literal['Planned','Ready To Start','In Progress','Waiting']|None=None,overdue_only:bool=False,limit:int=25,offset:int=0)->KarbonPage:
        return await call('get_my_karbon_work',dict(client_id=client_id,work_type=work_type,status=status,overdue_only=overdue_only,limit=limit,offset=offset))

    @server.tool(name='get_my_tasks',description=DESCRIPTIONS['get_my_tasks'],annotations=ANNOTATIONS)
    async def get_my_tasks(client_id:Id|None=None,query:Query='',state:State|None=None,task_id:Id|None=None,limit:int=25,offset:int=0)->TasksPage:
        return await call('get_my_tasks',dict(client_id=client_id,query=query,state=state,task_id=task_id,limit=limit,offset=offset))

    @server.tool(name='get_my_plan',description=DESCRIPTIONS['get_my_plan'],annotations=ANNOTATIONS)
    async def get_my_plan(start_date:str|None=None,end_date:str|None=None,client_id:Id|None=None,limit:int=25,offset:int=0)->PlanPage:
        return await call('get_my_plan',dict(start_date=start_date,end_date=end_date,client_id=client_id,limit=limit,offset=offset))

    @server.tool(name='get_task_creation_context',description=DESCRIPTIONS['get_task_creation_context'],annotations=ANNOTATIONS)
    async def get_task_creation_context(client_id:Id|None=None,template_task_id:Id|None=None,task_type:Query='',karbon_work_id:Id|None=None,previous_task_id:Id|None=None,work_type:Query='',task_name:str='')->ContextResult:
        return await call('get_task_creation_context',dict(client_id=client_id,template_task_id=template_task_id,task_type=task_type,karbon_work_id=karbon_work_id,previous_task_id=previous_task_id,work_type=work_type,task_name=task_name))
