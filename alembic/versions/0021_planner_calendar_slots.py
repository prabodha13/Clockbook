"""Optional local start times and estimates, independent of recorded time."""
from alembic import op
import sqlalchemy as sa

revision = '0021_planner_calendar_slots'
down_revision = '0020_mcp_action_proposals'
branch_labels = None
depends_on = None


def upgrade():
    columns = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('tasks')}
    for name in ('planned_start_minute', 'estimated_minutes'):
        if name not in columns:
            op.add_column('tasks', sa.Column(name, sa.Integer(), nullable=True))


def downgrade():
    raise RuntimeError('Preserve planned calendar slots; roll back application code instead.')
