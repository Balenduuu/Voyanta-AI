"""Only change defaults for future rows. Keep existing preferences and trip amounts."""

from alembic import op

revision = "0003_inr"
down_revision = "0002_rbac"


def change(currency):
    conn = op.get_bind()
    previous = conn.exec_driver_sql(
        "SELECT column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='users' AND column_name='preferences'"
    ).scalar_one()
    # Preserve every other preference in the original JSONB default.
    if previous and currency in ("USD", "INR"):
        conn.exec_driver_sql(
            f"""ALTER TABLE users ALTER COLUMN preferences SET DEFAULT jsonb_set(({previous}), '{{currency}}', '"{currency}"'::jsonb)"""
        )
    conn.exec_driver_sql(
        f"ALTER TABLE trips ALTER COLUMN currency SET DEFAULT '{currency}'"
    )


def upgrade():
    change("INR")


def downgrade():
    change("USD")
