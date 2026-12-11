"""Add tenant-scoped reusable Planner schedule templates."""
from alembic import op
import sqlalchemy as sa
revision = '0015_planner_presets'
down_revision = '0014_native_planner'
branch_labels = None
depends_on = None


def upgrade():
    if 'planner_schedule_templates' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('planner_schedule_templates',
            sa.Column('id', sa.String(), primary_key=True),
            sa.Column('tenant_id', sa.String(), sa.ForeignKey('tenants.id'), nullable=False),
            sa.Column('version', sa.Integer(), nullable=False),
            sa.Column('name', sa.String(160), nullable=False),
            sa.Column('name_key', sa.String(160), nullable=False),
            sa.Column('creator_id', sa.String(), nullable=False),
            sa.Column('spec', sa.JSON(), nullable=False),
            sa.Column('archived', sa.Boolean(), nullable=False),
            sa.UniqueConstraint('tenant_id', 'name_key', name='uq_planner_schedule_template_name'))
        op.create_index('ix_planner_schedule_templates_tenant_id', 'planner_schedule_templates', ['tenant_id'])


def downgrade():
    raise RuntimeError('Retain schedule templates; roll back application code instead.')
