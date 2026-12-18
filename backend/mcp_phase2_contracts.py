"""Shared, closed MCP read contracts. No database or operational imports."""
from datetime import date
from typing import Annotated, Literal
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator, model_validator
import re

HIDDEN = re.compile(r'super[\s_\-]*admin(?:istrator)?s?', re.I)
EMAIL = re.compile(r'[A-Z0-9._%+\-]+@[A-Z0-9.-]+\.[A-Z]{2,}', re.I)


def clean_projection(value):
    if HIDDEN.search(value) or EMAIL.search(value):
        raise ValueError('Restricted display value')
    return value


def clean_account(value):
    clean_projection(value)
    if re.search(r'\b[A-Z]{2}\s*\d{2}\s*[A-Z0-9]{4}',value,re.I) or len(re.sub(r'\D','',value))>=4 or '@' in value:
        raise ValueError('Restricted account label')
    return value


Id = Annotated[str, Field(min_length=1, max_length=128, pattern=r'^[A-Za-z0-9_:\-]+$'), AfterValidator(clean_projection)]
Text = Annotated[str, Field(max_length=512), AfterValidator(clean_projection)]
AccountLabel = Annotated[Text, AfterValidator(clean_account)]
Query = Annotated[str, Field(max_length=160)]
CalendarDate = Annotated[str, Field(pattern=r'^\d{4}-\d{2}-\d{2}$', max_length=10)]
FetchedTime = Annotated[str, Field(pattern=r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$', max_length=32)]
Period = Literal['daily','weekly','fortnightly','monthly','bi_monthly','quarterly','year','custom']
State = Literal['queued','unfinished','submitted']
Mode = Literal['unmapped','mandatory','suggested','blocked']
def display(value, maximum=512):
    """Defensive display projection; user-authored labels are still untrusted data."""
    if not isinstance(value, str):
        return ''
    return EMAIL.sub('[restricted]', HIDDEN.sub('[restricted]', value))[:maximum]


class Closed(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)


class PageInput(Closed):
    limit: int = Field(default=25, ge=1, le=50)
    offset: int = Field(default=0, ge=0, le=5000)


class ClientsInput(PageInput):
    query: Query = ''


class TemplatesInput(PageInput):
    limit: int = Field(default=5, ge=1, le=10)
    client_id: Id
    query: Query = ''
    template_id: Id | None = None


class AccountsInput(PageInput):
    client_id: Id


class KarbonInput(PageInput):
    client_id: Id | None = None
    work_type: Query = ''
    status: Literal['Planned','Ready To Start','In Progress','Waiting'] | None = None
    overdue_only: bool = False


class TasksInput(PageInput):
    client_id: Id | None = None
    query: Query = ''
    state: State | None = None
    task_id: Id | None = None


class PlanInput(PageInput):
    start_date: str | None = Field(default=None, max_length=10)
    end_date: str | None = Field(default=None, max_length=10)
    client_id: Id | None = None

    @field_validator('start_date', 'end_date')
    @classmethod
    def day(cls, v):
        if v is not None and (not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v) or not 1900 <= date.fromisoformat(v).year <= 2100):
            raise ValueError('Invalid calendar date')
        return v

    @model_validator(mode='after')
    def range_check(self):
        if self.end_date and not self.start_date:
            raise ValueError('Start date required')
        if self.start_date and self.end_date and not 0 <= (date.fromisoformat(self.end_date)-date.fromisoformat(self.start_date)).days <= 30:
            raise ValueError('Choose a range of up to 31 days')
        return self


# Shared model-facing guidance. Classifications are based on work performed,
# not an inferred keyword-to-billing-category mapping.
TASK_CLASSIFICATION_GUIDANCE = (
    'Classify the activity being performed, not the words, client, or employee role. '
    'Processing payments to creditors, including wages, is payments/accounts payable or bookkeeping, '
    'not Payroll merely because wages are included. Payroll means preparing or processing payroll itself. '
    "Use the workspace's actual configured types and relevant templates. "
    'If the purpose or category is unclear, ask the employee before drafting; '
    'never guess or substitute a category to bypass a template rule.'
)


class ContextInput(Closed):
    client_id: Id | None = None
    template_task_id: Id | None = None
    task_type: Query = Field(default='', description='Exact configured ClockBook task type, chosen by actual activity. Leave blank to discover the catalogue before choosing.')
    work_type: Query = Field(default='', description='Actual work category, not a keyword or an unrelated category. Leave blank when discovering options; clarify ambiguous work before drafting.')
    task_name: Annotated[str, Field(max_length=240)] = Field(default='', description='Faithful description of the requested activity, including its purpose; never rename work to evade a mapping.')
    karbon_work_id: Id | None = None
    previous_task_id: Id | None = None

    @model_validator(mode='after')
    def check_reference(self):
        if self.previous_task_id and (self.karbon_work_id or self.template_task_id or self.task_type or self.work_type or self.task_name or self.client_id):
            raise ValueError('Use only the previous task reference')
        if self.karbon_work_id and (self.work_type or self.task_name):
            raise ValueError("Karbon work supplies its own work type and title")
        if not (self.client_id or self.karbon_work_id or self.previous_task_id):
            raise ValueError('A client or work reference is required')
        return self


class ClientItem(Closed):
    client_id: Id
    name: Text
    code: Text


class AccountItem(Closed):
    account_id: Id
    label: AccountLabel


class TemplateTaskItem(Closed):
    template_task_id: Id
    name: Text
    work_role: Text
    task_type: Text
    bank_account_required: bool
    metric_label: Text
    allowed_period_types: list[Period] = Field(max_length=8)
    period_required_at_completion: bool


class TemplateItem(Closed):
    template_id: Id
    name: Text
    tasks: list[TemplateTaskItem] = Field(max_length=100)
    tasks_partial: bool = False


class TaskItem(Closed):
    task_id: Id
    client_id: Id
    client_name: Text
    name: Text
    task_type: Text
    state: State
    planned_date: CalendarDate | None
    deadline: CalendarDate | None
    missed_plan_date: CalendarDate | None
    overdue: bool
    template_task_id: Id | None = None
    planner_work_id: Id | None = None
    linked_karbon_work_id: Id | None = None
    work_source: Literal['ordinary','planner','karbon']
    group_scope_complete: bool = False
    period_required_at_completion: bool
    metric_required: bool


class KarbonItem(Closed):
    work_id: Id
    client_id: Id
    client_name: Text
    title: Text
    work_type: Text
    status: Literal['Planned','Ready To Start','In Progress','Waiting']
    secondary_status: Text
    deadline: CalendarDate | None
    start_date: CalendarDate | None
    overdue: bool
    already_linked: bool
    already_planned: bool
    needs_employee_confirmation: Literal[True] = True


class Page(Closed):
    next_offset: int | None = Field(default=None, ge=0, le=5000)
    partial: bool = False


class ClientsPage(Page):
    items: list[ClientItem] = Field(max_length=50)


class AccountsPage(Page):
    items: list[AccountItem] = Field(max_length=50)


class TemplatesPage(Page):
    items: list[TemplateItem] = Field(max_length=50)


class TasksPage(Page):
    items: list[TaskItem] = Field(max_length=50)


class PlanPage(Page):
    start_date: CalendarDate
    end_date: CalendarDate
    today: CalendarDate
    planned: list[TaskItem] = Field(max_length=50)
    available: list[TaskItem] = Field(max_length=50)
    missed: list[TaskItem] = Field(max_length=50)

    @model_validator(mode='after')
    def bounded_page(self):
        if len(self.planned)+len(self.available)+len(self.missed)>50:
            raise ValueError('Page too large')
        return self


class KarbonPage(Page):
    availability: Literal['available','unavailable']
    source: Literal['live','recent_snapshot','none']
    fetched_at: FetchedTime | None
    items: list[KarbonItem] = Field(max_length=50)


class TaskTypeItem(Closed):
    name: Text
    allowed_period_types: list[Period] = Field(max_length=8)
    period_required_at_completion: bool


class ContextResult(Closed):
    client_id: Id
    kind: Literal['ordinary','karbon','continuation']
    work_id: Id | None = None
    previous_task_id: Id | None = None
    template_policy: Mode
    mapped_work_type: Text | None = None
    template_id: Id | None = None
    template_ids: list[Id] = Field(default_factory=list, max_length=20)
    template_task: TemplateTaskItem | None = None
    task_type: TaskTypeItem | None = None
    available_work_roles: list[Text] = Field(max_length=100)
    available_task_types: list[TaskTypeItem] = Field(max_length=100)
    catalogue_partial: bool
    # The status identifies whether a type has been supplied and exists; it
    # does not certify the semantic accuracy of that selection.
    classification_status: Literal['selection_needed','configured_type_selected','template_type_selected','unknown_task_type','conflicting_mappings'] | None = None
    classification_guidance: Text | None = None
    karbon_source: Literal['live','recent_snapshot','none'] | None = None
    karbon_fetched_at: FetchedTime | None = None
    karbon_partial: bool = False
    requires_employee_confirmation: Literal[True] = True
    # Never an authorization to write, even when the data is current.
    status: Literal['review','blocked']
    note: Literal['Review required before creation.','Work could not be verified.','Select the required template.','Previous work must be submitted first.','Existing linked work must be reviewed.','More than one mapped work type matches; clarify or separate the work.']


CONTRACTS = {
    'search_clients': (ClientsInput, ClientsPage),
    'get_task_templates': (TemplatesInput, TemplatesPage),
    'get_client_bank_accounts': (AccountsInput, AccountsPage),
    'get_my_karbon_work': (KarbonInput, KarbonPage),
    'get_my_tasks': (TasksInput, TasksPage),
    'get_my_plan': (PlanInput, PlanPage),
    'get_task_creation_context': (ContextInput, ContextResult),
}

# These are intentionally the only operational tool descriptions. No management
# capabilities, generic resource or unrestricted query surface is registered.
DESCRIPTIONS = {
    'search_clients': 'Find clients available for your own work. Paginate using next_offset.',
    'get_task_templates': 'Read task templates and required selections for an available client.',
    'get_client_bank_accounts': 'Read selection labels for an available client.',
    'get_my_karbon_work': 'Read your assigned outstanding work and deadlines. Outstanding does not prove work is unfinished. Confirm with the employee before planning. Results may be incomplete.',
    'get_my_tasks': 'Read your own operational tasks, work associations and planning dates.',
    'get_my_plan': 'Read your planned, available and missed work for a calendar range. Draft proposals are not applied work; if available, also read get_my_pending_proposals before preparing a plan.',
    'get_task_creation_context': (
        'Read creation requirements before drafting any new work. For ordinary work first inspect '
        'available_task_types and available_work_roles if the correct classification is not already known: '
        'supply the client and real task_name without a guessed task_type or work_type. '
        + TASK_CLASSIFICATION_GUIDANCE +
        ' Then read context again with the actual work_type, exact task_type and task_name. '
        'A configured_type_selected status only verifies the name exists, not that the work was classified correctly. '
        'Use an explicitly requested valid classification unless it conflicts with the actual activity or mapping; '
        'ask for clarification in that case. For linked Karbon work use its work ID and real mapping. '
        'Existing Karbon work type mappings also apply to ordinary MCP requests. '
        'If template_policy is mandatory, retrieve only the returned template_ids using get_task_templates, '
        'select actual appropriate template task IDs and existing bank accounts when specified. '
        'If no mapped template task describes the requested activity, do not substitute an unrelated task; '
        'explain that the mapping or template needs administrator review. '
        'Do not infer the work category from a template simply because it is available. '
        'Once classification is resolved, missing mandatory template selections may use template_setup '
        'for the employee to complete in Plan Studio, or ask the employee. '
        'Never create bank account records. Suggested permits custom or one allowed template; '
        'never substitute an unrelated task type to avoid a mapping. Any other blocked context must be '
        'resolved before drafting. This read does not create or change work.'
    ),
}
