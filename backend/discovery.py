import json
import math
import re
from contextlib import contextmanager
from datetime import date
from difflib import SequenceMatcher
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import Field
from sqlalchemy import case, func, or_, select
from sqlalchemy.dialects.postgresql import insert

from . import kerala, landmarks, locations, regions
from . import providers as provider
from .auth import Input, OptionalUser, allow
from .catalogue import excluded
from .config import ROOT, google, offline
from .db import DB, T, api, cities, create, one, places, rows, users

WRITE_REVIEWS = allow("write:reviews")
router = APIRouter(tags=["Travel discovery"])
Category = Literal[
    "all",
    "hotel",
    "resort",
    "homestay",
    "stays",
    "restaurant",
    "cafe",
    "food",
    "attraction",
    "viewpoint",
    "experience",
    "experiences",
    "beach",
    "waterfall",
    "temple",
    "sightseeing",
    "adventure",
    "nature",
    "cultural",
    "activities",
]
groups = provider.VENUE_GROUPS
themes = ("sightseeing", "adventure", "nature", "cultural", "activities")


def theme_filter():
    # Preserve source categories. Assign one browsing theme before filtering/pagination.
    # Kerala Tourism describes the Edakkal climb and Pookode boating in its Wayanad guide.
    reviewed = {
        ref: theme
        for ref, p in kerala.venues.items()
        if (
            theme := {
                "Edakkal caves": "adventure",
                "Pookode Lake": "activities",
                "Periyar Lake": "activities",
            }.get(p["name"])
        )
    }
    name = places.c.name
    return case(
        (
            places.c.external_id.in_(reviewed),
            case(reviewed, value=places.c.external_id),
        ),
        (
            name.bool_op("~*")(
                r"\m(trek|trekking|trail|adventure|rafting|climbing|zipline|kayaking|hike)\M"
            ),
            "adventure",
        ),
        (
            name.bool_op("~*")(
                r"\m(boating|theme park|amusement park|water park|aquarium|zoo|workshop|cruise)\M"
            ),
            "activities",
        ),
        (
            name.bool_op("~*")(
                r"\m(temple|church|mosque|synagogue|shrine|palace|heritage|museum|cathedral|monastery|gurudwara|gallery)\M"
            ),
            "cultural",
        ),
        (
            name.bool_op("~*")(
                r"\m(beach|lake|sanctuary|waterfall|falls|park|garden|gardens|forest|reserve|springs|valley|mountain)\M"
            ),
            "nature",
        ),
        (places.c.category == "experience", "activities"),
        else_="sightseeing",
    )


@contextmanager
def provider_report():
    errors = set()
    token = provider.failures.set(errors)
    try:
        yield errors
    finally:
        provider.failures.reset(token)


def locate(db, q):
    return locations.resolve(db, q)


@router.get("/locations/suggest")
def suggestions(db: DB, q: str = Query(min_length=2, max_length=120)):
    with provider_report() as errors:
        results = locations.candidates(db, q.strip())
    return {
        "suggestions": results,
        "message": ""
        if results
        else "Location providers unavailable. Try a full location or retry later."
        if errors
        else "No matching location. Add the district, state or country, or retry later.",
    }


def ingest(db, record):
    db.execute(select(func.pg_advisory_xact_lock(71382944)))
    # Enrichment may have exited early when the media provider was unavailable.
    record = record.copy()
    record.pop("commons_file", None)
    record.pop("linked_entity", None)
    record.pop("wiki_id", None)
    source = record.pop("source_url")
    provider_id = record["external_id"]
    name = record["primary_provider"]
    links = T["provider_sources"]
    existing_pid = db.scalar(
        select(links.c.place_id).where(
            links.c.provider_place_id == provider_id, links.c.provider_name == name
        )
    )
    pid = existing_pid
    if not pid:
        record.update(
            provider.canonical(record["name"], record["latitude"], record["longitude"])
        )
        group_cats = next(
            (cats for cats in groups.values() if record["category"] in cats),
            [record["category"]],
        )
        nearby = db.execute(
            select(places.c.id, places.c.latitude, places.c.longitude).where(
                places.c.normalized_name == record["normalized_name"],
                places.c.category.in_(group_cats),
                func.abs(places.c.latitude - record["latitude"]) < 0.002,
            )
        )
        pid = next(
            (
                r.id
                for r in nearby
                if provider.distance(
                    r.latitude, r.longitude, record["latitude"], record["longitude"]
                )
                <= 0.12
            ),
            None,
        )
        if pid is None:
            pid = db.scalar(
                insert(places)
                .values(**record)
                .on_conflict_do_nothing()
                .returning(places.c.id)
            )
        else:
            existing_pid = pid
        if pid is None:
            pid = db.scalar(
                select(places.c.id).where(
                    places.c.canonical_key == record["canonical_key"]
                )
            )
            existing_pid = pid
        db.execute(
            insert(links)
            .values(
                place_id=pid,
                provider_name=name,
                provider_place_id=provider_id,
                source_url=source,
            )
            .on_conflict_do_nothing()
        )
    if existing_pid:
        current = (
            db.execute(select(places).where(places.c.id == existing_pid))
            .mappings()
            .first()
        )
        if current:
            updates = {
                field: record[field]
                for field in (
                    "image_url",
                    "image_credit",
                    "image_license",
                    "website",
                    "opening_hours",
                    "phone",
                    "cuisine",
                    "address",
                    "entry_fee",
                )
                if not current[field] and record.get(field)
            }
            if updates:
                db.execute(
                    places.update().where(places.c.id == existing_pid).values(**updates)
                )
    if record.get("image_url"):
        photos = T["photographs"]
        if not db.scalar(
            select(photos.c.id).where(
                photos.c.place_id == pid, photos.c.url == record["image_url"]
            )
        ):
            create(
                db,
                photos,
                place_id=pid,
                url=record["image_url"],
                caption=record["name"],
                credit=record.get("image_credit"),
                license=record.get("image_license"),
                source_provider="google_places"
                if name == "google_places"
                else "wikimedia",
            )
    return pid


TOPICS = landmarks.TOPICS


def live_item(record, pid, km):
    # Never apply db.api's catalogue enrichment to live provider responses.
    from pydantic.alias_generators import to_camel

    item = {
        to_camel(col.name): record.get(col.name)
        for col in places.c
        if col.name not in ("raw_metadata", "booking_url")
    }
    meta = record.get("raw_metadata") or {}
    item.update(
        id=pid,
        isVerified=True,
        distanceKm=km,
        discoverySource="provider",
        sourceUrl=record.get("source_url"),
        retrievedAt=provider.timestamp(),
        bookingUrl=None,
        region=meta.get("region"),
        stayType=meta.get("stayType"),
        menuUrl=meta.get("menuUrl"),
        photoSource=meta.get("photoSource"),
        facilities=record.get("facilities") or [],
    )
    return item


def ranked_nearby(data, kind, limit, regional=False):
    """Give documented landmarks and each nearby category space in the first results."""

    def rank(p):
        landmark = p["category"] in groups["experiences"]
        documented = (
            p.get("primaryProvider") == "wikipedia"
            or p.get("reviewCount")
            or p.get("imageUrl")
        )
        return (
            p["distanceKm"] != 0,
            -p.get("_landmarkScore", 0),
            landmark and not documented,
            kind == "all" and p["category"] in ("homestay", "resort"),
            p["distanceKm"] // 5,
            not p.get("imageUrl"),
            -(p.get("reviewCount") or 0),
            not p.get("description"),
            not p.get("website"),
            p["distanceKm"],
        )

    ordered = sorted(data, key=rank)
    if regional:
        ordered = regions.spread(ordered)
    if kind != "all" or limit < 18:
        return ordered[:limit]
    sections = [groups["experiences"], groups["stays"]]
    if limit >= 30:
        sections = [
            ("attraction", "viewpoint"),
            groups["stays"],
            ("restaurant", "food"),
            ("cafe",),
            ("experience",),
        ]
    elif limit >= 24:
        sections.extend([("restaurant", "food"), ("cafe",)])
    else:
        sections.append(groups["food"])
    buckets = [[p for p in ordered if p["category"] in section] for section in sections]
    return [
        p
        for start in range(0, len(data), 6)
        for bucket in buckets
        for p in bucket[start : start + 6]
    ][:limit]


def live_places(db, center, geo, category, sort, limit):
    """Only provider hits are candidates. Resolve IDs for bookmarks, trips and moderation."""
    lat, lon = center["latitude"], center["longitude"]
    city = center["city"] if geo else ""
    kind = "experiences" if category in themes or category in TOPICS else category
    wanted = groups.get(kind, (kind,))
    hits = {}
    target = category if category in TOPICS else kind
    regional = center.get("level") in regions.AREAS
    if regional:
        center["cities"] = regions.hubs(geo)
        results = regions.collect(geo, center["cities"], target)
    else:
        results = list(provider.collect((lat, lon, city, target)))
    if (
        geo
        and geo.get("feature_type") == "attraction"
        and geo["external_id"].startswith("wikipedia:")
    ):
        ref = geo["external_id"].split(":")[1]
        exact = {
            "name": city,
            "external_id": geo["external_id"],
            "category": "attraction",
            "latitude": lat,
            "longitude": lon,
            "primary_provider": "wikipedia",
            "source_url": "https://en.wikipedia.org/?curid=" + ref,
            "description": geo.get("summary", ""),
            "commons_file": geo.get("commons_file"),
        }
        provider.enrich([exact])
        results.insert(0, exact)
    if (
        geo
        and geo.get("feature_type") in provider.types
        and geo["external_id"].startswith("nominatim:")
    ):
        osm_kind, ref = geo["external_id"].split(":")[1].split("/")
        exact = provider.osm(osm_kind, ref, city, geo["feature_type"], lat, lon, {})
        if exact:
            exact["address"] = geo.get("summary", "")
            matched = next(
                (v for v in results if v["external_id"] == exact["external_id"]), None
            )
            if matched:
                results.remove(matched)
                results.insert(0, {**matched, "name": city})
            else:
                provider.match_photos([exact])
                provider.enrich([exact])
                results.insert(0, exact)
    # Prefer the richest live record before collapsing cross-provider duplicates.
    results.sort(
        key=lambda r: (
            provider.distance(lat, lon, r["latitude"], r["longitude"]) != 0,
            -landmarks.score(
                r, provider.distance(lat, lon, r["latitude"], r["longitude"])
            )
            if r["category"] in groups["experiences"]
            else 0,
            not r.get("image_url"),
            not r.get("description"),
        )
    )
    photos = set()
    entities = set()
    sights = []
    for raw in results:
        if raw.get("unavailable") or (kind != "all" and raw["category"] not in wanted):
            continue
        if not raw.get("name") or not raw.get("external_id"):
            continue
        if category in TOPICS and not re.search(
            TOPICS[category],
            raw["name"] + " " + (raw.get("raw_metadata") or {}).get("placeType", ""),
            re.IGNORECASE,
        ):
            continue
        if category == "sightseeing" and raw["category"] == "experience":
            continue
        km = provider.distance(lat, lon, raw["latitude"], raw["longitude"])
        if not regional and km > (
            provider.REGIONAL_KM
            if raw["primary_provider"] == "wikipedia"
            else provider.RADIUS_KM
        ):
            continue
        title = locations.norm(raw["name"].split(",")[0])
        sight = raw["category"] in groups["experiences"]
        entity = (raw.get("raw_metadata") or {}).get("wikidata")
        if not isinstance(entity, str) or not re.fullmatch(r"Q[1-9][0-9]*", entity):
            entity = None
        if sight:
            identity = landmarks.identity(raw["name"])
            if entity and entity in entities:
                continue
            if any(
                provider.distance(raw["latitude"], raw["longitude"], lat2, lon2) <= 0.35
                and (
                    identity == other_name
                    or (
                        min(len(identity), len(other_name)) >= 9
                        and SequenceMatcher(None, identity, other_name).ratio() >= 0.92
                        and re.findall(r"\d+", identity)
                        == re.findall(r"\d+", other_name)
                    )
                )
                for other_name, lat2, lon2 in sights
            ):
                continue
        if any(
            (
                title == locations.norm(other["name"].split(",")[0])
                and provider.distance(
                    raw["latitude"],
                    raw["longitude"],
                    other["latitude"],
                    other["longitude"],
                )
                < 1.0
            )
            or (
                km <= 0.20
                and other["distanceKm"] <= 0.20
                and raw["category"] in groups["experiences"]
                and other["category"] in groups["experiences"]
                and SequenceMatcher(
                    None,
                    title.removesuffix(" beach"),
                    locations.norm(other["name"]).removesuffix(" beach"),
                ).ratio()
                > 0.90
            )
            for other in hits.values()
        ):
            continue
        record = dict(
            raw,
            city=raw.get("city")
            or (city if geo and geo.get("feature_type") not in provider.types else ""),
            country=raw.get("country") or center["country"],
            destination_id=(geo or {}).get("id"),
        )
        if record.get("image_url") in photos:
            for field in ("image_url", "image_credit", "image_license"):
                record.pop(field, None)
            record.get("raw_metadata", {}).pop("photoSource", None)
        pid = ingest(db, record)
        if not pid:
            continue
        if record.get("image_url"):
            photos.add(record["image_url"])
        item = live_item(record, pid, km)
        if sight:
            if entity:
                entities.add(entity)
            sights.append((identity, raw["latitude"], raw["longitude"]))
            item["_landmarkScore"] = landmarks.score(raw, 0 if regional else km, city)
        if not item.get("description"):
            label = (record.get("raw_metadata") or {}).get("placeType") or item[
                "category"
            ]
            location = item.get("address") or item.get("city")
            item["description"] = (
                f"{label.capitalize()} · {location}"
                if location
                else f"{label.capitalize()} · {km:g} km from the search location."
            )
        if pid in hits:
            current = hits[pid]
            for field in (
                "phone",
                "openingHours",
                "address",
                "website",
                "rating",
                "reviewCount",
                "cuisine",
            ):
                if not current.get(field) and item.get(field):
                    current[field] = item[field]
            if not current.get("imageUrl") and item.get("imageUrl"):
                for field in ("imageUrl", "imageCredit", "imageLicense"):
                    current[field] = item.get(field)
        else:
            hits[pid] = item
    if not hits:
        return []
    allowed = set(
        db.scalars(
            select(places.c.id).where(places.c.id.in_(list(hits)), places.c.is_verified)
        )
    )
    data = [p for pid, p in hits.items() if pid in allowed]
    order = {
        "name": lambda p: p["name"].casefold(),
        "distance": lambda p: p["distanceKm"],
        "rating": lambda p: -(p.get("rating") or 0),
    }
    if sort == "relevance":
        data = ranked_nearby(data, kind, limit, regional)
    else:
        data.sort(key=order[sort])
    for row in data:
        row.pop("_landmarkScore", None)
        if regional:
            row["distanceKm"] = None
    return data[:limit]


def search(db, q, category="all", lat=None, lon=None, sort="relevance", limit=36):
    q = q.strip()
    if not offline and lat is None:
        requested = re.fullmatch(
            r"(?:(?:top|famous|major|popular|best)\s+)?(hotels?|resorts?|homestays?|restaurants?|cafes?|beaches|beach|waterfalls?|temples?|(?:tourist )?attractions?|tourist spots?|historical sites?|landmarks?|viewpoints?|places to visit|things to do|experiences?)\s+(?:in|near|around)\s+(.+)",
            q,
            re.IGNORECASE,
        )
        if requested:
            kind = requested[1].lower()
            if category == "all":
                if kind in (
                    "places to visit",
                    "historical sites",
                    "historical site",
                    "tourist spots",
                    "tourist spot",
                    "things to do",
                    "landmarks",
                    "landmark",
                    "tourist attractions",
                    "tourist attraction",
                ):
                    kind = "experiences"
                category = {"beaches": "beach", "experiences": "experiences"}.get(
                    kind, kind.removesuffix("s")
                )
            q = requested[2].strip()
    center = None
    geo = locate(db, q) if lat is None else None
    if geo:
        lat, lon = geo["latitude"], geo["longitude"]
    if not offline:
        if lat is None or lon is None:
            return None, []
        center = {
            "city": geo["name"] if geo else "Current location",
            "level": regions.level(geo) if geo else "point",
            "country": geo.get("country", "") if geo else "",
            "latitude": lat,
            "longitude": lon,
            "source": geo.get("provider_source") if geo else "Device",
            "retrievedAt": provider.timestamp(),
        }
        return center, live_places(db, center, geo, category, sort, limit)
    query = select(places).where(
        places.c.is_verified,
        places.c.external_id.not_in(excluded) | places.c.external_id.is_(None),
    )
    if category in themes or category == "experiences":
        query = query.where(
            places.c.category.in_(groups["experiences"]),
            ~places.c.name.bool_op("~*")(
                r"\m(hospital|hotel|restaurant|homestay|resort|parking|road|bus station)\M"
            ),
            func.lower(places.c.name) != q.lower(),
        )
        if category in themes:
            query = query.where(theme_filter() == category)
    elif category != "all":
        query = query.where(places.c.category.in_(groups.get(category, [category])))
    if lat is not None and lon is not None:
        city = geo["name"] if geo else q
        country = geo["country"] if geo else ""
        center = {
            "city": city or "Current location",
            "country": country,
            "latitude": lat,
            "longitude": lon,
        }
        if geo is kerala.region:
            data = rows(
                db,
                query.where(places.c.external_id.in_(kerala.venues.keys())).order_by(
                    places.c.id
                ),
            )
            order = {key: n for n, key in enumerate(kerala.venues)}
            for p in data:
                p["distanceKm"] = provider.distance(
                    lat, lon, p["latitude"], p["longitude"]
                )
            data.sort(
                key={
                    "distance": lambda p: p["distanceKm"],
                    "rating": lambda p: -(p["rating"] or 0),
                    "name": lambda p: p["name"].casefold(),
                }.get(sort, lambda p: order[p["externalId"]])
            )
            return center, data[:limit]
        ref = (geo or {}).get("external_id")
        is_pathanamthitta = ref in (
            locations.town["external_id"],
            locations.district["external_id"],
        )
        if ref == locations.known["mumbai"]["external_id"]:
            for record in locations.mumbai_venues():
                if not db.scalar(
                    select(places.c.id).where(
                        places.c.external_id == record["external_id"]
                    )
                ):
                    ingest(
                        db,
                        dict(
                            record, city=city, country=country, destination_id=geo["id"]
                        ),
                    )
        if is_pathanamthitta:
            # A town and district share this name. Keep both OSM identities.
            town = (
                geo
                if ref == locations.town["external_id"]
                else locate(db, "Pathanamthitta")
            )
            known = set(
                db.scalars(
                    select(places.c.external_id).where(
                        places.c.external_id.in_(
                            [p["external_id"] for p in locations.local_venues()]
                        )
                    )
                )
            )
            for record in locations.local_venues():
                if record["external_id"] not in known:
                    ingest(
                        db,
                        dict(
                            record,
                            city="Aranmula"
                            if record["name"] == "Aranmula Temple"
                            else "Pathanamthitta",
                            country="India",
                            destination_id=town.get("id"),
                        ),
                    )
        # Same great-circle boundary for stored and newly discovered venues.
        # Account for high latitudes and longitude wrap at the antimeridian.
        radius = provider.MAX_DISTANCE_KM
        hav = func.pow(
            func.sin(func.radians(places.c.latitude - lat) / 2), 2
        ) + math.cos(math.radians(lat)) * func.cos(
            func.radians(places.c.latitude)
        ) * func.pow(func.sin(func.radians(places.c.longitude - lon) / 2), 2)
        nearby = (func.abs(places.c.latitude - lat) <= radius / 110) & (
            hav <= math.sin(radius / 12742) ** 2
        )
        if country and city.casefold() == country.casefold():
            nearby = func.lower(places.c.country) == country.lower()
        elif (
            geo
            and geo.get("state_region")
            and city.casefold() == geo["state_region"].casefold()
        ):
            nearby = nearby | places.c.destination_id.in_(
                select(cities.c.id).where(
                    func.lower(cities.c.state_region) == city.lower(),
                    cities.c.country == country,
                )
            )
        query = query.where(nearby)
        if city not in kerala.destinations and city != "Kyoto" or sort == "distance":
            query = query.order_by(hav)
    elif not offline:
        return None, []
    elif q:
        query = query.where(
            or_(
                *[
                    col.icontains(q, autoescape=True)
                    for col in [
                        places.c.name,
                        places.c.city,
                        places.c.country,
                        places.c.cuisine,
                    ]
                ]
            )
        )
    data = rows(db, query.order_by(places.c.id).limit(500))
    for p in data:
        p["distanceKm"] = (
            provider.distance(lat, lon, p["latitude"], p["longitude"])
            if center
            else None
        )
    weights = {
        "distance": lambda p: p["distanceKm"] or 0,
        "name": lambda p: p["name"].casefold(),
        "rating": lambda p: -(p["rating"] or 0),
    }
    if center and city not in kerala.destinations and city != "Kyoto":
        data.sort(key=lambda p: p["distanceKm"])
    data.sort(
        key=weights.get(
            sort,
            lambda p: (
                -(
                    12 * (p["externalId"] in kerala.venues)
                    + 3 * bool(p.get("menuItems"))
                    + 6 * bool(p.get("officialUrl"))
                    + 4 * bool(p["imageUrl"])
                    + 2 * bool(p["website"])
                    + bool(p["rating"])
                    + bool(p["openingHours"])
                )
            ),
        )
    )
    return center, data[:limit]


guide_photos = (
    json.loads((ROOT / "guide_photos.json").read_text(encoding="utf8"))
    if offline
    else {}
)


def guide(row):
    ref = row.get("externalId")
    if ref in locations.by_ref:
        reference = locations.by_ref[ref]
        row["name"] = reference["name"]
        if not row.get("imageUrl"):
            row.update(
                api({k: v for k, v in reference.items() if k.startswith("image_")})
            )
    if ref in guide_photos:
        row.update(api(guide_photos[ref]))
    return row


@router.get("/destinations")
def destinations(db: DB, q: str = Query("", max_length=120)):
    if not offline and not q.strip():
        items = []
        geo = locate(db, "Kerala")
        if geo:
            items.append(api({**geo, **(provider.destination_media(geo) or {})}))
            nearby = list(
                provider.wikipedia(
                    geo["latitude"], geo["longitude"], geo["name"], "all"
                )
            )[:12]
            provider.enrich(nearby)
            for item in sorted(nearby, key=lambda r: not r.get("image_url")):
                if item["external_id"] == geo["external_id"]:
                    continue
                city = locations.persist_location(
                    db,
                    {
                        "name": item["name"],
                        "country": geo["country"],
                        "latitude": item["latitude"],
                        "longitude": item["longitude"],
                        "external_id": item["external_id"],
                        "provider_source": "Wikimedia",
                        "summary": item.get("description") or item["name"],
                        "image_url": item.get("image_url"),
                        "image_credit": item.get("image_credit"),
                        "image_source_url": (item.get("raw_metadata") or {}).get(
                            "photoSource"
                        ),
                    },
                )
                items.append(api(city))
        return {
            "destinations": items,
            "message": ""
            if items
            else "Search for a city or region to see current results.",
        }
    if q.strip() and (not offline or locations.norm(locations.standard(q)) != "kerala"):
        geo = locate(db, q)
        if not geo:
            return {
                "destinations": [],
                "message": "Could not find that location. Choose a suggestion or add a state or country.",
            }
        row = (
            guide(api(geo))
            if offline
            else api({k: v for k, v in geo.items() if k != "commons_file"})
        )
        if not row.get("imageUrl") and not offline:
            media = provider.destination_media(geo)
            if media:
                row.update(api(media))
                db.execute(
                    cities.update()
                    .where(
                        cities.c.id == geo["id"],
                        or_(cities.c.image_url == "", cities.c.image_url.is_(None)),
                    )
                    .values(**media)
                )
        row["level"] = regions.level(geo) if not offline else "city"
        return {"destinations": [row]}

    data = rows(db, select(cities).order_by(cities.c.name))
    for item in data:
        guide(item)
    ranks = {n: i for i, n in enumerate(kerala.destinations)}
    data.sort(
        key=lambda d: (
            not d["isFeatured"],
            ranks.get(d["name"], 99) if d["stateRegion"] == "Kerala" else 99,
        )
    )
    return {"destinations": data}


@router.get("/featured")
def featured(db: DB):
    with provider.budget(21):
        _, data = search(db, "Kerala", limit=60)
    return {"places": data, "region": "Kerala"}


class RouteRequest(Input):
    place_ids: list[int] = Field(min_length=2, max_length=28)


@router.post("/routes/driving")
def route(body: RouteRequest, db: DB):
    ids = body.place_ids
    if len(set(ids)) < 2:
        raise HTTPException(400, "Choose two different places.")
    points = {
        p.id: (p.latitude, p.longitude)
        for p in db.execute(
            select(places.c.id, places.c.latitude, places.c.longitude).where(
                places.c.id.in_(ids), places.c.is_verified
            )
        )
    }
    if len(points) != len(set(ids)):
        raise HTTPException(404, "Route stop unavailable.")
    result = provider.driving([points[i] for i in ids])
    if not result:
        raise HTTPException(503, "Driving route unavailable. Try again later.")
    return result


@router.get("/weather")
def weather(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)):
    w = provider.forecast(lat, lon)
    if not w:
        raise HTTPException(502, "Weather provider unavailable.")
    return {"weather": w}


@router.get("/places/search")
def find(
    db: DB,
    q: str = Query("", max_length=120),
    category: Category = "all",
    lat: float | None = Query(None, ge=-90, le=90),
    lon: float | None = Query(None, ge=-180, le=180),
    sort: Literal["relevance", "name", "rating", "distance"] = "relevance",
    limit: int = Query(36, ge=1, le=60),
    overview: bool = False,
):
    if (lat is None) != (lon is None):
        raise HTTPException(400, "Supply both coordinates.")
    raw_q = q.strip()
    if lat is None and not raw_q:
        q = "Kerala"
    if overview:
        with provider.budget(9):
            geo = provider.geocode(q) if not offline and lat is None else None
            if geo and regions.level(geo) in regions.AREAS:
                return {
                    "center": {
                        "city": geo["name"],
                        "country": geo.get("country", ""),
                        "level": regions.level(geo),
                        "cities": regions.hubs(geo),
                        "latitude": geo["latitude"],
                        "longitude": geo["longitude"],
                    }
                }
            return {"center": None}
    with provider_report() as errors, provider.budget(21):
        center, data = search(db, q, category, lat, lon, sort, limit)
    regional = bool(center and center.get("level") in regions.AREAS)
    state = (
        "ok"
        if data or (regional and center.get("cities"))
        else "unavailable"
        if errors
        else "empty"
        if center
        else "unknown"
    )

    point = (
        kerala.destinations["Munnar"]
        if offline and center and center["city"] == "Kerala" and lat is None
        else center
    )
    corrected_from = (
        raw_q
        if raw_q
        and center
        and locations.norm(raw_q) != locations.norm(center["city"])
        and locations.norm(center["city"]) not in locations.norm(raw_q)
        else None
    )
    return {
        "center": center,
        "correctedFrom": corrected_from,
        "places": data,
        "status": state,
        "partial": bool(errors and state == "ok"),
        "message": {
            "ok": "",
            "unavailable": "Live travel providers are unavailable. Please retry later.",
            "empty": "No matching verified listings nearby. Try another category or a nearby town.",
            "unknown": "Location not found. Add a district, state or country and try again.",
        }[state],
        "weatherLocation": "Munnar"
        if point is not center
        else (center or {}).get("city"),
        "weather": provider.forecast(point["latitude"], point["longitude"])
        if point and not regional
        else None,
        "providersActive": {
            "openstreetmap": not offline,
            "googlePlaces": bool(google),
            "wikimedia": not offline,
            "openMeteo": not offline,
        },
    }


@router.get("/places/google-photo")
def photo(name: str = Query(pattern=r"^places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+$")):
    if not google:
        raise HTTPException(404, "Google Places disabled.")
    try:
        resp = provider.client.get(
            "https://places.googleapis.com/v1/" + name + "/media",
            params={"maxWidthPx": 900, "key": google},
            follow_redirects=True,
        )
        mime = resp.headers.get("content-type", "")
        if resp.is_success and mime in ("image/jpeg", "image/png", "image/webp"):
            return Response(resp.content, media_type=mime)
    except httpx.HTTPError:
        pass
    raise HTTPException(502, "Photo unavailable.")


def place(db, id, u=None):
    query = select(places).where(places.c.id == id)
    if not u or "admin:access" not in u["grants"]:
        query = query.where(places.c.is_verified)
    return api(one(db, query, "Place not found."))


def current_place(db, id, u=None):
    if offline:
        return place(db, id, u)
    pointer = db.execute(
        select(
            places.c.external_id, places.c.latitude, places.c.longitude, places.c.name
        ).where(places.c.id == id, places.c.is_verified)
    ).first()
    if not pointer:
        raise HTTPException(404, "Place not found.")
    refs = db.scalars(
        select(T["provider_sources"].c.provider_place_id).where(
            T["provider_sources"].c.place_id == id
        )
    )
    identities = dict.fromkeys([pointer.external_id, *refs])
    for ref in identities:
        item = provider.refresh_place(ref, pointer.latitude, pointer.longitude)
        if item:
            return live_item(item, id, None)
    # A provider page may be temporarily unavailable. Re-resolve its title,
    # require a typed landmark within 200 m, then fetch the current OSM identity.
    if pointer.external_id.startswith("wikipedia:") and locations.LANDMARK.search(
        pointer.name
    ):
        match = locations.landmark(pointer.name)
        if (
            match
            and provider.distance(
                pointer.latitude,
                pointer.longitude,
                match["latitude"],
                match["longitude"],
            )
            <= 0.2
        ):
            if match["external_id"].startswith("nominatim:"):
                ref = match["external_id"].replace("nominatim:", "osm:")
                identities[ref] = None
                kind, key = ref[4:].split("/")
                raw = provider.osm(
                    kind,
                    key,
                    match["name"],
                    match["feature_type"],
                    match["latitude"],
                    match["longitude"],
                    match,
                )
                if raw:
                    return live_item(raw, id, None)
            elif match["external_id"] in identities:
                raw = {
                    "name": match["name"],
                    "category": "attraction",
                    "latitude": match["latitude"],
                    "longitude": match["longitude"],
                    "external_id": match["external_id"],
                    "primary_provider": "wikipedia",
                    "description": match.get("summary"),
                    "commons_file": match.get("commons_file"),
                    "source_url": "https://en.wikipedia.org/?curid="
                    + match["external_id"].split(":")[1],
                }
                provider.enrich([raw])
                return live_item(raw, id, None)
    # Other providers may identify this place in a fresh nearby response.
    for raw in provider.collect((pointer.latitude, pointer.longitude, "", "all")):
        if raw["external_id"] in identities:
            return live_item(raw, id, None)
    raise HTTPException(
        503,
        "The provider could not verify this place right now. Retry or search nearby.",
    )


@router.get("/places/{id}")
def details(id: int, db: DB, u: OptionalUser):
    p = current_place(db, id, u)
    lat, lon = p["latitude"], p["longitude"]
    sources, photos, reviews = T["provider_sources"], T["photographs"], T["reviews"]
    nearby = (
        []
        if not offline
        else rows(
            db,
            select(places)
            .where(
                places.c.is_verified,
                places.c.id != id,
                places.c.external_id.not_in(excluded) | places.c.external_id.is_(None),
                func.abs(places.c.latitude - lat) < 0.03,
                func.abs(places.c.longitude - lon) < 0.03,
            )
            .limit(80),
        )
    )
    if not offline:
        _, live = search(db, "", lat=lat, lon=lon, sort="relevance", limit=80)
        nearby = [
            row
            for row in live
            if row["id"] != id
            and row["externalId"] != p["externalId"]
            and not (
                row["distanceKm"] <= 0.2
                and SequenceMatcher(
                    None,
                    locations.norm(row["name"]).removesuffix(" beach"),
                    locations.norm(p["name"]).removesuffix(" beach"),
                ).ratio()
                > 0.9
            )
        ]
    for item in nearby:
        item["distanceKm"] = provider.distance(
            lat, lon, item["latitude"], item["longitude"]
        )
    return {
        "place": p,
        "sources": rows(db, select(sources).where(sources.c.place_id == id))
        if offline
        else [
            {
                "providerName": p["primaryProvider"],
                "providerPlaceId": p["externalId"],
                "sourceUrl": p["sourceUrl"],
            }
        ],
        "photographs": rows(db, select(photos).where(photos.c.place_id == id))
        if offline
        else [],
        "reviews": rows(
            db,
            select(reviews, users.c.display_name.label("author_name"))
            .join(users)
            .where(reviews.c.place_id == id)
            .order_by(reviews.c.id.desc()),
        ),
        "nearby": ranked_nearby(nearby, "all", 60) if offline else nearby[:60],
        "weather": provider.forecast(lat, lon),
    }


class Review(Input):
    rating: int = Field(ge=1, le=5)
    title: str = Field(min_length=1, max_length=150)
    comment: str = Field(min_length=1, max_length=3000)
    visit_date: date | None = None


@router.post("/places/{id}/reviews", status_code=201)
def review(id: int, body: Review, db: DB, u=WRITE_REVIEWS):
    place(db, id)
    if body.visit_date and body.visit_date > date.today():
        raise HTTPException(400, "A review visit date cannot be in the future.")
    row = create(
        db,
        T["reviews"],
        user_id=u["id"],
        place_id=id,
        **body.model_dump(mode="json", exclude_none=True),
    )
    return {"review": dict(api(row), authorName=u["display_name"])}
