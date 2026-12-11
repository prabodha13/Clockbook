"""Optional planning intent; existing tasks retain their current behaviour."""
from alembic import op
import sqlalchemy as sa
revision = '0018_task_plan_for_later'
down_revision = '0017_workweek_execution_date'
branch_labels = None
depends_on = None

def upgrade():
    if 'plan_for_later' not in {c['name'] for c in sa.inspect(op.get_bind()).get_columns('tasks')}:
        op.add_column('tasks', sa.Column('plan_for_later', sa.Boolean(), nullable=False, server_default=sa.false()))

def downgrade():
    raise RuntimeError('Preserve planning intent; roll back application code instead.')
