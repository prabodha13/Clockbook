"""Add isolated native planning tables; no existing data is altered."""
from alembic import op
import sqlalchemy as sa
revision = '0014_native_planner'
down_revision = '0013_personal_utilisation'
branch_labels = None
depends_on = None


def upgrade():
    tables=sa.inspect(op.get_bind()).get_table_names()
    if 'planner_schedules' not in tables:
        op.create_table('planner_schedules',sa.Column('id',sa.String(),primary_key=True),sa.Column('tenant_id',sa.String(),sa.ForeignKey('tenants.id'),nullable=False),sa.Column('version',sa.Integer(),nullable=False),sa.Column('creator_id',sa.String(),nullable=False),sa.Column('client_id',sa.String(),nullable=False),sa.Column('spec',sa.JSON(),nullable=False),sa.Column('next_date',sa.Date(),nullable=False),sa.Column('state',sa.String(),nullable=False),sa.Column('error',sa.String(),nullable=False))
        op.create_index('ix_planner_schedules_tenant_id','planner_schedules',['tenant_id'])
        op.create_index('ix_planner_schedules_next_date','planner_schedules',['next_date'])
    if 'planner_work_items' not in tables:
        op.create_table('planner_work_items',sa.Column('id',sa.String(),primary_key=True),sa.Column('tenant_id',sa.String(),sa.ForeignKey('tenants.id'),nullable=False),sa.Column('schedule_id',sa.String(),nullable=False),sa.Column('source',sa.String(),nullable=False),sa.Column('source_key',sa.String(),nullable=False),sa.Column('planned_date',sa.Date(),nullable=False),sa.Column('due_date',sa.Date(),nullable=False),sa.Column('name',sa.String(),nullable=False),sa.Column('client_id',sa.String(),nullable=False),sa.Column('period_start',sa.Date(),nullable=False),sa.Column('period_end',sa.Date(),nullable=False),sa.Column('task_links',sa.JSON(),nullable=False),sa.UniqueConstraint('tenant_id','source','source_key',name='uq_planner_source_key'))
        op.create_index('ix_planner_work_items_tenant_id','planner_work_items',['tenant_id'])
        op.create_index('ix_planner_work_items_schedule_id','planner_work_items',['schedule_id'])


def downgrade():
    raise RuntimeError('Retain Planner history; roll back application code instead.')
