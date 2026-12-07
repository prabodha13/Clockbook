"""Opt-in personal utilisation visibility per tenant membership."""
from alembic import op
import sqlalchemy as sa
revision = '0013_personal_utilisation'
down_revision = '0012_activity_utilisation'
branch_labels = None
depends_on = None


def upgrade():
    if 'personal_utilisation_preferences' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('personal_utilisation_preferences',
            sa.Column('id', sa.String(), primary_key=True),
            sa.Column('tenant_id', sa.String(), sa.ForeignKey('tenants.id'), nullable=False),
            sa.Column('member_id', sa.String(), sa.ForeignKey('members.id', ondelete='CASCADE'), nullable=False),
            sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
            sa.Column('enabled', sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.UniqueConstraint('tenant_id', 'member_id', name='uq_personal_utilisation_member'))
        op.create_index('ix_personal_utilisation_preferences_tenant_id', 'personal_utilisation_preferences', ['tenant_id'])
        op.create_index('ix_personal_utilisation_preferences_member_id', 'personal_utilisation_preferences', ['member_id'])


def downgrade():
    raise RuntimeError('Retain visibility preferences; roll back application code instead.')
