"""Retain route choices and date-specific travel notes on saved itineraries."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004_routes"
down_revision = "0003_inr"


def upgrade():
    op.add_column(
        "trips",
        sa.Column("round_trip", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.add_column(
        "trips",
        sa.Column(
            "additional_destinations", JSONB(), nullable=False, server_default="[]"
        ),
    )
    op.add_column(
        "itinerary_days",
        sa.Column("transfers", JSONB(), nullable=False, server_default="[]"),
    )


def downgrade():
    op.drop_column("itinerary_days", "transfers")
    op.drop_column("trips", "additional_destinations")
    op.drop_column("trips", "round_trip")
