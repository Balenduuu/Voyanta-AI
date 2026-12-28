"""Location candidates. Autocomplete never contacts the public Nominatim service."""

import re
import unicodedata
from collections import OrderedDict
from difflib import SequenceMatcher
from threading import Lock
from time import monotonic

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from . import kerala
from . import providers as p
from .db import cities

COUNTRY_ABBR = {
    "uk": "united kingdom",
    "usa": "united states",
    "us": "united states",
    "uae": "united arab emirates",
}


def norm(text):
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return " ".join(
        "".join(
            ch
            if ch.isalnum()
            or (unicodedata.category(ch).startswith("M") and ord(ch) > 0x036F)
            else ""
            if unicodedata.combining(ch)
            else " "
            for ch in decomposed
        ).split()
    )


aliases = {
    **kerala.aliases,
    "allepy": "Alappuzha",
    "alleppy": "Alappuzha",
    "alepy": "Alappuzha",
    "munar": "Munnar",
    "bangalore": "Bengaluru",
    "banglore": "Bengaluru",
    "manli": "Manali",
    "pathanamtita": "Pathanamthitta",
    "pathanamthita": "Pathanamthitta",
    "pathanamthitta town": "Pathanamthitta",
    "pathanamthitta city": "Pathanamthitta",
    "പത്തനംതിട്ട": "Pathanamthitta",
    "മൂന്നാർ": "Munnar",
    "കേരളം": "Kerala",
    "കൊച്ചി": "Kochi",
    "ആലപ്പുഴ": "Alappuzha",
    "തൃശ്ശൂർ": "Thrissur",
    "മണാലി": "Manali",
    "ബെംഗളൂരു": "Bengaluru",
    "mumbay": "Mumbai",
    "മൂന്നാറിൽ": "Munnar",
    "bombay": "Mumbai",
    "madras": "Chennai",
    "calcutta": "Kolkata",
    "trivandrum": "Thiruvananthapuram",
    "calicut": "Kozhikode",
}
aliases = {norm(k): v for k, v in aliases.items()}


def standard(q):
    return aliases.get(norm(q), q.strip()) if p.offline else q.strip()


def reference(name, state, lat, lon, ref, kind):
    return {
        "name": name,
        "state_region": state,
        "country": "India",
        "latitude": lat,
        "longitude": lon,
        "external_id": "nominatim:" + ref,
        "provider_source": "OpenStreetMap",
        "summary": f"{name}, {state}, India",
        "kind": kind,
    }


town = reference(
    "Pathanamthitta", "Kerala", 9.2655337, 76.7871514, "node/359622163", "town"
)
town.update(
    image_url="/travel/kerala/pathanamthitta-town.jpg",
    image_credit="Benny Ajantha / Wikimedia Commons / CC BY-SA 4.0",
    image_source_url="https://commons.wikimedia.org/wiki/File:Pathanamthitta_Town.jpg",
)
district = reference(
    "Pathanamthitta district",
    "Kerala",
    9.2780841,
    76.9737443,
    "relation/2018176",
    "district",
)
district.update(
    image_url="/travel/kerala/pathanamthitta-cropped.jpg",
    image_credit="Pathanamthitta town / Prasanth Prakash / Wikimedia Commons / CC BY-SA 4.0",
    image_source_url="https://commons.wikimedia.org/wiki/File:Pathanamthitta_town_(cropped).jpg",
)
references = [
    town,
    district,
    reference(
        "Mumbai", "Maharashtra", 19.054999, 72.8692035, "relation/7888990", "city"
    ),
    reference(
        "Bengaluru", "Karnataka", 12.9767936, 77.590082, "relation/7902476", "city"
    ),
]
by_ref = {r["external_id"]: r for r in references}
known = {norm(r["name"]): r for r in references}


# Coordinates and type from OpenStreetMap. Do not infer rates, menus or availability.
def mumbai_venues():
    # Small offline snapshot from existing OpenStreetMap provider records.
    for name, tag, kind, ref, lat, lon in [
        (
            "Origami Japanese & Korean Restaurant",
            "restaurant",
            "node",
            10779234903,
            19.0611165,
            72.868149,
        ),
        ("BEST Museum", "museum", "node", 5056120381, 19.0466884, 72.8777111),
        ("City Park", "park", "way", 1056876768, 19.0566837, 72.8535638),
        ("Hotel Linkway", "hotel", "way", 357405699, 19.0650903, 72.8348496),
    ]:
        yield p.osm(kind, ref, name, tag, lat, lon, {})


def local_venues():
    for name, tag, kind, ref, lat, lon in [
        ("Hotel Hills Park", "hotel", "way", 921768109, 9.2669475, 76.8036924),
        ("Shanthi Hotel & Lodge", "hotel", "node", 7351760776, 9.2649903, 76.7866768),
        (
            "Aanandha Bawan Vegetarian Restaurant",
            "restaurant",
            "node",
            7346767491,
            9.2652443,
            76.7885008,
        ),
        (
            "Fil Fil Family Restaurant",
            "restaurant",
            "node",
            7350004609,
            9.2648012,
            76.7890922,
        ),
        (
            "CLOUD CITY RESTAURANT",
            "restaurant",
            "way",
            956087418,
            9.2700204,
            76.7797713,
        ),
        ("Subala Park", "park", "way", 797647255, 9.2775906, 76.7791691),
        (
            "Sree Dharma Shastha Temple",
            "attraction",
            "way",
            799123941,
            9.2654375,
            76.7884434,
        ),
        (
            "Perumthenaruvi Waterfall",
            "attraction",
            "node",
            3592519008,
            9.4128949,
            76.875874,
        ),
        ("Aranmula Temple", "attraction", "relation", 3824886, 9.3280391, 76.68783),
    ]:
        row = p.osm(kind, ref, name, tag, lat, lon, {})
        if ref == 3824886:
            row.update(
                image_url="/travel/kerala/aranmula-temple.jpg",
                image_credit="Sudhirn / Wikimedia Commons",
                image_license="CC BY 3.0",
                raw_metadata={
                    "photoSource": "https://commons.wikimedia.org/wiki/File:Aranmula_Temple.JPG"
                },
            )
        yield row


def label(r):
    return ", ".join(
        dict.fromkeys(
            v for v in [r["name"], r.get("state_region"), r.get("country")] if v
        )
    )


def remote(q, fallback=False):
    # Open-Meteo's GeoNames search supports fuzzy matching. Photon also covers
    # administrative areas and small settlements. Only return named geographic features.
    q = q.split(",", 1)[0].strip()
    queries = [q]
    if fallback:
        collapsed = re.sub(r"([a-zA-Z])\1+", r"\1", q).strip()
        words = q.split()
        probe = (
            " ".join(words[:-1]) + " " + words[-1][:1]
            if len(words) >= 2 and len(words[-1]) >= 2
            else q[: max(4, len(q) - 2)]
            if len(q) >= 6
            else ""
        )
        queries = list(
            dict.fromkeys(v for v in (collapsed, probe) if v and norm(v) != norm(q))
        )
    output = []
    seen_ids = set()

    def add(item):
        eid = item["external_id"]
        if eid not in seen_ids:
            seen_ids.add(eid)
            output.append(item)

    for term in queries:
        data = p.request(
            "https://geocoding-api.open-meteo.com/v1/search",
            {"name": term, "count": 10, "language": "en"},
            ttl=86400,
            interval=0.35,
            timeout=4,
        )
        batch_start = len(output)
        for a in data.get("results") or []:
            try:
                code = a.get("feature_code", "")
                kind = (
                    "country"
                    if code.startswith("PCL")
                    else "state"
                    if code == "ADM1"
                    else "district"
                    if code.startswith("ADM")
                    else "locality"
                    if code.startswith("PPL")
                    else ""
                )
                if not kind:
                    continue
                add(
                    {
                        "name": a["name"],
                        "latitude": float(a["latitude"]),
                        "longitude": float(a["longitude"]),
                        "country": a.get("country") or "",
                        "state_region": a.get("admin1") or "",
                        "external_id": "geonames:" + str(a["id"]),
                        "provider_source": "GeoNames / Open-Meteo",
                        "kind": kind,
                        "major": code in ("PPLC", "PPLA", "PPLA2")
                        or kind in ("country", "state"),
                    }
                )
            except (TypeError, KeyError, ValueError, AttributeError):
                continue
        if (
            not p.offline
            or len(output) == batch_start
            or not any(norm(x["name"]) == norm(term) for x in output[batch_start:])
        ):
            data = p.request(
                "https://photon.komoot.io/api/",
                {"q": term, "limit": 10, "lang": "en"},
                ttl=86400,
                interval=1.1,
                timeout=4,
            )
            for f in data.get("features") or []:
                try:
                    a = f["properties"]
                    kind = a.get("osm_value")
                    if kind == "administrative":
                        kind = a.get("type")
                    if kind not in p.types and kind not in (
                        "country",
                        "state",
                        "county",
                        "district",
                        "city",
                        "town",
                        "village",
                        "hamlet",
                        "suburb",
                        "locality",
                        "municipality",
                        "province",
                    ):
                        continue
                    lon, lat = f["geometry"]["coordinates"]
                    ref = {"N": "node", "W": "way", "R": "relation"}[a["osm_type"]]
                    add(
                        {
                            "name": a["name"],
                            "country": a.get("country") or "",
                            "state_region": a.get("state") or "",
                            "latitude": float(lat),
                            "longitude": float(lon),
                            "external_id": f"nominatim:{ref}/{a['osm_id']}",
                            "provider_source": "OpenStreetMap",
                            "kind": kind,
                            "feature_type": kind,
                            "major": kind in ("country", "state", "city", "province"),
                        }
                    )
                except (KeyError, ValueError, TypeError, AttributeError):
                    continue
    return [
        row
        for row in output
        if isinstance(row["name"], str)
        and row["name"]
        and -90 <= row["latitude"] <= 90
        and -180 <= row["longitude"] <= 180
        and len(label(row)) <= 120
    ]


def expand_country(key):
    parts = key.split()
    if len(parts) >= 2 and parts[-1] in COUNTRY_ABBR:
        return " ".join([*parts[:-1], COUNTRY_ABBR[parts[-1]]])
    return key


def similarity(key, name):
    if key == name:
        return 1.0
    if name.startswith(key):
        return 0.93
    if len(key) >= 3 and key in name:
        return 0.87
    if len(key) < 4 or abs(len(key) - len(name)) > max(4, len(key) // 2):
        return 0.0
    return min(0.91, SequenceMatcher(None, key, name, autojunk=False).ratio())


def row_similarity(key, row):
    expanded = expand_country(key)
    short_label = norm(
        ", ".join(dict.fromkeys(v for v in (row["name"], row.get("country")) if v))
    )
    targets = [norm(row["name"]), norm(label(row)), short_label]
    best = max(
        similarity(q_var, target)
        for q_var in (key, expanded)
        for target in targets
        if target
    )
    return best


selections = OrderedDict()
lock = Lock()


def candidates(db, q, external=True, *, fresh=None):
    key = norm(standard(q))
    if len(key) < 2:
        return []
    choices = []
    if p.offline:
        choices = [*references, kerala.region]
        for row in db.execute(
            select(
                cities.c.name,
                cities.c.external_id,
                cities.c.latitude,
                cities.c.longitude,
                cities.c.state_region,
                cities.c.country,
                cities.c.provider_source,
            )
        ).mappings():
            if row["external_id"] not in by_ref:
                choices.append({**dict(row), "major": True})

    def raw_score(row):
        return max(
            row_similarity(key, row),
            max(
                (
                    similarity(norm(q), alias) * 0.95
                    for alias, canonical in (aliases.items() if p.offline else [])
                    if canonical == row["name"]
                ),
                default=0,
            ),
        )

    def rank_score(row):
        s = raw_score(row)
        if s <= 0:
            return 0.0
        if s < 0.99 and (
            row.get("major") or row.get("kind") in ("country", "state", "city", "town")
        ):
            return min(0.985, s + 0.05)
        return s

    local_count = len(choices)
    if (
        external
        and len(key) >= 3
        and not any(row_similarity(key, r) == 1 for r in choices)
    ):
        query_str = standard(q)
        if not p.offline and LANDMARK.search(query_str):
            match = landmark(query_str)
            if match:
                choices.append(match)
        if not choices or p.offline:
            choices.extend(remote(query_str))
        if not any(raw_score(r) >= 0.99 for r in choices) and (
            re.search(r"([a-z])\1", key)
            or not any(raw_score(r) >= 0.76 for r in choices)
        ):
            choices.extend(remote(query_str, fallback=True))
    ranked = sorted(enumerate(choices), key=lambda pair: -rank_score(pair[1]))
    name_counts = {}
    for r in choices:
        nk = norm(r["name"])
        name_counts[nk] = name_counts.get(nk, 0) + 1
    output = []
    for i, row in ranked:
        if raw_score(row) < 0.70:
            continue
        if any(
            norm(a["name"]) == norm(row["name"])
            and p.distance(
                row["latitude"], row["longitude"], a["latitude"], a["longitude"]
            )
            < 10
            for a in output
        ):
            continue
        is_remote = i >= local_count
        value = (
            label(row)
            if is_remote or name_counts.get(norm(row["name"]), 0) > 1
            else row["name"]
        )
        if any(a["value"] == value for a in output):
            continue
        if is_remote:
            clean_row = {k: v for k, v in row.items() if k != "major"}
            if fresh is not None:
                fresh[value] = clean_row
            if p.offline:
                with lock:
                    selections[norm(value)] = (monotonic() + 86400, clean_row)
                    selections.move_to_end(norm(value))
                    if len(selections) > 512:
                        selections.popitem(last=False)
        output.append(
            {
                "name": row["name"],
                "label": label(row),
                "value": value,
                "kind": row.get("kind", "destination"),
                "latitude": row["latitude"],
                "longitude": row["longitude"],
                "source": row.get("provider_source", "Wikipedia"),
                "correction": norm(q) != norm(row["name"])
                and not norm(row["name"]).startswith(norm(q))
                and norm(q) != norm(value),
            }
        )
        if len(output) == 7:
            break
    return output


LANDMARK = re.compile(
    r"\b(beach|beech|waterfalls?|falls|temple|fort|palace|museum|lake|park|shrine|cathedral|tower|castle|monument|mosque|island|bridge|gardens?|sanctuary|peak|zoo|dam)\b",
    re.IGNORECASE,
)


def landmark(q):
    """Require a coordinate-bearing title match, not a mention in an unrelated article."""
    name, *qualifiers = [v.strip() for v in q.split(",") if v.strip()] or [""]
    if not name or "|" in name:
        return None

    def articles(titles):
        return (
            p.request(
                "https://en.wikipedia.org/w/api.php",
                {
                    "action": "query",
                    "format": "json",
                    "titles": "|".join(titles[:3]),
                    "redirects": 1,
                    "prop": "coordinates|extracts|pageimages",
                    "piprop": "name",
                    "pilicense": "free",
                    "exintro": 1,
                    "explaintext": 1,
                    "exsentences": 2,
                    "exlimit": 3,
                },
                timeout=6,
            )
            .get("query", {})
            .get("pages", {})
        )

    pages = articles(list(dict.fromkeys([name, name.title()])))
    if not any(v.get("coordinates") for v in pages.values()):
        data = p.request(
            "https://en.wikipedia.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "list": "search",
                "srsearch": name,
                "srlimit": 5,
                "srprop": "",
                "srinfo": "suggestion",
            },
            timeout=5,
        )
        query = data.get("query") or {}
        suggestion = query.get("searchinfo", {}).get("suggestion", "")
        titles = [v["title"] for v in query.get("search", []) if v.get("title")]
        if suggestion:
            titles.append(suggestion.title())
        candidates = [
            v
            for v in titles
            if SequenceMatcher(None, norm(name), norm(v)).ratio() >= 0.89
        ]
        if candidates:
            pages = articles(candidates)
    for page in sorted(
        pages.values(), key=lambda x: norm(x.get("title", "")) != norm(name)
    ):
        point = next(iter(page.get("coordinates", [])), None)
        if not point or point.get("globe", "earth") != "earth":
            continue
        if SequenceMatcher(None, norm(name), norm(page["title"])).ratio() < 0.89:
            continue
        summary = page.get("extract", "")
        if any(norm(v) not in norm(summary + " " + page["title"]) for v in qualifiers):
            continue
        return {
            "name": page["title"],
            "latitude": point["lat"],
            "longitude": point["lon"],
            "country": "",
            "state_region": "",
            "provider_source": "Wikimedia",
            "summary": summary[:700],
            "external_id": "wikipedia:" + str(page["pageid"]),
            "feature_type": "attraction",
            "kind": "attraction",
            "commons_file": page.get("pageimage"),
        }
    # Search nearby typed features around a matching name, never return a road as a beach.
    match = re.fullmatch(
        r"(.{3,}) (beach|beech|waterfalls?|temple)", name, re.IGNORECASE
    )
    if match:
        term = match[1]
        suffix = match[2].lower()
        tag = (
            "natural:beach"
            if suffix in ("beach", "beech")
            else "amenity:place_of_worship"
            if suffix == "temple"
            else "waterway:waterfall"
        )
        around = p.request(
            "https://photon.komoot.io/api/", {"q": name, "limit": 5, "lang": "en"}
        )
        for anchor in around.get("features", []):
            text = anchor["properties"].get("name", "")
            if (
                SequenceMatcher(None, norm(term), norm(text)[: len(norm(term))]).ratio()
                < 0.85
            ):
                continue
            lon, lat = anchor["geometry"]["coordinates"]
            nearby = p.request(
                "https://photon.komoot.io/reverse",
                {
                    "lat": lat,
                    "lon": lon,
                    "lang": "en",
                    "radius": 2,
                    "limit": 10,
                    "osm_tag": tag,
                },
            )
            for f in nearby.get("features", []):
                props = f["properties"]
                value = props.get("osm_value")
                title = props.get("name", "")
                if (
                    not title
                    or value != tag.split(":")[1]
                    or any(
                        norm(q) not in norm(" ".join(str(v) for v in props.values()))
                        for q in qualifiers
                    )
                ):
                    continue
                if (
                    max(
                        SequenceMatcher(None, norm(title), norm(x)).ratio()
                        for x in (term, name)
                    )
                    < 0.87
                ):
                    continue
                x, y = f["geometry"]["coordinates"]
                kind = {"N": "node", "W": "way", "R": "relation"}[props["osm_type"]]
                return {
                    "name": title
                    + (
                        " Beach"
                        if value == "beach" and "beach" not in title.lower()
                        else ""
                    ),
                    "latitude": y,
                    "longitude": x,
                    "country": props.get("country", ""),
                    "state_region": props.get("state", ""),
                    "provider_source": "OpenStreetMap",
                    "external_id": f"nominatim:{kind}/{props['osm_id']}",
                    "feature_type": value,
                    "kind": value,
                }
            break
    return None


def resolve(db, q):
    q = standard(q)
    key = norm(q)
    if not key:
        return None
    if not p.offline:
        specific = LANDMARK.search(q.split(",")[0])
        geo = landmark(q) if specific else None
        if not geo:
            geo = p.geocode(q)
            if geo and (
                geo.get("feature_type")
                in {
                    "bus_stop",
                    "bus_station",
                    "unclassified",
                    "residential",
                    "service",
                    "footway",
                    "secondary",
                    "primary",
                    "tertiary",
                    "motorway",
                }
                or (
                    specific
                    and (
                        geo.get("feature_type") not in p.types
                        or SequenceMatcher(
                            None, norm(q.split(",")[0]), norm(geo["name"])
                        ).ratio()
                        < 0.85
                    )
                )
            ):
                geo = None
        if not geo and len(key) >= 3:
            fresh = {}
            for option in candidates(db, q, fresh=fresh):
                if specific and option["kind"] not in p.types:
                    continue
                if (
                    max(
                        SequenceMatcher(None, key, norm(option[k])).ratio()
                        for k in ("name", "value")
                    )
                    >= 0.8
                ):
                    geo = fresh.get(option["value"])
                    if geo:
                        break
        return persist_location(db, geo) if geo else None
    if key == "kerala":
        return kerala.region
    special = known.get(key) or next(
        (r for r in references if row_similarity(key, r) == 1), None
    )
    with lock:
        expires, selected = selections.get(key, (0, None))
    if expires < monotonic():
        selected = None
    geo = special or selected
    condition = (
        cities.c.external_id == geo["external_id"]
        if geo
        else func.lower(cities.c.name) == q.lower()
    )
    existing = (
        db.execute(select(cities).where(condition).order_by(cities.c.id))
        .mappings()
        .first()
    )
    if not existing and selected and not special:
        # The same settlement may have both a GeoNames and an OSM ID.
        for candidate in db.execute(
            select(cities).where(
                func.lower(cities.c.name) == selected["name"].lower(),
                cities.c.country == selected["country"],
            )
        ).mappings():
            if (
                p.distance(
                    candidate["latitude"],
                    candidate["longitude"],
                    selected["latitude"],
                    selected["longitude"],
                )
                < 5
            ):
                return dict(candidate)
    if not existing and not geo:
        expanded = expand_country(key)
        for row in db.execute(select(cities).order_by(cities.c.id)).mappings():
            short = norm(
                ", ".join(dict.fromkeys(v for v in (row["name"], row["country"]) if v))
            )
            if row["external_id"] not in by_ref and expanded in {
                norm(label(row)),
                short,
            }:
                existing = row
                break
    if existing:
        return {**existing, **(special or {})}
    if not geo:
        geo = p.geocode(q)
        if not geo:
            geo = next((r for r in remote(q) if row_similarity(key, r) == 1), None)
    if not geo and len(key) >= 4:
        for option in candidates(db, q, external=not p.offline):
            opt_row = {
                "name": option["name"],
                "state_region": "",
                "country": option["label"].split(", ")[-1]
                if ", " in option["label"]
                else "",
            }
            if (
                max(
                    similarity(key, norm(option["name"])),
                    similarity(key, norm(option["label"])),
                    row_similarity(key, opt_row),
                )
                >= 0.78
            ):
                with lock:
                    _, cached = selections.get(norm(option["value"]), (0, None))
                if cached:
                    geo = cached
                else:
                    existing = (
                        db.execute(
                            select(cities)
                            .where(func.lower(cities.c.name) == option["name"].lower())
                            .order_by(cities.c.id)
                        )
                        .mappings()
                        .first()
                    )
                    if existing:
                        return {
                            **existing,
                            **(known.get(norm(existing["name"])) or {}),
                        }
                    special_match = known.get(norm(option["name"]))
                    if special_match:
                        geo = special_match
                break
    if not geo:
        return None
    return persist_location(db, geo)


def persist_location(db, geo):
    geo = geo.copy()
    identity = geo.pop("wikidata_id", None)
    image = geo.pop("commons_file", None)
    feature_type = geo.pop("feature_type", None)
    kind = geo.pop("admin_kind", None) or geo.get("kind") or feature_type
    bounds = geo.pop("bounds", None)
    geo.pop("kind", None)
    geo.pop("major", None)
    geo.setdefault("summary", label(geo))
    geo["slug"] = geo["external_id"].replace(":", "-").replace("/", "-")
    db.execute(insert(cities).values(**geo).on_conflict_do_nothing())
    geo["id"] = db.scalar(
        select(cities.c.id).where(cities.c.external_id == geo["external_id"])
    )
    geo["admin_kind"] = kind
    if bounds:
        geo["bounds"] = bounds
    if identity:
        geo["wikidata_id"] = identity
    if image:
        geo["commons_file"] = image
    if feature_type:
        geo["feature_type"] = feature_type
    return geo
