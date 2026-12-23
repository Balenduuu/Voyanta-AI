"""Adopt the existing schema or install its original DDL on a blank database."""

from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0001_baseline"
down_revision = None


def upgrade():
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    existing = set(inspector.get_table_names())
    base = Path(__file__).parents[1]
    names = {
        "users",
        "roles",
        "destinations",
        "places",
        "provider_sources",
        "photographs",
        "saved_items",
        "trips",
        "itinerary_days",
        "itinerary_activities",
        "reviews",
        "chat_sessions",
        "chat_messages",
        "notifications",
        "audit_logs",
    }
    if names & existing:
        if not names <= existing or not {
            "session_version",
            "reset_digest",
            "reset_expiry",
        } <= {c["name"] for c in inspector.get_columns("users")}:
            raise RuntimeError(
                "Incomplete legacy schema. Aborting adoption without changes."
            )
    else:
        for statement in (
            (base / "baseline.sql")
            .read_text(encoding="utf8")
            .split("--> statement-breakpoint")
        ):
            if statement.strip():
                conn.exec_driver_sql(statement)
    if "recent_views" not in existing:
        conn.exec_driver_sql((base / "operations.sql").read_text(encoding="utf8"))


def downgrade():
    raise RuntimeError(
        "The original application schema is preserved. Restore a backup to roll back."
    )
