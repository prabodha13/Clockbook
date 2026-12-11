"""Protect used reusable schedule templates; legacy usage is unknown."""
from alembic import op
import sqlalchemy as sa
revision='0016_planner_preset_usage'
down_revision='0015_planner_presets'
branch_labels=None
depends_on=None

def upgrade():
    if 'used' not in {c['name'] for c in sa.inspect(op.get_bind()).get_columns('planner_schedule_templates')}:
        op.add_column('planner_schedule_templates',sa.Column('used',sa.Boolean(),nullable=False,server_default=sa.true()))
        # The database default stays conservative for older clients / direct inserts.
        # New templates created by the updated ORM explicitly default to False.

def downgrade():
    raise RuntimeError('Retain usage protection; roll back application code instead.')
