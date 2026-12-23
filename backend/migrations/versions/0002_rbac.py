"""Retain the legacy permission view for compatibility and normalize privileges."""

from alembic import op

revision = "0002_rbac"
down_revision = "0001_baseline"


def upgrade():
    op.get_bind().exec_driver_sql("""
    ALTER VIEW permissions RENAME TO legacy_permissions;
    CREATE TABLE permissions (id serial primary key, name text not null unique);
    CREATE TABLE role_permissions (
        role_id integer references roles on delete cascade,
        permission_id integer references permissions on delete cascade,
        primary key(role_id,permission_id));
    INSERT INTO roles (name,description,permissions) VALUES
    ('user','Traveler','["read:places","write:reviews","write:trips","write:saved","use:ai_assistant"]'),
    ('curator','Content curator','["read:places","write:reviews","write:trips","write:saved","use:ai_assistant","curate:places"]'),
    ('admin','Platform administrator','["*","manage:users","manage:places","manage:providers","view:audit_logs"]')
    ON CONFLICT(name) DO NOTHING;
    INSERT INTO permissions(name) SELECT DISTINCT permission FROM legacy_permissions;
    INSERT INTO permissions(name) VALUES ('write:reviews'),('use:ai_assistant'),('admin:access') ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions SELECT v.role_id,p.id FROM legacy_permissions v JOIN permissions p ON p.name=v.permission ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
      WHERE (r.name='admin' AND p.name='admin:access') OR (r.name='curator' AND p.name='use:ai_assistant') ON CONFLICT DO NOTHING;
    UPDATE users SET role_id=r.id FROM roles r WHERE users.role_id IS NULL AND r.name=users.role_name;
    CREATE INDEX role_permissions_by_permission ON role_permissions(permission_id);
    CREATE INDEX users_by_role ON users(role_id);
    """)


def downgrade():
    raise RuntimeError("Forward-only adoption prevents loss of role grants.")
