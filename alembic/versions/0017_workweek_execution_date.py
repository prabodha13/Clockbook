"""Optional daily execution date; existing task history is unchanged."""
from alembic import op
import sqlalchemy as sa
revision = '0017_workweek_execution_date'
down_revision = '0016_planner_preset_usage'
branch_labels = None
depends_on = None

def upgrade():
    if 'execution_date' not in {c['name'] for c in sa.inspect(op.get_bind()).get_columns('tasks')}:
        op.add_column('tasks', sa.Column('execution_date', sa.Date(), nullable=True))

def downgrade():
    raise RuntimeError('Preserve Workweek plans; roll back application code instead.')
