"""Short-lived registration and password recovery challenges."""

import sqlalchemy as sa
from alembic import op

revision = "0005_email_codes"
down_revision = "0004_routes"


def upgrade():
    op.create_table(
        "email_codes",
        sa.Column("email", sa.Text, primary_key=True),
        sa.Column("purpose", sa.Text, primary_key=True),
        sa.Column("digest", sa.Text, nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False),
        sa.Column("version", sa.Integer),
    )


def downgrade():
    op.drop_table("email_codes")
