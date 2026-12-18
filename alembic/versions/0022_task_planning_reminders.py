"""Per-task opt-in for scheduled start reminders; existing tasks default off."""
from alembic import op
import sqlalchemy as sa

revision = '0022_task_planning_reminders'
down_revision = '0021_planner_calendar_slots'
branch_labels = None
depends_on = None


def upgrade():
    columns = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('tasks')}
    if 'planned_reminder_enabled' not in columns:
        op.add_column('tasks', sa.Column('planned_reminder_enabled', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    raise RuntimeError('Preserve employee reminder choices; roll back application code instead.')
