"""Local development utilities. Run from the repository root."""

import argparse
import os
import secrets
import subprocess
from pathlib import Path


def cluster(stop=False):
    # A configured external server must never start or stop the bundled cluster.
    if Path(".env").exists() or os.getenv("SQL_HOST"):
        from backend.config import url

        if url.host not in ("localhost", "127.0.0.1") or url.port != 55439:
            if stop:
                raise SystemExit(
                    "PostgreSQL is externally managed. Its service has been left running."
                )
            return check_database(schema=False)
    folder = Path(".local-db")

    def run(*args):
        subprocess.run(args, check=True)

    if not (folder / "PG_VERSION").exists():
        if stop or Path(".env").exists():
            raise SystemExit(
                "Existing configuration or no local cluster. Use manage.py migrate for an external PostgreSQL database."
            )
        password = secrets.token_hex(32)
        temporary = Path(".env.init")
        with temporary.open("x", encoding="ascii") as f:
            f.write(password + "\n")
        try:
            run(
                "initdb",
                "-D",
                folder,
                "-U",
                "voyanta",
                "--auth=scram-sha-256",
                "--pwfile=.env.init",
                "-E",
                "UTF8",
                "--locale=C",
            )
        finally:
            temporary.unlink()
        with (folder / "postgresql.conf").open("a") as f:
            f.write("\nlisten_addresses='127.0.0.1'\nport=55439\n")
        with Path(".env").open("x", encoding="utf8") as f:
            f.write(f"""SQL_HOST=127.0.0.1
SQL_PORT=55439
SQL_USER=voyanta
SQL_PASSWORD={password}
SQL_DB_NAME=postgres
JWT_SECRET={secrets.token_hex(32)}
APP_URL=http://localhost:3000
SMTP_TIMEOUT_SECONDS=25
""")
    if not stop:
        import socket

        try:
            with socket.create_connection(("127.0.0.1", 55439), timeout=2):
                return check_database(schema=False)
        except OSError:
            pass
    status = subprocess.run(["pg_ctl", "-D", folder, "status"], check=False).returncode
    if status == 3 and not stop:
        run("pg_ctl", "-D", folder, "-l", folder / "server.log", "-w", "start")
    elif status == 0 and stop:
        run("pg_ctl", "-D", folder, "-w", "stop")
    elif status not in (0, 3):
        raise SystemExit("PostgreSQL status unavailable.")


def migrate():
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config("alembic.ini"), "head")
    check_database()


def check_database(schema=True):
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    from sqlalchemy import text
    from sqlalchemy.exc import SQLAlchemyError

    from backend.config import engine

    try:
        with engine.connect() as conn:
            port, db, access = conn.execute(
                text("""
                SELECT inet_server_port(), current_database(), has_schema_privilege('public','USAGE')
            """)
            ).one()
            if not access:
                raise SystemExit("Missing USAGE permission on the public schema.")
            print(f"PostgreSQL connection verified on port {port}, database {db}.")
            if not schema:
                return
            current = conn.scalar(
                text("SELECT version_num FROM public.alembic_version")
            )
            expected = ScriptDirectory.from_config(
                Config("alembic.ini")
            ).get_current_head()
            if current != expected:
                raise SystemExit(
                    f"Migration mismatch. Expected {expected}. Check the database target before migrating."
                )
            missing = conn.execute(
                text("""
                SELECT count(*) FROM pg_class c
                WHERE c.relnamespace='public'::regnamespace
                  AND ((c.relkind='r' AND c.relname<>'alembic_version' AND
                     (NOT has_table_privilege(c.oid,'SELECT') OR NOT has_table_privilege(c.oid,'INSERT')
                      OR NOT has_table_privilege(c.oid,'UPDATE') OR NOT has_table_privilege(c.oid,'DELETE')))
                    OR (CASE WHEN c.relkind='S' THEN NOT has_sequence_privilege(c.oid,'USAGE') ELSE false END))
            """)
            ).scalar_one()
            if missing:
                raise SystemExit(
                    f"Missing application privileges on {missing} tables or sequences."
                )
            print(f"Schema at {current}. Table and sequence access verified.")
    except SQLAlchemyError as exc:
        cause = str(exc).lower()
        if "password authentication failed" in cause:
            raise SystemExit(
                "PostgreSQL rejected the configured role or password. Check SQL_HOST, SQL_PORT, SQL_USER and SQL_PASSWORD."
            ) from None
        raise SystemExit(
            "Database or schema unavailable. Check the service, database name, permissions and Alembic revision."
        ) from None


def check_mail():
    from fastapi import HTTPException

    from backend import config  # noqa: F401  Load project environment without opening a database session.
    from backend.mailer import mail_connection

    try:
        with mail_connection() as smtp:
            if smtp.noop()[0] != 250:
                raise SystemExit("SMTP server health check failed.")
        print("SMTP TLS and configured authentication verified. No message sent.")
    except HTTPException:
        raise SystemExit(
            "SMTP check failed. See the redacted stage and status above."
        ) from None


def admin_email(value):
    from pydantic import ValidationError

    from backend.auth import Email

    try:
        return Email(email=value.strip()).email.lower()
    except ValidationError:
        raise SystemExit(
            "Invalid email address. Use a valid mailbox address."
        ) from None


def private_password():
    import sys
    import warnings
    from getpass import GetPassWarning, getpass

    # Never allow getpass to fall back to an echoing stdin.
    options = {"echo_char": "*"} if sys.version_info >= (3, 14) else {}
    with warnings.catch_warnings():
        warnings.simplefilter("error", GetPassWarning)
        try:
            password = getpass("New password (15-256 characters): ", **options)
            if not 15 <= len(password) <= 256 or not password.strip():
                raise SystemExit(
                    "Choose a password with 15 to 256 characters. No changes made."
                )
            if password != getpass("Confirm password: ", **options):
                raise SystemExit("Passwords did not match. No changes made.")
        except (GetPassWarning, OSError, UnicodeError):
            raise SystemExit(
                "Secure password input unavailable. Use an interactive PowerShell terminal."
            ) from None
    return password


def admin_role(db):
    from sqlalchemy import select

    from backend.auth import grants
    from backend.db import roles

    rid = db.scalar(select(roles.c.id).where(roles.c.name == "admin"))
    if not rid or not grants(db, rid).intersection({"admin:access", "*"}):
        raise SystemExit("Administrator role or access permission missing.")
    return rid


def target():
    from sqlalchemy import text

    from backend.db import engine

    with engine.connect() as conn:
        db, port = conn.execute(
            text("select current_database(),inet_server_port()")
        ).one()
    print(f"PostgreSQL {engine.url.host}:{port}/{db}", flush=True)


def admin_status(email=None, *, password=None):
    from sqlalchemy import func, select
    from sqlalchemy.orm import Session

    from backend.auth import valid
    from backend.db import engine, users

    with Session(engine) as db:
        rid = admin_role(db)
        active = select(users).where(users.c.role_id == rid, users.c.is_active)
        if email is None:
            count = db.scalar(select(func.count()).select_from(active.subquery()))
            print(f"Admin role ID {rid}. Active administrators: {count}", flush=True)
            return
        row = (
            db.execute(active.where(func.lower(users.c.email) == admin_email(email)))
            .mappings()
            .one_or_none()
        )
        if not row:
            raise SystemExit(
                "No active administrator for this email. Check the database and account role."
            )
        if password is not None and (
            not (row["password_hash"] or "").startswith("$argon2id$")
            or not valid(password, row["password_hash"])
        ):
            raise SystemExit(
                "The saved password could not be verified. Run reset-admin."
            )
        method = (
            "Password configured" if row["password_hash"] else "No password configured"
        )
        print(f"Verified active administrator, role ID {rid}. {method}.", flush=True)


def create_admin(*, reset=False):
    import sys
    import uuid

    from sqlalchemy import func, select
    from sqlalchemy.exc import IntegrityError
    from sqlalchemy.orm import Session

    from backend.auth import change_password, hasher
    from backend.config import origin
    from backend.db import audit, create, engine, users

    if not sys.stdin.isatty():
        raise SystemExit(
            "Use an interactive PowerShell terminal. Credentials cannot be piped."
        )
    target()
    email = admin_email(
        input("Administrator email: " if reset else "New administrator email: ")
    )
    match = func.lower(users.c.email) == email
    with Session(engine) as db:
        rid = admin_role(db)
        account = db.execute(
            select(
                users.c.id, users.c.role_id, users.c.is_active, users.c.session_version
            ).where(match)
        ).one_or_none()
        if reset:
            if not account or not account.is_active or account.role_id != rid:
                raise SystemExit(
                    "No active administrator with that email. No changes made."
                )
        elif account:
            raise SystemExit(
                "Email already registered. Existing account unchanged. Use reset-admin for an administrator or admin for a verified existing user."
            )
    password = private_password()
    print("Saving administrator credentials...", flush=True)
    try:
        with Session(engine) as db, db.begin():
            rid = admin_role(db)
            if reset:
                from fastapi import HTTPException

                try:
                    row = change_password(
                        db,
                        match
                        & (users.c.id == account.id)
                        & (users.c.role_id == rid)
                        & (users.c.session_version == account.session_version),
                        password,
                    )
                except HTTPException:
                    raise SystemExit(
                        "Account changed. Verify the account and retry."
                    ) from None
            else:
                row = create(
                    db,
                    users,
                    uid="local:" + str(uuid.uuid4()),
                    email=email,
                    display_name="Administrator",
                    role_id=rid,
                    role_name="admin",
                    password_hash=hasher.hash(password),
                    is_active=True,
                )
            if not row["password_hash"].startswith("$argon2id$"):
                raise SystemExit("Password storage verification failed.")
            audit(
                db,
                None,
                "admin.reset_cli" if reset else "admin.create_cli",
                "user",
                row["id"],
            )
    except IntegrityError:
        raise SystemExit(
            "Could not save administrator. Check for an existing account."
        ) from None
    admin_status(email, password=password)
    result = (
        "Administrator password reset. Previous local sessions revoked."
        if reset
        else "Administrator created."
    )
    print(f"{result} Sign in at {origin}/admin", flush=True)


def promote(email):
    from sqlalchemy import func, select, update
    from sqlalchemy.orm import Session

    from backend.db import audit, engine, users

    target()
    email = admin_email(email)
    with Session(engine) as db, db.begin():
        rid = admin_role(db)
        uid = db.scalar(
            select(users.c.id)
            .where(func.lower(users.c.email) == email, users.c.is_active)
            .with_for_update()
        )
        if not uid:
            raise SystemExit(
                "No active registered account with that email. For a new account run create-admin."
            )
        db.execute(
            update(users)
            .where(users.c.id == uid)
            .values(
                role_name="admin",
                role_id=rid,
                reset_digest=None,
                reset_expiry=None,
                session_version=users.c.session_version + 1,
            )
        )
        audit(db, None, "admin.grant_cli", "user", uid)
    admin_status(email)
    print(
        "Granted administrator access. Run reset-admin to set a new administrator password.",
        flush=True,
    )


if __name__ == "__main__":
    import sys

    root = Path(__file__).resolve().parent
    os.chdir(root)
    # PowerShell often resolves python to the global install even with a
    # project interpreter selected in the editor. Keep terminal handles intact.
    local = root / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    if (
        sys.prefix == sys.base_prefix
        and local.is_file()
        and Path(sys.executable) != local
    ):
        raise SystemExit(
            subprocess.call([str(local), str(root / "manage.py"), *sys.argv[1:]])
        )

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "command",
        choices=[
            "db",
            "stop",
            "migrate",
            "check-db",
            "check-mail",
            "admin",
            "create-admin",
            "reset-admin",
            "admin-status",
        ],
    )
    parser.add_argument("email", nargs="?")
    args = parser.parse_args()
    if args.command in {"create-admin", "reset-admin", "admin-status", "admin"}:
        from sqlalchemy.exc import SQLAlchemyError

        try:
            if args.command in {"create-admin", "reset-admin"}:
                if args.email:
                    parser.error("Enter credentials at the prompts only.")
                create_admin(reset=args.command == "reset-admin")
            elif args.command == "admin-status":
                target()
                admin_status(args.email)
            else:
                if not args.email:
                    parser.error("Registered email required.")
                promote(args.email)
        except (KeyboardInterrupt, EOFError):
            raise SystemExit(
                "Input interrupted. Run admin-status to check the account."
            ) from None
        except SQLAlchemyError:
            raise SystemExit(
                "Database operation failed. Check PostgreSQL, the configured database and schema, then run admin-status."
            ) from None
    elif args.command == "check-db":
        check_database()
    elif args.command == "check-mail":
        check_mail()
    elif args.command == "migrate":
        check_database(schema=False)
        migrate()
    else:
        cluster(args.command == "stop")
