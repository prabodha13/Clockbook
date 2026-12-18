"""Closed employee-facing proposal contracts. No operational API or admin fields."""
from datetime import date
from typing import Annotated, Literal
from pydantic import Field, AfterValidator, model_validator, field_validator, model_serializer
from mcp_phase2_contracts import Closed, Id, Text, Period, clean_projection, AccountLabel, CalendarDate, TASK_CLASSIFICATION_GUIDANCE


def valid_day(v):
    d = date.fromisoformat(v)
    if not 1900 <= d.year <= 2100:
        raise ValueError('Invalid date')
    return v


Day = Annotated[CalendarDate, AfterValidator(valid_day)]
Name = Annotated[str, Field(min_length=1, max_length=240), AfterValidator(clean_projection)]
Choice = Annotated[str, Field(min_length=1, max_length=160), AfterValidator(clean_projection)]
ProposalId = Annotated[str, Field(pattern=r'^mcp_[a-f0-9]{32}$')]
Digest = Annotated[str, Field(pattern=r'^[a-f0-9]{64}$')]
RequestId = Annotated[Id, Field(min_length=8, max_length=100)]


class PeriodSelection(Closed):
    type: Period
    year: int | None = Field(default=None, ge=1900, le=2100)
    number: int | None = Field(default=None, ge=1, le=53)
    start: Day | None = None
    end: Day | None = None


class CreateFields(Closed):
    client_id: Id
    work_role: Choice = Field(description="Exact configured role appropriate to the activity; use the selected template task role when applicable.")
    task_type: Choice = Field(description="Exact configured type for the actual activity, or the type of the selected template task. Do not classify by keyword alone.")
    template_task_id: Id | None = None
    bank_account_id: Id | None = None
    period: PeriodSelection | None = None
    planned_date: Day | None = None


class Ordinary(CreateFields):
    kind: Literal['ordinary']
    name: Name | None = Field(default=None, description="Accurate name for the activity requested by the employee.")
    work_type: Choice | None = Field(default=None, description="Actual work category checked against creation context. Resolve classification ambiguity before proposing.")

    @model_serializer(mode='wrap')
    def serialize_ordinary(self, handler):
        # Keep the canonical payload and request hash stable for pre-update
        # proposals that do not specify a work type.
        value = handler(self)
        if self.work_type is None:
            value.pop('work_type', None)
        return value

    @model_validator(mode='after')
    def selection(self):
        if not self.template_task_id and (not self.name or not self.name.strip()):
            raise ValueError('Task name required')
        return self


class KarbonImport(CreateFields):
    kind: Literal['karbon_import']
    karbon_work_id: Id
    expected_deadline: Day | None


class Continuation(Closed):
    kind: Literal['continuation']
    previous_task_id: Id
    planned_date: Day | None = None


class TemplateSetup(Closed):
    """An unresolved, non-executable work request; browser setup required."""
    kind: Literal['template_setup']
    client_id: Id
    work_type: Choice | None = None
    name: Name | None = None
    planned_date: Day | None = None
    karbon_work_id: Id | None = None
    expected_deadline: Day | None = None

    @model_validator(mode='after')
    def source(self):
        if not self.karbon_work_id and (not self.work_type or not self.name or self.expected_deadline):
            raise ValueError('Ordinary setup requires the actual work type and name')
        return self


CreateItem = Annotated[Ordinary | KarbonImport | Continuation | TemplateSetup, Field(discriminator='kind')]


class CreateProposal(Closed):
    request_id: RequestId
    tasks: list[CreateItem] = Field(min_length=1, max_length=10)

    @model_validator(mode='after')
    def setup_is_single(self):
        if any(isinstance(t, TemplateSetup) for t in self.tasks) and len(self.tasks) != 1:
            raise ValueError('Prepare each unresolved work item as its own proposal')
        return self


class Move(Closed):
    task_id: Id
    expected_planned_date: Day | None
    new_planned_date: Day | None


class PlanProposal(Closed):
    request_id: RequestId
    moves: list[Move] = Field(min_length=1, max_length=10)

    @model_validator(mode='after')
    def unique(self):
        if len({m.task_id for m in self.moves}) != len(self.moves):
            raise ValueError('Duplicate task selection')
        return self


class ReceiptRequest(Closed):
    proposal_id: ProposalId


class ProposalItem(Closed):
    operation: Literal['create','import','continue','move','configure']
    client_id: Id
    client_name: Text
    name: Text
    work_role: Text
    task_type: Text
    task_id: Id | None = None
    previous_task_id: Id | None = None
    karbon_work_id: Id | None = None
    karbon_title: Text | None = None
    karbon_status: Text | None = None
    karbon_work_type: Text | None = None
    karbon_start_date: Day | None = None
    deadline: Day | None = None
    original_deadline: Day | None = None
    previous_planned_date: Day | None = None
    planned_date: Day | None = None
    template_task_id: Id | None = None
    template_name: Text | None = None
    template_policy: Literal['unmapped','mandatory','suggested'] = 'unmapped'
    bank_account_id: Id | None = None
    bank_account_label: AccountLabel | None = None
    period: PeriodSelection | None = None
    period_required_at_completion: bool = False
    allowed_period_types: list[Period] = Field(default_factory=list, max_length=8)
    metric_label: Text = ''
    requires_outstanding_confirmation: bool = False
    after_deadline: bool = False


class ResultItem(Closed):
    task_id: Id
    planned_date: Day | None


class ProposalResult(Closed):
    proposal_id: ProposalId
    status: Literal['awaiting_confirmation','executed','expired']
    expires_at: int
    items: list[ProposalItem] = Field(max_length=10)
    results: list[ResultItem] = Field(default_factory=list, max_length=10)
    instruction: Literal['Review and approve this proposal in ClockBook Planner.','Complete template setup in ClockBook Plan Studio before approving.','This proposal has been executed.','This proposal expired. Prepare a new proposal.']


# A zero-argument, employee-bound read. This is not the browser approval
# payload: no digest, request IDs, token bindings, or approval capability.
class PendingProposalsRequest(Closed):
    pass


class PendingProposalItem(Closed):
    operation: Literal['create','import','continue','move','configure']
    client_id: Id
    client_name: Text
    name: Text
    work_role: Text
    task_type: Text
    task_id: Id | None = None
    previous_task_id: Id | None = None
    karbon_work_id: Id | None = None
    template_task_id: Id | None = None
    bank_account_id: Id | None = None
    period: PeriodSelection | None = None
    previous_planned_date: Day | None = None
    planned_date: Day | None = None
    deadline: Day | None = None
    group_index: int = Field(ge=0, le=9)


class PendingProposal(Closed):
    proposal_id: ProposalId
    status: Literal['awaiting_confirmation']
    created_at: int = Field(ge=0)
    expires_at: int = Field(ge=0)
    items: list[PendingProposalItem] = Field(min_length=1, max_length=10)


class PendingProposalsResult(Closed):
    as_of: int = Field(ge=0)
    partial: bool
    # Ten pending proposals, plus one temporary split while approving a subset.
    proposals: list[PendingProposal] = Field(max_length=11)


class BrowserApproval(Closed):
    digest: Digest
    confirm: bool

    @field_validator('confirm')
    @classmethod
    def must_confirm(cls,v):
        if v is not True:
            raise ValueError('Confirmation required')
        return v
    confirm_outstanding: bool = False
    confirm_late: bool = False


# Browser-only draft editing; never advertised as a model tool. Indices refer
# to the reviewed, digest-bound immutable preview, not user-supplied task data.
class DraftItemSelection(Closed):
    index: int = Field(ge=0, le=9)
    planned_date: Day | None


class BrowserDraftEdit(Closed):
    digest: Digest
    action: Literal['edit', 'split']
    items: list[DraftItemSelection] = Field(max_length=10)

    @model_validator(mode='after')
    def unique(self):
        if len({item.index for item in self.items}) != len(self.items):
            raise ValueError('Duplicate draft selection')
        if self.action == 'split' and not self.items:
            raise ValueError('Select work to approve')
        return self


# Browser-only contracts, never exposed as model tools.
class SetupReference(Closed):
    digest: Digest


class SetupTask(Closed):
    template_task_id: Id
    work_role: Choice
    task_type: Choice
    bank_account_id: Id | None = None
    period: PeriodSelection | None = None


class SetupComplete(SetupReference):
    template_id: Id
    tasks: list[SetupTask] = Field(min_length=1, max_length=10)


class SetupBank(SetupReference):
    name: Annotated[str, Field(min_length=1, max_length=120), AfterValidator(clean_projection)]
    confirm: Literal[True]


WRITE_CONTRACTS = {
    'prepare_task_creation': (CreateProposal, ProposalResult),
    'prepare_work_plan': (PlanProposal, ProposalResult),
    'execute_approved_action': (ReceiptRequest, ProposalResult),
    'get_my_pending_proposals': (PendingProposalsRequest, PendingProposalsResult),
}
WRITE_DESCRIPTIONS = {
    'prepare_task_creation': (TASK_CLASSIFICATION_GUIDANCE + ' First call get_my_pending_proposals to avoid drafting work already pending in Plan Studio. Prepare up to ten tasks for your own work. Includes template work, assigned Karbon work and eligible continuation tasks. Read get_task_creation_context for every new task; for ordinary requests, discover the configured types before selecting if needed, then check the real work_type, exact task_type and task_name. Check the chosen type against the requested activity before drafting; a configured type is not necessarily the correct type. If two categories plausibly apply, ask the employee which applies before creating any proposal. The actual linked Karbon work type is authoritative for linked imports. For ordinary creations pass the same work_type in the proposal. Existing saved Karbon work type mappings are enforced for both ordinary work and Karbon imports. Mandatory work must use actual, relevant task IDs from an allowed template (including required bank accounts); choose one template per work item. If none matches the actual work, explain that the template or mapping needs administrator review, rather than choosing an unrelated task. When the employee specifies the template, tasks and existing bank accounts, prepare the configured ordinary or karbon_import tasks directly. Only after the classification is resolved, if required template selections are missing or unclear, prepare a single template_setup item with actual client_id, work_type, name and planned_date (and karbon_work_id and expected_deadline for linked work). This is a non-executable draft; the employee completes setup in Plan Studio. Never invent selections, create bank accounts, or rename work/change task type to evade a mapping. Suggested allows custom work or one mapped template. No tasks are created until you approve in ClockBook. Use a new request_id for a new proposal and reuse it for a retry. Outstanding Karbon work may already be finished; confirm it in ClockBook.'),
    'prepare_work_plan': 'First call get_my_pending_proposals to check current drafts rather than relying on previous conversation. Prepare up to ten changes to the planned dates of your existing eligible queued tasks. Include all queued tasks in a linked work group. No changes are made until you approve in ClockBook. Reuse the request_id on retry.',
    'get_my_pending_proposals': 'Read your current unexpired pending drafts in ClockBook Plan Studio, including employee-edited dates, original task and Karbon work IDs, linked group indices and expiry times (Unix seconds). Use this before planning to avoid duplicates; do not assume past proposals are still pending. Drafts are not applied work. Operation configure means template setup is still required in Plan Studio, not a created task. If partial is true, do not assume unseen drafts are absent. This does not create, edit, approve or execute work.',
    'execute_approved_action': 'Check the result of a proposal after the employee has reviewed and approved it in ClockBook Planner. Approval executes the action inside ClockBook; this tool cannot grant approval or execute an unapproved proposal.',
}
