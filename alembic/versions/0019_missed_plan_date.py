"""Keep the latest missed commitment when a queued task is moved."""
from alembic import op
import sqlalchemy as sa
revision = '0019_missed_plan_date'
down_revision = '0018_task_plan_for_later'
branch_labels = None
depends_on = None

def upgrade():
    if 'last_missed_plan_date' not in {c['name'] for c in sa.inspect(op.get_bind()).get_columns('tasks')}:
        op.add_column('tasks', sa.Column('last_missed_plan_date', sa.Date(), nullable=True))

def downgrade():
    raise RuntimeError('Preserve planning history; roll back application code instead.')
