"""Add tenant/member-scoped Karbon pilot task mappings.

Revision ID: 0011_karbon_pilot_task_mapping
Revises: 0010_birthday_wishes
"""
from alembic import op
import sqlalchemy as sa

revision = "0011_karbon_pilot_task_mapping"
down_revision = "0010_birthday_wishes"
branch_labels = None
depends_on = None

TABLE = "karbon_pilot_task_mappings"


def upgrade():
    # The existing startup migration path may already have created this table.
    if TABLE not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table(
            TABLE,
            sa.Column("id", sa.String(), primary_key=True),
            sa.Column("tenant_id", sa.String(), sa.ForeignKey("tenants.id"), nullable=False),
            sa.Column("member_id", sa.String(), nullable=False),
            sa.Column("work_key", sa.String(), nullable=False),
            sa.Column("slot", sa.String(), nullable=False),
            sa.Column("task_id", sa.String(), nullable=False),
            sa.Column("client_id", sa.String(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("tenant_id", "member_id", "work_key", "slot", name="uq_karbon_pilot_work_slot"),
            sa.UniqueConstraint("task_id", name="uq_karbon_pilot_task"),
        )
        op.create_index("ix_karbon_pilot_task_mappings_tenant_id", TABLE, ["tenant_id"])


def downgrade():
    # Code rollback does not need a schema downgrade. Never destroy mappings
    # silently: doing so would erase the duplicate-prevention history.
    if TABLE in sa.inspect(op.get_bind()).get_table_names():
        if op.get_bind().execute(sa.text("SELECT 1 FROM karbon_pilot_task_mappings LIMIT 1")).first():
            raise RuntimeError("Karbon mappings exist; retain the table and roll back application code instead.")
        op.drop_table(TABLE)
