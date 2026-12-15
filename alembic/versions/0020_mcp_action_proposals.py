"""Add isolated MCP action proposals and idempotent receipts; no task changes."""
from alembic import op
import sqlalchemy as sa

revision = '0020_mcp_action_proposals'
down_revision = '0019_missed_plan_date'
branch_labels = None
depends_on = None


def upgrade():
    if 'mcp_action_proposals' in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table('mcp_action_proposals',
        sa.Column('id', sa.String(), primary_key=True),
        sa.Column('tenant_id', sa.String(), sa.ForeignKey('tenants.id'), nullable=False),
        sa.Column('version', sa.Integer(), nullable=False),
        *[sa.Column(name, sa.String(), nullable=False) for name in ('member_id','user_id','request_id','request_hash','grant_key','kind','digest','state')],
        *[sa.Column(name, sa.Integer(), nullable=False) for name in ('policy_revision','token_issued_at','created_at','expires_at')],
        sa.Column('approved_at', sa.Integer(), nullable=True),
        *[sa.Column(name, sa.JSON(), nullable=False) for name in ('payload','preview','result')],
        sa.UniqueConstraint('tenant_id','member_id','request_id',name='uq_mcp_action_request'))
    op.create_index('ix_mcp_action_proposals_tenant_id','mcp_action_proposals',['tenant_id'])
    op.create_index('ix_mcp_action_pending','mcp_action_proposals',['tenant_id','member_id','state','expires_at'])


def downgrade():
    raise RuntimeError('Retain approval and execution receipts; roll back application code instead.')
