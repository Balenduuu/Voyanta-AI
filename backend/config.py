from os import environ, getenv
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import URL, create_engine

environ.setdefault("PSYCOPG_IMPL", "python")
ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env", encoding="utf-8-sig")


def flag(key):
    return getenv(key, "").lower() == "true"


prod = getenv("APP_ENV", getenv("NODE_ENV")) == "production"
origin = getenv("APP_URL", "http://localhost:3000").rstrip("/")

origins = list(
    dict.fromkeys(
        [
            origin,
            # Vite preview proxies /api to loopback with its own browser origin.
            *(
                ["http://localhost:4173"]
                if not prod and origin == "http://localhost:3000"
                else []
            ),
            *[o.strip() for o in getenv("CORS_ORIGINS", "").split(",") if o.strip()],
        ]
    )
)
secret = getenv("JWT_SECRET") or getenv("SESSION_SECRET", "")
if (
    len(secret) < 32
    or "*" in origins
    or (prod and not all(o.startswith("https://") for o in origins))
):
    raise RuntimeError(
        "Configure a private JWT_SECRET (32+ characters) and explicit trusted origins"
    )
offline = flag("OFFLINE")
gemini = (getenv("GEMINI_API_KEY") or "").strip() if not offline else None
google = (
    getenv("GOOGLE_PLACES_API_KEY")
    if flag("GOOGLE_BILLING_APPROVED") and not offline
    else None
)
url = URL.create(
    "postgresql+psycopg",
    username=getenv("SQL_USER"),
    password=getenv("SQL_PASSWORD"),
    host=getenv("SQL_HOST", "127.0.0.1"),
    port=int(getenv("SQL_PORT", "5432")),
    database=getenv("SQL_DB_NAME"),
    query={"sslmode": getenv("SQL_SSLMODE", "prefer")},
)
engine = create_engine(
    url,
    pool_pre_ping=True,
    hide_parameters=True,
    pool_size=8,
    max_overflow=6,
    connect_args={
        "connect_timeout": int(getenv("SQL_CONNECT_TIMEOUT", "6")),
        "application_name": "voyanta",
    },
)
