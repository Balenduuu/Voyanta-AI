"""SQLAlchemy Core reflection keeps the existing PostgreSQL types and defaults."""

from typing import Annotated

from fastapi import Depends, HTTPException
from pydantic.alias_generators import to_camel
from sqlalchemy import MetaData
from sqlalchemy.orm import Session

from .catalogue import enrich
from .config import engine

metadata = MetaData()
metadata.reflect(
    engine,
    only=[
        "email_codes",
        "users",
        "roles",
        "permissions",
        "role_permissions",
        "audit_logs",
        "destinations",
        "places",
        "photographs",
        "provider_sources",
        "saved_items",
        "trips",
        "itinerary_days",
        "itinerary_activities",
        "reviews",
        "chat_sessions",
        "chat_messages",
        "notifications",
        "recent_views",
    ],
)
T = metadata.tables
users, roles, places, cities, trips, saved, alerts = [
    T[n]
    for n in (
        "users",
        "roles",
        "places",
        "destinations",
        "trips",
        "saved_items",
        "notifications",
    )
]


def database():
    with Session(engine) as db, db.begin():
        yield db


DB = Annotated[Session, Depends(database, scope="function")]


def api(row):
    result = {
        to_camel(k): v
        for k, v in row.items()
        if k
        not in {
            "raw_metadata",
            "raw_payload",
            "password_hash",
            "reset_digest",
            "reset_expiry",
            "session_version",
        }
    }
    if "bookingUrl" in result:
        enrich(result)
    return result


def rows(db, query):
    return [api(r) for r in db.execute(query).mappings()]


def one(db, query, missing="Record not found"):
    row = db.execute(query).mappings().first()
    if not row:
        raise HTTPException(404, missing)
    return row


def create(db, table, **data):
    return one(db, table.insert().values(**data).returning(table))


def audit(db, user, action, kind, ref, **details):
    db.execute(
        T["audit_logs"]
        .insert()
        .values(
            actor_user_id=user["id"] if user else None,
            action=action,
            entity_type=kind,
            entity_id=str(ref),
            details=details,
        )
    )


def notify(db, uid, title, message, kind="system", link="/"):
    db.execute(
        alerts.insert().values(
            user_id=uid, title=title, message=message, type=kind, link_url=link
        )
    )
