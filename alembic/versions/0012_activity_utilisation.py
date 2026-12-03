"""Add independent effective-dated activity report targets."""
from alembic import op
import sqlalchemy as sa
revision = '0012_activity_utilisation'
down_revision = '0011_karbon_pilot_task_mapping'
branch_labels = None
depends_on = None


def upgrade():
    if 'activity_utilisation_targets' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('activity_utilisation_targets',
            sa.Column('id', sa.String(), primary_key=True),
            sa.Column('tenant_id', sa.String(), sa.ForeignKey('tenants.id'), nullable=False),
            sa.Column('member_id', sa.String(), sa.ForeignKey('members.id', ondelete='CASCADE'), nullable=False),
            sa.Column('effective_from', sa.Date(), nullable=False),
            sa.Column('percentage', sa.Float(), nullable=True),
            sa.UniqueConstraint('tenant_id', 'member_id', 'effective_from', name='uq_activity_utilisation_date'))
        op.create_index('ix_activity_utilisation_targets_tenant_id', 'activity_utilisation_targets', ['tenant_id'])
        op.create_index('ix_activity_utilisation_targets_member_id', 'activity_utilisation_targets', ['member_id'])


def downgrade():
    # Retain configuration history for application rollback.
    raise RuntimeError('Retain activity target history; roll back application code instead.')
