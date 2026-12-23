"""Own one disposable, randomly named local DB for pytest and browser checks."""

import os
import secrets
import subprocess
import sys
import uuid

from sqlalchemy import create_engine

from .config import ROOT, url


def main():
    if url.host not in ("127.0.0.1", "localhost"):
        raise RuntimeError("Use a local PostgreSQL server for integration tests.")
    name = "voyanta_test_" + uuid.uuid4().hex
    control = create_engine(url, isolation_level="AUTOCOMMIT")
    env = {
        **os.environ,
        "JWT_SECRET": secrets.token_hex(32),
        "RUN_ID": uuid.uuid4().hex,
        "BROWSER_TEST_PASSWORD": secrets.token_hex(20),
        "ADMIN_TEST_PASSWORD": secrets.token_hex(20),
        "SQL_DB_NAME": name,
        "APP_ENV": "test",
        "OFFLINE": "true",
        "DEV_RESET_LOG": "true",
        "SMTP_URL": "",
        "APP_URL": "http://localhost:31987",
        "GEMINI_API_KEY": "",
        "VITE_FIREBASE_PROJECT_ID": "",
    }

    def run(*args):
        subprocess.run(args, cwd=ROOT, env=env, check=True)

    with control.connect() as conn:
        conn.exec_driver_sql("CREATE DATABASE " + name)
        try:
            run(sys.executable, "-m", "alembic", "upgrade", "head")
            run(sys.executable, "-m", "backend.seed")
            run(sys.executable, "-m", "pytest", "-q", "tests", "--tb=short")
            if "--api-only" not in sys.argv:
                server = subprocess.Popen(
                    [
                        sys.executable,
                        "-m",
                        "uvicorn",
                        "tests.site:app",
                        "--port",
                        "31987",
                        "--log-level",
                        "warning",
                    ],
                    cwd=ROOT,
                    env=env,
                )
                try:
                    run("node", "tests/browser.mjs")
                finally:
                    server.terminate()
                    server.wait(timeout=20)
        finally:
            conn.exec_driver_sql("DROP DATABASE " + name + " WITH (FORCE)")


if __name__ == "__main__":
    main()
