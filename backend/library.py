from fastapi import APIRouter, HTTPException, Response
from pydantic import Field, PositiveInt
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from .auth import Input, User, allow
from .db import DB, T, alerts, api, cities, one, places, rows, saved
from .discovery import guide, place

WRITE_SAVED = allow("write:saved")
router = APIRouter(tags=["Traveler library"])
recent = T["recent_views"]


class Bookmark(Input):
    destination_id: PositiveInt | None = None
    place_id: PositiveInt | None = None
    item_type: str = Field(max_length=40)
    title: str = Field(max_length=250)
    subtitle: str | None = None
    image_url: str | None = None
    metadata: dict | None = None


@router.get("/saved")
def bookmarks(db: DB, u=WRITE_SAVED):
    items = rows(
        db, select(saved).where(saved.c.user_id == u["id"]).order_by(saved.c.id.desc())
    )
    # Resolve old bookmarks against current, verified entities without rewriting snapshots.
    venue_ids = {i["placeId"] for i in items if i["placeId"]}
    city_ids = {i["destinationId"] for i in items if i["destinationId"]}
    venues = (
        {
            p["id"]: p
            for p in rows(
                db,
                select(places).where(places.c.is_verified, places.c.id.in_(venue_ids)),
            )
        }
        if venue_ids
        else {}
    )
    guides = (
        {
            d["id"]: guide(d)
            for d in rows(db, select(cities).where(cities.c.id.in_(city_ids)))
        }
        if city_ids
        else {}
    )
    for item in items:
        item["place"] = venues.get(item["placeId"])
        item["destination"] = guides.get(item["destinationId"])
    return {"items": items}


@router.post("/saved", status_code=201)
def save(body: Bookmark, response: Response, db: DB, u=WRITE_SAVED):
    if bool(body.destination_id) == bool(body.place_id):
        raise HTTPException(400, "Choose a place or a destination.")
    if body.place_id:
        row = place(db, body.place_id)
        target = saved.c.place_id == body.place_id
    else:
        row = api(one(db, select(cities).where(cities.c.id == body.destination_id)))
        target = saved.c.destination_id == body.destination_id
    result = (
        db.execute(
            insert(saved)
            .values(
                user_id=u["id"],
                place_id=body.place_id,
                destination_id=body.destination_id,
                item_type=row.get("category", "destination"),
                title=row["name"],
                subtitle=row.get("address") or row.get("city") or row["country"],
                image_url=row["imageUrl"],
                metadata={"latitude": row["latitude"], "longitude": row["longitude"]},
            )
            .on_conflict_do_nothing()
            .returning(saved)
        )
        .mappings()
        .first()
    )
    if not result:
        response.status_code = 200
        return {
            "item": api(
                one(db, select(saved).where(saved.c.user_id == u["id"], target))
            ),
            "alreadySaved": True,
        }
    return {"item": api(result)}


@router.delete("/saved/{id}")
def remove(id: int, db: DB, u=WRITE_SAVED):
    one(
        db,
        delete(saved)
        .where(saved.c.id == id, saved.c.user_id == u["id"])
        .returning(saved.c.id),
    )
    return {"ok": True}


@router.post("/recent/{id}")
def visit(id: int, db: DB, u: User):
    place(db, id, u)
    db.execute(
        insert(recent)
        .values(user_id=u["id"], place_id=id)
        .on_conflict_do_update(
            index_elements=["user_id", "place_id"], set_={"viewed_at": func.now()}
        )
    )
    return {"ok": True}


@router.get("/recent")
def views(db: DB, u: User):
    return {
        "places": rows(
            db,
            select(places)
            .join(recent)
            .where(recent.c.user_id == u["id"], places.c.is_verified)
            .order_by(recent.c.viewed_at.desc())
            .limit(6),
        )
    }


@router.get("/notifications")
def inbox(db: DB, u: User):
    return {
        "notifications": rows(
            db,
            select(alerts)
            .where(alerts.c.user_id == u["id"])
            .order_by(alerts.c.id.desc()),
        )
    }


@router.patch("/notifications/{id}/read")
def read(id: int, db: DB, u: User):
    one(
        db,
        update(alerts)
        .where(alerts.c.user_id == u["id"], alerts.c.id == id)
        .values(is_read=True)
        .returning(alerts.c.id),
    )
    return {"ok": True}


@router.post("/notifications/read-all")
def read_all(db: DB, u: User):
    db.execute(update(alerts).where(alerts.c.user_id == u["id"]).values(is_read=True))
    return {"ok": True}
