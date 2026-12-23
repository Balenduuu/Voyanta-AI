from collections import defaultdict
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import Field, HttpUrl, PositiveInt
from sqlalchemy import delete, func, select, text, update

from .ai import gemini_status, model
from .auth import Input, allow, check, grants, public, require_admin
from .config import google, offline
from .db import (
    DB,
    T,
    alerts,
    api,
    audit,
    cities,
    create,
    notify,
    one,
    places,
    roles,
    rows,
    trips,
    users,
)
from .providers import canonical

MANAGE_PLACES = allow("manage:places")
MANAGE_USERS = allow("manage:users")
VIEW_AUDIT_LOGS = allow("view:audit_logs")
router = APIRouter(
    prefix="/admin", tags=["Administration"], dependencies=[Depends(require_admin)]
)
permissions, links = T["permissions"], T["role_permissions"]


class AccountPatch(Input):
    role_name: Literal["user", "admin", "curator"] | None = None
    is_active: bool | None = None


class Publish(Input):
    is_verified: bool | None = None
    description: str | None = Field(None, max_length=1500)
    website: HttpUrl | Literal[""] | None = None


class Listing(Input):
    name: str = Field(min_length=2, max_length=160)
    category: Literal[
        "hotel",
        "resort",
        "homestay",
        "restaurant",
        "cafe",
        "food",
        "attraction",
        "viewpoint",
        "experience",
    ]
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    city: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=1, max_length=100)
    address: str = ""
    source_url: HttpUrl
    website: HttpUrl | Literal[""] | None = None
    description: str = ""
    phone: str | None = None
    opening_hours: str | None = None


class Merge(Input):
    keep_id: PositiveInt
    merge_id: PositiveInt


class DestinationPatch(Input):
    is_featured: bool | None = None
    is_trending: bool | None = None
    season_tag: str | None = Field(None, max_length=100)


class Action(Input):
    area: Literal[
        "Reviews", "Trips", "Notifications", "Destinations", "Permissions", "Send"
    ]
    id: PositiveInt
    message: str | None = Field(None, min_length=1, max_length=500)


def role_list(db):
    return [
        dict(r, permissions=sorted(grants(db, r["id"])))
        for r in rows(db, select(roles).order_by(roles.c.id))
    ]


@router.get("/overview")
def overview(db: DB, u=VIEW_AUDIT_LOGS):
    stats = api(
        {
            key: db.scalar(select(func.count()).select_from(T[key]))
            for key in [
                "users",
                "destinations",
                "places",
                "trips",
                "saved_items",
                "reviews",
                "provider_sources",
            ]
        }
    )
    groups = defaultdict(list)
    for p in rows(db, select(places).order_by(places.c.id)):
        groups[
            p["normalizedName"],
            round(p["latitude"], 2),
            round(p["longitude"], 2),
        ].append(p)
    state = gemini_status()
    providers = [
        {"name": name, "configured": bool(on), "tier": tier, "purpose": purpose}
        for name, on, tier, purpose in [
            ("PostgreSQL", True, "Local or managed", "Application data"),
            (
                "Gemini",
                state == "supported",
                "API key",
                f"Chat and itineraries ({model}, {state})",
            ),
            ("OSRM", not offline, "Public demo", "Driving route estimates"),
            ("OpenStreetMap", not offline, "Open data", "Maps and discovery"),
            ("Wikimedia", not offline, "Open data", "Travel media"),
            ("Open-Meteo", not offline, "Noncommercial", "Weather"),
            ("Google Places", google, "Optional", "Places and photos"),
        ]
    ]
    log = T["audit_logs"]
    return {
        "stats": stats,
        "sourceCounts": [
            {"provider": name, "total": count}
            for name, count in db.execute(
                select(places.c.primary_provider, func.count())
                .group_by(places.c.primary_provider)
                .order_by(func.count().desc())
            )
        ],
        "providers": providers,
        "duplicateGroups": [g for g in groups.values() if len(g) > 1][:15],
        "auditLogs": rows(db, select(log).order_by(log.c.id.desc()).limit(50)),
    }


@router.get("/users")
def accounts(db: DB, u=MANAGE_USERS):
    return {
        "users": [
            public(r)
            for r in db.execute(select(users).order_by(users.c.id.desc())).mappings()
        ],
        "roles": role_list(db),
    }


@router.patch("/users/{id}")
def account(id: int, body: AccountPatch, db: DB, u=MANAGE_USERS):
    if id == u["id"] and (
        body.role_name not in (None, "admin") or body.is_active is False
    ):
        raise HTTPException(400, "Cannot revoke your own administrator access.")
    values = body.model_dump(exclude_none=True)
    if not values:
        raise HTTPException(400, "No account changes supplied.")
    if body.role_name or body.is_active is False:
        # Invalidate recovery links issued before a privilege or status change.
        db.execute(
            update(users)
            .where(users.c.id == id)
            .values(reset_digest=None, reset_expiry=None)
        )
    if body.role_name:
        values["role_id"] = one(
            db, select(roles).where(roles.c.name == body.role_name)
        )["id"]
    row = one(
        db,
        update(users)
        .where(users.c.id == id)
        .values(
            **values, updated_at=func.now(), session_version=users.c.session_version + 1
        )
        .returning(users),
    )
    audit(db, u, "admin.user_updated", "user", id, **values)
    return {"user": public(row)}


@router.get("/places")
def catalog(
    db: DB,
    q: str = "",
    u=MANAGE_PLACES,
    section: Literal["all", "attractions", "accommodation", "dining"] = "all",
    offset: int = Query(0, ge=0),
    verified: bool | None = None,
):
    stmt = select(places)
    groups = {
        "accommodation": ["hotel", "resort", "homestay", "hostel"],
        "dining": ["restaurant", "cafe", "food"],
    }
    category = places.c.category.cast(places.c.name.type)
    if section in groups:
        stmt = stmt.where(category.in_(groups[section]))
    elif section == "attractions":
        stmt = stmt.where(category.not_in(groups["accommodation"] + groups["dining"]))
    if verified is not None:
        stmt = stmt.where(places.c.is_verified == verified)
    if q:
        stmt = stmt.where(
            places.c.name.icontains(q, autoescape=True)
            | places.c.city.icontains(q, autoescape=True)
            | places.c.category.cast(places.c.name.type).icontains(q, autoescape=True)
        )
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    return {
        "total": total,
        "places": rows(
            db,
            stmt.order_by(places.c.updated_at.desc(), places.c.id.desc())
            .offset(offset)
            .limit(80),
        ),
    }


@router.post("/places", status_code=201)
def add(body: Listing, db: DB, u=MANAGE_PLACES):
    data = body.model_dump(mode="json")
    source = data.pop("source_url")
    row = create(
        db,
        places,
        **data,
        **canonical(body.name, body.latitude, body.longitude),
        is_verified=False,
        primary_provider="admin",
        external_id=source,
    )
    create(
        db,
        T["provider_sources"],
        place_id=row["id"],
        provider_name="admin",
        provider_place_id=source,
        source_url=source,
    )
    audit(db, u, "admin.place_created", "place", row["id"])
    return {"place": api(row)}


@router.patch("/places/{id}")
def publish(id: int, body: Publish, db: DB, u=MANAGE_PLACES):
    row = one(
        db,
        update(places)
        .where(places.c.id == id)
        .values(
            **body.model_dump(mode="json", exclude_none=True), updated_at=func.now()
        )
        .returning(places),
    )
    audit(db, u, "admin.place_updated", "place", id)
    return {"place": api(row)}


@router.delete("/places/{id}")
def remove(id: int, db: DB, u=MANAGE_PLACES):
    one(db, delete(places).where(places.c.id == id).returning(places.c.id))
    audit(db, u, "admin.place_deleted", "place", id)
    return {"ok": True}


@router.post("/duplicates/merge")
def merge(body: Merge, db: DB, u=MANAGE_PLACES):
    a, b = body.keep_id, body.merge_id
    if a == b:
        raise HTTPException(400, "Choose distinct records.")
    if (
        len(
            db.scalars(
                select(places.c.id)
                .where(places.c.id.in_([a, b]))
                .order_by(places.c.id)
                .with_for_update()
            ).all()
        )
        != 2
    ):
        raise HTTPException(404, "Missing place.")
    db.execute(
        text(
            "DELETE FROM saved_items x USING saved_items y WHERE x.place_id=:b AND y.place_id=:a AND x.user_id=y.user_id"
        ),
        {"a": a, "b": b},
    )
    db.execute(
        text(
            "INSERT INTO recent_views SELECT user_id,:a,viewed_at FROM recent_views WHERE place_id=:b ON CONFLICT(user_id,place_id) DO UPDATE SET viewed_at=greatest(recent_views.viewed_at,excluded.viewed_at)"
        ),
        {"a": a, "b": b},
    )
    for n in (
        "saved_items",
        "reviews",
        "itinerary_activities",
        "photographs",
        "provider_sources",
    ):
        t = T[n]
        db.execute(update(t).where(t.c.place_id == b).values(place_id=a))
    db.execute(delete(places).where(places.c.id == b))
    audit(db, u, "admin.duplicate_merged", "place", a, mergedPlaceId=b)
    return {"ok": True}


@router.patch("/destinations/{id}")
def destination(id: int, body: DestinationPatch, db: DB, u=MANAGE_PLACES):
    data = body.model_dump(exclude_none=True)
    if not data:
        raise HTTPException(400, "No changes supplied.")
    row = one(
        db, update(cities).where(cities.c.id == id).values(**data).returning(cities)
    )
    audit(db, u, "admin.destination_updated", "destination", id)
    return {"destination": api(row)}


@router.get("/reports")
def reports(db: DB, u=VIEW_AUDIT_LOGS):
    queries = {
        "Reviews": "select id,title,comment,rating from reviews order by id desc limit 100",
        "Trips": "select id,title,status,start_date from trips order by id desc limit 100",
        "Notifications": "select id,title,message,user_id from notifications order by id desc limit 100",
        "Destinations": "select id,name,country,image_url,provider_source,is_featured,is_trending,season_tag from destinations order by name",
        "Traffic": "select action,count(*) as total from audit_logs where entity_type='ai' and created_at>now()-interval '30 days' group by action",
        "Popular": "select destination_name as name,count(*) as total from trips group by destination_name order by total desc limit 10",
    }
    return {
        **{
            k: [dict(r) for r in db.execute(text(q)).mappings()]
            for k, q in queries.items()
        },
        "Permissions": role_list(db),
    }


@router.post("/manage")
def manage(body: Action, db: DB, u=MANAGE_USERS):
    area, id = body.area, body.id
    if area == "Send":
        if not body.message or not body.message.strip():
            raise HTTPException(400, "Message required.")
        one(db, select(users.c.id).where(users.c.id == id))
        notify(db, id, "Travel update", body.message)
    elif area == "Destinations":
        check(u, "manage:places")
        one(
            db,
            update(cities)
            .where(cities.c.id == id)
            .values(is_featured=~cities.c.is_featured)
            .returning(cities.c.id),
        )
    elif area == "Permissions":
        one(
            db,
            select(roles)
            .where(roles.c.id == id, roles.c.name != "admin")
            .with_for_update(),
        )
        pid = db.scalar(
            select(permissions.c.id).where(permissions.c.name == "write:reviews")
        )
        if "write:reviews" in grants(db, id):
            db.execute(
                delete(links).where(links.c.role_id == id, links.c.permission_id == pid)
            )
        else:
            db.execute(links.insert().values(role_id=id, permission_id=pid))
        db.execute(
            update(roles)
            .where(roles.c.id == id)
            .values(permissions=sorted(grants(db, id)))
        )
    else:
        t = {"Reviews": T["reviews"], "Trips": trips, "Notifications": alerts}[area]
        one(db, delete(t).where(t.c.id == id).returning(t.c.id))
    audit(db, u, "admin.manage", area, id)
    return {"ok": True}
