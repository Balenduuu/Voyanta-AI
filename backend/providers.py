"""Bounded, synchronous clients called by FastAPI's worker threads."""

import math
import re
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar, copy_context
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from html import unescape
from os import getenv
from threading import Lock
from time import monotonic, sleep, time
from urllib.parse import unquote, urlsplit

import httpx

from .config import google, offline

client = httpx.Client(
    timeout=6,
    headers={
        "User-Agent": getenv(
            "PROVIDER_AGENT", "VoyantaAI/2.0 (educational travel planner)"
        )
    },
)
host_locks = defaultdict(Lock)
cooldowns = {}
last_call = {}
pool = ThreadPoolExecutor(max_workers=4)


def retry_delay(response):
    raw = response.headers.get("Retry-After", "")
    try:
        seconds = (
            int(raw)
            if raw.isdecimal()
            else parsedate_to_datetime(raw).timestamp() - time()
        )
        return max(1, seconds)
    except (ValueError, TypeError, OverflowError):
        return 60


# Request-scoped diagnostics, including worker threads used by collect().
lookups = ContextVar("request_lookups", default=None)
retrievals = ContextVar("request_sources", default=None)


def timestamp():
    return datetime.now(UTC).isoformat(timespec="seconds")


failures = ContextVar("discovery_failures", default=None)


def unavailable(host, cached):
    report = failures.get()
    if report is not None:
        report.add(host)
    return cached


def request(url, params, ttl=1200, interval=0, **kw):
    if offline:
        return {}
    host = urlsplit(url).hostname
    key = (url, str(params), str(kw.get("json")), str(kw.get("data")))
    if host in ("en.wikipedia.org", "commons.wikimedia.org"):
        interval = max(1.1, interval)
    if host == "photon.komoot.io":
        interval = max(1.1, interval)
    # Serialize a provider's calls, including concurrent misses for the same data.
    with host_locks[host]:
        # Share repeated lookups inside one HTTP request only (planner segments, photos).
        scoped = lookups.get()
        stale = {}
        if scoped is not None and key in scoped:
            return scoped[key]
        if cooldowns.get(host, 0) > monotonic():
            return unavailable(host, stale)
        sleep(max(0, last_call.get(host, 0) + interval - monotonic()))
        last_call[host] = monotonic()
        try:
            method = "POST" if "json" in kw or "data" in kw else "GET"
            for attempt in range(2):
                try:
                    response = client.request(method, url, params=params, **kw)
                except httpx.TransportError:
                    if (
                        attempt
                        or method != "GET"
                        or host
                        not in (
                            "photon.komoot.io",
                            "geocoding-api.open-meteo.com",
                            "nominatim.openstreetmap.org",
                        )
                    ):
                        raise
                else:
                    if (
                        attempt
                        or method != "GET"
                        or response.status_code not in (502, 503, 504)
                        or response.headers.get("Retry-After")
                        or host
                        not in (
                            "photon.komoot.io",
                            "geocoding-api.open-meteo.com",
                            "nominatim.openstreetmap.org",
                        )
                    ):
                        break
                sleep(max(0.5, interval))
                last_call[host] = monotonic()
            if response.status_code in (429, 502, 503, 504):
                cooldowns[host] = monotonic() + retry_delay(response)
                return unavailable(host, stale)
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, list if "addressdetails" in params else dict) or (
                isinstance(data, dict) and ("error" in data or "remark" in data)
            ):
                # A busy Commons search index does not affect direct file metadata.
                if not (
                    isinstance(data, dict)
                    and isinstance(data.get("error"), dict)
                    and data["error"].get("code") == "cirrussearch-too-busy-error"
                ):
                    cooldowns[host] = monotonic() + 30
                return unavailable(host, stale)
        except (ValueError, httpx.HTTPError):
            cooldowns[host] = monotonic() + 10
            return unavailable(host, stale)
        if scoped is not None:
            scoped[key] = data
        events = retrievals.get()
        if events is not None:
            events[host] = timestamp()
        return data


def driving(points):
    coords = ";".join(f"{lon:.6f},{lat:.6f}" for lat, lon in points)
    base = getenv("OSRM_URL", "https://router.project-osrm.org").rstrip("/")
    result = request(
        f"{base}/route/v1/driving/{coords}",
        {"overview": "simplified", "geometries": "geojson", "steps": "false"},
        ttl=3600,
        interval=1.1,
        timeout=12,
    )
    if not isinstance(result, dict) or result.get("code") != "Ok":
        return None
    try:
        route = result["routes"][0]
        line = route["geometry"]["coordinates"]
        if not 2 <= len(line) <= 50000 or not all(
            -180 <= x <= 180 and -90 <= y <= 90 for x, y in line
        ):
            return None
        meters, seconds = route["distance"], route["duration"]
        if not (0 < meters < 1e8 and 0 < seconds < 1e8):
            return None
        return {
            "points": [[y, x] for x, y in line],
            "distanceKm": round(meters / 1000, 2),
            "minutes": math.ceil(seconds / 60),
            "source": "OSRM / OpenStreetMap",
        }
    except (IndexError, KeyError, TypeError, ValueError):
        return None


def distance(a, b, x, y):
    d = (
        math.sin(math.radians(x - a) / 2) ** 2
        + math.cos(math.radians(a))
        * math.cos(math.radians(x))
        * math.sin(math.radians(y - b) / 2) ** 2
    )
    return round(12742 * math.asin(math.sqrt(min(1, d))), 2)


def canonical(name, lat, lon):
    text = unicodedata.normalize("NFKC", name).lower()
    short = re.sub(
        r"\b(the|hotel|resort|spa|restaurant|cafe|bistro|inn|suites|palace|hostel|homestay|villa)\b",
        " ",
        text,
    )
    norm = re.sub(r"[\W_]+", "_", short).strip("_") or text.replace(" ", "_")
    return {"normalized_name": norm, "canonical_key": f"{norm}|{lat:.3f}|{lon:.3f}"}


def safe(url):
    try:
        parsed = urlsplit(url or "")
        if (
            parsed.scheme in ("http", "https")
            and parsed.hostname
            and not parsed.username
        ):
            return url
    except ValueError:
        pass
    return None


def geocode(query):
    if offline or not query:
        return None
    try:
        results = request(
            getenv("NOMINATIM_URL", "https://nominatim.openstreetmap.org/search"),
            {
                "q": query,
                "format": "jsonv2",
                "limit": 1,
                "addressdetails": 1,
                "extratags": 1,
                "accept-language": "en",
            },
            86400,
            interval=1.1,
            timeout=5,
        )
        if not isinstance(results, list) or not results:
            return None
        row = results[0]
        if (
            not isinstance(row, dict)
            or not all(k in row for k in ("osm_type", "osm_id", "lat", "lon"))
            or not (-90 <= float(row["lat"]) <= 90 and -180 <= float(row["lon"]) <= 180)
        ):
            return None
    except (TypeError, ValueError):
        return None
    address = row.get("address") or {}
    if not isinstance(address, dict):
        return None
    return {
        "feature_type": row.get("type"),
        "wikidata_id": (row.get("extratags") or {}).get("wikidata"),
        "name": row.get("name") or query,
        "latitude": float(row["lat"]),
        "longitude": float(row["lon"]),
        "country": address.get("country", ""),
        "state_region": address.get("state", ""),
        "summary": row.get("display_name", ""),
        "external_id": f"nominatim:{row['osm_type']}/{row['osm_id']}",
        "provider_source": "OpenStreetMap",
    }


def condition(code):
    if code == 0:
        return "Clear"
    if code < 4:
        return "Cloudy" if code == 3 else "Partly cloudy"
    if code < 50:
        return "Fog"
    if code < 60:
        return "Drizzle"
    if code < 70 or 80 <= code <= 82:
        return "Rain"
    return "Snow" if code < 95 else "Thunderstorms"


def forecast(lat, lon):
    try:
        return parse_forecast(lat, lon)
    except (AttributeError, KeyError, IndexError, TypeError, ValueError):
        return None


def parse_forecast(lat, lon):
    data = request(
        "https://api.open-meteo.com/v1/forecast",
        {
            "latitude": round(lat, 4),
            "longitude": round(lon, 4),
            "timezone": "auto",
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max",
            "forecast_days": 7,
        },
        1800,
    )
    if not data.get("current") or not data.get("daily"):
        return None
    c, d = data["current"], data["daily"]
    days = [
        {
            "date": date,
            "tempMaxC": d["temperature_2m_max"][i],
            "tempMinC": d["temperature_2m_min"][i],
            "precipitationProb": d["precipitation_probability_max"][i],
            "weatherCode": d["weather_code"][i],
            "condition": condition(d["weather_code"][i]),
            "sunrise": d["sunrise"][i],
            "sunset": d["sunset"][i],
            "uvIndexMax": d["uv_index_max"][i],
        }
        for i, date in enumerate(d["time"])
        if d["weather_code"][i] is not None
    ]
    return {
        "latitude": lat,
        "longitude": lon,
        "timezone": data["timezone"],
        "currentTimeIso": c["time"],
        "currentTempC": c["temperature_2m"],
        "feelsLikeC": c["apparent_temperature"],
        "windKmh": c["wind_speed_10m"],
        "humidityPercent": c["relative_humidity_2m"],
        "condition": condition(c["weather_code"]),
        "daily": days,
        "source": "Open-Meteo",
        "attributionUrl": "https://open-meteo.com/",
    }


types = {
    "hotel": "hotel",
    "motel": "hotel",
    "resort": "resort",
    "guest_house": "homestay",
    "hostel": "homestay",
    "chalet": "homestay",
    "restaurant": "restaurant",
    "fast_food": "restaurant",
    "food_court": "restaurant",
    "cafe": "cafe",
    "viewpoint": "viewpoint",
    "museum": "attraction",
    "gallery": "attraction",
    "attraction": "attraction",
    "castle": "attraction",
    "fort": "attraction",
    "monument": "attraction",
    "park": "experience",
    "garden": "experience",
    "zoo": "experience",
    "aquarium": "experience",
    "theme_park": "experience",
    "water_park": "experience",
    "waterfall": "attraction",
    "nature_reserve": "experience",
    "peak": "viewpoint",
    "beach": "attraction",
    "place_of_worship": "attraction",
    "temple": "attraction",
}


def osm(kind, ref, name, value, lat, lon, tags):
    category = types.get(value)
    if (
        not name
        or name.strip().casefold()
        in {
            "canteen",
            "restaurant",
            "hotel",
            "temple",
            "church",
            "park",
            "mosque",
            "cafe",
            "beach",
        }
        or (
            value == "park"
            and re.search(r"pay.?&.?park|parking|car park", name, re.IGNORECASE)
        )
        or not category
        or not ref
        or kind not in ("node", "way", "relation")
    ):
        return
    if category == "homestay" and re.search(
        r"\b(college|university|student|students|school|dormitory|staff|workers)\b",
        name,
        re.IGNORECASE,
    ):
        return
    if category == "hotel" and "resort" in name.lower():
        category = "resort"
    address = ", ".join(
        str(tags[k])
        for k in [
            "addr:housenumber",
            "addr:street",
            "addr:city",
            "addr:postcode",
            "housenumber",
            "street",
            "city",
        ]
        if tags.get(k)
    )
    commons = tags.get("wikimedia_commons")
    image = tags.get("image", "")
    if not str(commons).startswith("File:") and isinstance(image, str):
        if image.startswith("File:"):
            commons = image
        elif image.startswith("https://commons.wikimedia.org/wiki/File:"):
            commons = unquote(urlsplit(image).path.removeprefix("/wiki/"))
    return {
        "commons_file": commons,
        "linked_entity": tags.get("wikidata"),
        "name": name,
        "category": category,
        "latitude": lat,
        "longitude": lon,
        "city": tags.get("addr:city")
        or tags.get("city")
        or tags.get("town")
        or tags.get("village")
        or "",
        "country": tags.get("addr:country") or tags.get("country") or "",
        "primary_provider": "openstreetmap",
        "external_id": f"osm:{kind}/{ref}",
        "source_url": f"https://www.openstreetmap.org/{kind}/{ref}",
        "address": address,
        "website": safe(tags.get("website") or tags.get("contact:website")),
        "phone": tags.get("phone") or tags.get("contact:phone"),
        "opening_hours": tags.get("opening_hours"),
        "cuisine": tags.get("cuisine"),
        "facilities": [
            k
            for k in (
                "wheelchair",
                "internet_access",
                "outdoor_seating",
                "parking",
                "air_conditioning",
            )
            if tags.get(k) == "yes"
        ],
        "entry_fee": tags.get("charge")
        or ("Free" if tags.get("fee") == "no" else None),
        "description": tags.get("description:en") or tags.get("description"),
        "raw_metadata": {
            "placeType": value.replace("_", " "),
            "region": tags.get("state") or tags.get("addr:state"),
            "stayType": (
                "Homestay"
                if re.search(r"home\s?stay", name, re.IGNORECASE)
                else value.replace("_", " ").title()
            )
            if category == "homestay"
            else None,
            "menuUrl": safe(
                tags.get("website:menu") or tags.get("contact:menu") or tags.get("menu")
            ),
        },
    }


MAX_DISTANCE_KM = 35
VENUE_GROUPS = {
    "stays": ("hotel", "resort", "homestay"),
    "food": ("restaurant", "cafe", "food"),
    "experiences": ("attraction", "experience", "viewpoint"),
}


RADIUS_KM = 12
TOPIC_TYPES = {"beach": "beach", "waterfall": "waterfall", "temple": "place_of_worship"}
PHOTON_GROUPS = {
    "stays": [
        "tourism:hotel",
        "tourism:motel",
        "tourism:guest_house",
        "tourism:hostel",
        "tourism:resort",
        "leisure:resort",
        "tourism:chalet",
    ],
    "food": [
        "amenity:restaurant",
        "amenity:cafe",
        "amenity:food_court",
        "amenity:fast_food",
    ],
    "experiences": [
        "natural:beach",
        "waterway:waterfall",
        "natural:peak",
        "tourism:attraction",
        "tourism:viewpoint",
        "tourism:museum",
        "historic:fort",
        "leisure:park",
        "leisure:garden",
        "tourism:theme_park",
        "tourism:zoo",
        "amenity:place_of_worship",
    ],
}


def photon(lat, lon, city, category):
    # A text search for "hotel <landmark>" matches roads and distant towns.
    # Reverse search by OSM tag keeps venues inside the selected area.
    group_tags = PHOTON_GROUPS.copy()
    if category == "all":
        # Cafes can disappear entirely behind a dense cluster of restaurants.
        group_tags["food"] = [t for t in group_tags["food"] if t != "amenity:cafe"]
        group_tags["cafe"] = ["amenity:cafe"]
        # Separate activities from dense landmark clusters in reverse search.
        activities = [
            tag
            for tag in group_tags["experiences"]
            if types.get(tag.split(":")[1]) == "experience"
        ]
        group_tags["experiences"] = [
            tag for tag in group_tags["experiences"] if tag not in activities
        ]
        group_tags["experience"] = activities + [
            "tourism:aquarium",
            "leisure:water_park",
            "leisure:nature_reserve",
        ]
    for group, tags in group_tags.items():
        if category not in ("all", group):
            tags = [
                t
                for t in tags
                if t.split(":")[1] == TOPIC_TYPES.get(category)
                or types.get(t.split(":")[1]) == category
                or (category == "resort" and t == "tourism:hotel")
            ]
        if not tags:
            continue
        data = request(
            "https://photon.komoot.io/reverse",
            {
                "lat": lat,
                "lon": lon,
                "radius": RADIUS_KM,
                "osm_tag": tags,
                "lang": "en",
                "limit": 40,
            },
            timeout=6,
        )
        for f in data.get("features", []):
            props = f.get("properties", {})
            name = props.get("name", "")
            x, y = f["geometry"]["coordinates"]
            yield osm(
                {"N": "node", "W": "way", "R": "relation"}.get(props.get("osm_type")),
                props.get("osm_id"),
                name,
                props.get("osm_value"),
                y,
                x,
                props,
            )


def overpass(lat, lon, city, category):
    groups = {
        "tourism": "hotel|motel|resort|guest_house|hostel|chalet|attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park",
        "amenity": "restaurant|cafe|fast_food|food_court|place_of_worship",
        "waterway": "waterfall",
        "leisure": "park|garden|nature_reserve|water_park|resort",
        "natural": "waterfall|beach|peak",
        "historic": "monument|castle|fort",
    }
    wanted = VENUE_GROUPS.get(category, (category,))

    def selectors(radius):
        clauses = []
        for key, pattern in groups.items():
            values = [
                v
                for v in pattern.split("|")
                if category == "all"
                or v == TOPIC_TYPES.get(category)
                or types[v] in wanted
                or (category == "resort" and v == "hotel")
            ]
            if not values:
                continue
            name_filter = (
                '["name"~"resort",i]'
                if category == "resort" and key == "tourism"
                else '["name"]'
            )
            clauses.append(
                f'nwr(around:{radius},{lat},{lon})["{key}"~"^({"|".join(values)})$"]{name_filter};'
            )
        return "".join(clauses)

    configured = getenv("OVERPASS_URL")
    endpoints = (
        [configured]
        if configured
        else [
            "https://overpass-api.de/api/interpreter",
            "https://overpass.private.coffee/api/interpreter",
        ]
    )
    data = {}
    for radius in (5000, RADIUS_KM * 1000):
        for endpoint in endpoints:
            response = request(
                endpoint,
                {
                    "data": "[out:json][timeout:9];("
                    + selectors(radius)
                    + ");out center 100;"
                },
                interval=1.1,
                timeout=5,
            )
            if isinstance(response.get("elements"), list):
                previous = {(e["type"], e["id"]): e for e in data.get("elements", [])}
                previous.update({(e["type"], e["id"]): e for e in response["elements"]})
                data = {"elements": list(previous.values())}
                break
        else:
            break  # No available provider. Do not repeat failed calls at a wider radius.
        if len(data["elements"]) >= 12:
            break
    for el in data.get("elements", []):
        t = el.get("tags", {})
        center = el.get("center", el)
        yield osm(
            el["type"],
            el["id"],
            t.get("name:en") or t.get("name"),
            next((t[k] for k in groups if t.get(k) in types), None),
            center.get("lat"),
            center.get("lon"),
            t,
        )


def wikipedia(lat, lon, city, category):
    if (
        category not in ("all", "experiences", "attraction")
        and category not in TOPIC_TYPES
    ):
        return
    data = request(
        "https://en.wikipedia.org/w/api.php",
        {
            "action": "query",
            "format": "json",
            "generator": "geosearch",
            "ggscoord": f"{lat}|{lon}",
            "ggsradius": 10000,
            "ggslimit": 50,
            "prop": "coordinates|extracts|pageimages",
            "exintro": 1,
            "exsentences": 2,
            "explaintext": 1,
            "exlimit": 20,
            "pilimit": 50,
            "colimit": 50,
            "piprop": "name",
            "pilicense": "free",
        },
    )
    for p in data.get("query", {}).get("pages", {}).values():
        coord = next(iter(p.get("coordinates", [])), None)
        if not coord or distance(lat, lon, coord["lat"], coord["lon"]) > 10:
            continue
        # A landmark in the address alone does not make the subject a visitor attraction.
        subject = p["title"].split(",")[0]
        if re.search(
            r"\b(school|college|university|station|hospital|district|airport|railway|road|junction|municipality|constituency)\b",
            subject,
            re.IGNORECASE,
        ):
            continue
        if not re.search(
            r"\b(lighthouse|sanctuary|botanical garden|museum|gallery|castle|temple|shrine|palace|cathedral|monument|fort|gardens?|zoo|aquarium|memorial|basilica|mosque|abbey|pagoda|waterfalls?|beach|falls|park)\b",
            subject,
            re.IGNORECASE,
        ):
            continue
        yield {
            "commons_file": p.get("pageimage"),
            "description": p.get("extract", "")[:700],
            "name": p["title"],
            "category": "attraction",
            "latitude": coord["lat"],
            "longitude": coord["lon"],
            "primary_provider": "wikipedia",
            "external_id": "wikipedia:" + str(p["pageid"]),
            "source_url": "https://en.wikipedia.org/?curid=" + str(p["pageid"]),
        }


def google_places(lat, lon, city, category):
    if not google:
        return
    mask = "id,displayName,location,types,formattedAddress,websiteUri,googleMapsUri,rating,userRatingCount,regularOpeningHours,nationalPhoneNumber,photos"
    data = request(
        "https://places.googleapis.com/v1/places:searchText",
        {},
        headers={
            "X-Goog-Api-Key": google,
            "X-Goog-FieldMask": ",".join("places." + v for v in mask.split(",")),
        },
        json={
            "textQuery": (category if category != "all" else "attractions")
            + " in "
            + city,
            "locationBias": {
                "circle": {
                    "center": {"latitude": lat, "longitude": lon},
                    "radius": 5000,
                }
            },
        },
    )
    mapping = {
        **types,
        "lodging": "hotel",
        "resort_hotel": "resort",
        "tourist_attraction": "attraction",
    }
    for p in data.get("places", []):
        cat = next((mapping[k] for k in p["types"] if k in mapping), None)
        if not cat:
            continue
        photo = next(iter(p.get("photos", [])), {})
        yield {
            "name": p["displayName"]["text"],
            "category": cat,
            "latitude": p["location"]["latitude"],
            "longitude": p["location"]["longitude"],
            "primary_provider": "google_places",
            "external_id": "google:" + p["id"],
            "source_url": safe(p.get("googleMapsUri")),
            "website": safe(p.get("websiteUri")),
            "phone": p.get("nationalPhoneNumber"),
            "rating": p.get("rating"),
            "review_count": p.get("userRatingCount"),
            "address": p.get("formattedAddress", ""),
            "opening_hours": "; ".join(
                p.get("regularOpeningHours", {}).get("weekdayDescriptions", [])
            ),
            "image_url": "/api/places/google-photo?name=" + photo["name"]
            if photo.get("name")
            else None,
            "image_credit": ", ".join(
                a["displayName"] for a in photo.get("authorAttributions", [])
            )
            or "Google Places",
        }


def venue_details(rows):
    """Resolve sparse Photon venue tags in bounded batches by their original OSM IDs."""
    for kind in ("node", "way"):
        venues = {
            r["external_id"].split("/")[1]: r
            for r in rows
            if r["external_id"].startswith("osm:" + kind + "/")
            and r["category"]
            in (*VENUE_GROUPS["stays"], *VENUE_GROUPS["food"], "experience")
            and not (r.get("phone") or r.get("website") or r.get("opening_hours"))
        }
        if not venues:
            continue
        batch = kind + "s"
        response = request(
            f"https://api.openstreetmap.org/api/0.6/{batch}.json",
            {batch: ",".join(list(venues)[:48])},
            interval=1.1,
            timeout=4,
        )
        for obj in response.get("elements", []):
            row = venues.get(str(obj.get("id")))
            if not row or obj.get("type") != kind:
                continue
            tags = obj.get("tags") or {}
            value = next(
                (
                    tags.get(k)
                    for k in ("tourism", "amenity", "leisure")
                    if tags.get(k) in types
                ),
                None,
            )
            details = osm(
                kind,
                obj["id"],
                tags.get("name:en") or tags.get("name"),
                value,
                row["latitude"],
                row["longitude"],
                tags,
            )
            if details and details["category"] == row["category"]:
                row.update(
                    {k: v for k, v in details.items() if v and k != "raw_metadata"}
                )
                row["raw_metadata"].update(
                    {k: v for k, v in details["raw_metadata"].items() if v}
                )


def balanced_candidates(rows):
    positions = defaultdict(int)

    def position(row):
        category = row["category"]
        positions[category] += 1
        return positions[category]

    return sorted(rows, key=position)


def collect(args):
    def fetch(fn):
        try:
            return list(fn(*args))
        except (ValueError, KeyError, IndexError, TypeError, AttributeError):
            return unavailable(fn.__name__, [])

    results = []
    tasks = [
        pool.submit(copy_context().run, fetch, fn)
        for fn in (photon, overpass, wikipedia, google_places)
    ]
    seen = {}
    for task in tasks:
        batch = task.result()
        for p in batch:
            if (
                p
                and isinstance(p.get("latitude"), (float, int))
                and -90 <= p["latitude"] <= 90
                and isinstance(p.get("longitude"), (float, int))
                and -180 <= p["longitude"] <= 180
                and distance(*args[:2], p["latitude"], p["longitude"]) <= RADIUS_KM
            ):
                key = p["external_id"]
                if key in seen:
                    seen[key].update({k: v for k, v in p.items() if v})
                else:
                    seen[key] = p
                    results.append(p)
    results.sort(key=lambda row: distance(*args[:2], row["latitude"], row["longitude"]))
    try:
        venue_details(balanced_candidates(results))
    except (KeyError, TypeError, AttributeError, IndexError, ValueError):
        unavailable("api.openstreetmap.org", [])
    try:
        # Share the bounded title lookup across categories even when Wikipedia
        # already returned enough illustrated landmarks.
        match_photos(balanced_candidates(results))
        enrich(results)
        missing = [r for r in results if not r.get("image_url")]
        venues = [
            r
            for r in missing
            if r["category"] in (*VENUE_GROUPS["stays"], *VENUE_GROUPS["food"])
        ]
        if venues or len(missing) == len(results):
            nearby_files(balanced_candidates(venues or missing), *args[:2])
            enrich([r for r in missing if r.get("commons_file")])
    except (KeyError, TypeError, AttributeError, IndexError, ValueError):
        pass
    yield from results


def nearby_files(rows, lat, lon):
    """Match Commons files by the full subject name and camera location, never proximity alone."""

    def key(text):
        return re.sub(
            r"[\W_]+", " ", unicodedata.normalize("NFKC", text).casefold()
        ).strip()

    candidates = defaultdict(list)
    for row in rows:
        if row.get("image_url") or row.get("linked_entity") or row.get("commons_file"):
            continue
        name = key(row["name"])
        if len(name) >= 8 and len(name.split()) >= 2:
            candidates[name].append(row)
    if not candidates:
        return
    venue_search = any(
        row.get("category") in (*VENUE_GROUPS["stays"], *VENUE_GROUPS["food"])
        for row in rows
    )
    if venue_search:
        names = sorted(
            (n for n in candidates if len(n) <= 42),
            key=lambda name: not candidates[name][0].get("website"),
        )[:10]
        if not names:
            return
        params = {
            "generator": "search",
            "gsrnamespace": 6,
            "gsrlimit": 50,
            "gsrsearch": " OR ".join(f'"{name}"' for name in names),
            "prop": "coordinates",
            "colimit": 50,
        }
    else:
        params = {
            "list": "geosearch",
            "gscoord": f"{lat}|{lon}",
            "gsnamespace": 6,
            "gsradius": 10000,
            "gslimit": 250,
        }
    response = request(
        "https://commons.wikimedia.org/w/api.php",
        {"action": "query", "format": "json", **params},
        timeout=5,
    )
    query = response.get("query", {})
    files = query.get("geosearch", [])
    for page in query.get("pages", {}).values():
        coords = page.get("coordinates") or []
        if coords:
            files.append({"title": page.get("title", ""), **coords[0]})
    for file in files:
        title = file.get("title", "")
        if not re.fullmatch(r"File:.+\.(?:jpg|jpeg|webp)", title, re.IGNORECASE):
            continue
        subject = key(title[5:].rsplit(".", 1)[0])
        for name, matches in candidates.items():
            if len(matches) != 1 or not re.fullmatch(
                re.escape(name)
                + r"(?: (?:exterior|interior|entrance|reception area|restaurant|lobby|facade))?(?: \d+)*",
                subject,
            ):
                continue
            row = matches[0]
            if (
                not row.get("commons_file")
                and isinstance(file.get("lat"), (int, float))
                and isinstance(file.get("lon"), (int, float))
                and distance(
                    row["latitude"], row["longitude"], file["lat"], file["lon"]
                )
                <= 0.12
            ):
                row["commons_file"] = title


def match_photos(results):
    """Batch exact title matches. Never use a city photo for a nearby venue."""
    candidates = {}
    for row in results:
        if any(
            row.get(k)
            for k in ("commons_file", "wiki_id", "image_url", "linked_entity")
        ):
            continue
        name = row.get("name", "").strip()
        if not name or "|" in name or len(name) > 100 or len(name.split()) < 2:
            continue
        candidates.setdefault(name.casefold(), []).append(row)
        if len(candidates) >= 40:
            break
    if not candidates:
        return
    data = request(
        "https://en.wikipedia.org/w/api.php",
        {
            "action": "query",
            "format": "json",
            "prop": "coordinates|pageimages|extracts",
            "pilimit": 50,
            "colimit": 50,
            "exlimit": 20,
            "exintro": 1,
            "explaintext": 1,
            "exsentences": 2,
            "piprop": "name",
            "pilicense": "free",
            "titles": "|".join(v[0]["name"].strip() for v in candidates.values()),
        },
        ttl=86400,
        timeout=5,
    )
    for page in data.get("query", {}).get("pages", {}).values():
        coords = page.get("coordinates") or []
        if not coords:
            continue
        possible = candidates.get(page["title"].casefold(), [])
        near = [
            row
            for row in possible
            if distance(
                row["latitude"], row["longitude"], coords[0]["lat"], coords[0]["lon"]
            )
            <= 0.18
        ]
        if len(near) == 1:
            near[0]["commons_file"] = page.get("pageimage")
            if page.get("extract") and not near[0].get("description"):
                near[0]["description"] = page["extract"][:700]


def linked_photos(results):
    """Use an explicitly linked Wikidata entity only when name and coordinates agree."""
    links = {}
    for row in results:
        key = row.pop("linked_entity", None)
        if (
            isinstance(key, str)
            and re.fullmatch(r"Q[1-9][0-9]{0,10}", key)
            and not row.get("image_url")
            and not str(row.get("commons_file")).startswith("File:")
        ):
            links[key] = row
    if not links:
        return
    data = request(
        "https://www.wikidata.org/w/api.php",
        {
            "action": "wbgetentities",
            "format": "json",
            "props": "labels|claims",
            "languages": "en",
            "ids": "|".join(list(links)[:40]),
        },
        86400,
    )

    def normalized(label):
        return unicodedata.normalize("NFKC", label).strip().casefold()

    def values(record, prop):
        for claim in record["claims"].get(prop, []):
            if claim.get("rank") != "deprecated":
                yield claim["mainsnak"]["datavalue"]["value"]

    for key, row in links.items():
        try:
            entry = data["entities"][key]
            if normalized(entry["labels"]["en"]["value"]) != normalized(row["name"]):
                continue
            if not any(
                distance(
                    row["latitude"],
                    row["longitude"],
                    point["latitude"],
                    point["longitude"],
                )
                <= 0.25
                for point in values(entry, "P625")
            ):
                continue
            for name in values(entry, "P18"):
                if isinstance(name, str) and re.search(
                    r"\.jpe?g$", name, re.IGNORECASE
                ):
                    row["commons_file"] = "File:" + name
                    break
        except (KeyError, TypeError, AttributeError, ValueError):
            continue


def enrich(results):
    linked_photos(results)
    # Request only explicitly linked Commons files or exact Wikipedia page IDs.
    pages = {str(r.pop("wiki_id")): r for r in results if "wiki_id" in r}
    if pages:
        data = request(
            "https://en.wikipedia.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "prop": "pageimages|extracts",
                "exintro": 1,
                "explaintext": 1,
                "exlimit": 20,
                "exsentences": 2,
                "piprop": "name",
                "pilimit": 50,
                "pilicense": "free",
                "pageids": "|".join(pages),
            },
            86400,
        )
        for key, value in data.get("query", {}).get("pages", {}).items():
            if key in pages:
                pages[key]["commons_file"] = value.get("pageimage")
                if value.get("extract"):
                    pages[key]["description"] = value["extract"][:700]
    files = {}
    for r in results:
        title = r.pop("commons_file", None)
        if (
            isinstance(title, str)
            and title
            and not title.startswith("Category:")
            and "|" not in title
            and re.search(r"\.(?:jpe?g|webp|png)$", title, re.IGNORECASE)
            and not re.search(
                r"\b(map|maps|locator|flag|logo|diagram|chart|plan|icon|route|screenshot)\b",
                title.replace("_", " "),
                re.IGNORECASE,
            )
        ):
            files["File:" + title.removeprefix("File:").replace("_", " ")] = r
    if not files:
        return
    data = request(
        "https://commons.wikimedia.org/w/api.php",
        {
            "action": "query",
            "format": "json",
            "prop": "imageinfo",
            "iiprop": "url|extmetadata",
            "iiurlwidth": 960,
            "titles": "|".join(list(files)[:32]),
        },
        86400,
    )
    for page in data.get("query", {}).get("pages", {}).values():
        item = files.get(page.get("title"))
        if item is None or not page.get("imageinfo"):
            continue
        photo = page["imageinfo"][0]
        meta = photo.get("extmetadata", {})
        credit = unescape(
            re.sub("<[^>]+>", "", meta.get("Artist", {}).get("value", ""))
        ).strip()
        license = meta.get("LicenseShortName", {}).get("value")
        image = safe(photo.get("thumburl"))
        if (
            credit
            and license
            and image
            and urlsplit(image).hostname
            in ("upload.wikimedia.org", "thumb.wikimedia.org")
        ):
            item.update(
                image_url=image,
                image_credit=credit + " / Wikimedia Commons",
                image_license=license,
                raw_metadata={
                    **item.get("raw_metadata", {}),
                    "photoSource": photo.get("descriptionurl"),
                },
            )


def destination_media(geo):
    # Use only free lead images for a matching title with coordinates close to the selected point.
    try:
        photo = geo.get("commons_file")
        if (
            not photo
            and geo.get("wikidata_id")
            and geo.get("feature_type") == "administrative"
        ):
            # Region centroids often disagree. Match the exact linked Wikidata ID.
            source = request(
                "https://en.wikivoyage.org/w/api.php",
                {
                    "action": "query",
                    "format": "json",
                    "prop": "pageprops|coordinates",
                    "titles": geo["name"],
                    "redirects": 1,
                },
                timeout=5,
            )
            for page in source.get("query", {}).get("pages", {}).values():
                props = page.get("pageprops", {})
                if props.get("wikibase_item") == geo["wikidata_id"]:
                    photo = props.get("page_image_free")
        if photo:
            item = {"commons_file": photo}
            enrich([item])
            if item.get("image_url"):
                return {
                    "image_url": item["image_url"],
                    "image_credit": item["image_credit"]
                    + " / "
                    + item["image_license"],
                    "image_source_url": item["raw_metadata"]["photoSource"],
                }
        name = geo["name"]
        titles = [name] + [
            name + ", " + v for v in [geo.get("state_region"), geo.get("country")] if v
        ]
        data = request(
            "https://en.wikipedia.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "prop": "coordinates|pageimages",
                "redirects": 1,
                "piprop": "name",
                "pilimit": 50,
                "pilicense": "free",
                "titles": "|".join(titles),
            },
            ttl=86400,
            interval=0.5,
        )
        for page in data.get("query", {}).get("pages", {}).values():
            coords = page.get("coordinates") or []
            if (
                not coords
                or not page.get("pageimage")
                or re.search(
                    r"(?i)\.svg$|^(?:flag|emblem|coat_of_arms)_", page["pageimage"]
                )
            ):
                continue
            if (
                distance(
                    geo["latitude"],
                    geo["longitude"],
                    coords[0]["lat"],
                    coords[0]["lon"],
                )
                > 15
            ):
                continue
            item = {"commons_file": page["pageimage"]}
            enrich([item])
            if item.get("image_url"):
                return {
                    "image_url": item["image_url"],
                    "image_credit": item["image_credit"]
                    + " / "
                    + item["image_license"],
                    "image_source_url": item["raw_metadata"]["photoSource"],
                }
    except (TypeError, ValueError, KeyError, AttributeError, IndexError):
        return None


def refresh_place(ref, lat, lon):
    """Use only external IDs for identification. Never copy old venue attributes."""
    if re.fullmatch(r"wikipedia:\d+", ref):
        key = ref.split(":")[1]
        result = request(
            "https://en.wikipedia.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "pageids": key,
                "prop": "coordinates|extracts|pageimages",
                "exintro": 1,
                "explaintext": 1,
                "exsentences": 2,
                "piprop": "name",
                "pilimit": 50,
                "pilicense": "free",
            },
        )
        page = result.get("query", {}).get("pages", {}).get(key, {})
        coords = next(iter(page.get("coordinates", [])), None)
        if not coords:
            return None
        item = {
            "name": page["title"],
            "latitude": coords["lat"],
            "longitude": coords["lon"],
            "category": "attraction",
            "primary_provider": "wikipedia",
            "external_id": ref,
            "source_url": "https://en.wikipedia.org/?curid=" + key,
            "description": page.get("extract", "")[:700],
            "commons_file": page.get("pageimage"),
        }
    elif re.fullmatch(r"osm:(node|way|relation)/\d+", ref):
        path = ref[4:]
        result = request(
            f"https://api.openstreetmap.org/api/0.6/{path}.json",
            {},
            interval=1.1,
            timeout=5,
        )
        row = next(iter(result.get("elements", [])), None)
        if not row:
            return None
        tags = row.get("tags") or {}
        kind = next(
            (
                tags[k]
                for k in (
                    "tourism",
                    "amenity",
                    "natural",
                    "waterway",
                    "leisure",
                    "historic",
                )
                if tags.get(k) in types
            ),
            None,
        )
        if row["type"] != "node":
            # A way has node IDs, not a centre. Require a fresh spatial match.
            hit = next(
                (
                    v
                    for v in photon(lat, lon, "", types.get(kind))
                    if v and v["external_id"] == ref
                ),
                None,
            )
            if not hit:
                return None
            lat, lon = hit["latitude"], hit["longitude"]
            for k in ("city", "country"):
                tags.setdefault(k, hit[k])
        item = osm(
            row["type"],
            row["id"],
            tags.get("name:en") or tags.get("name"),
            kind,
            row.get("lat", lat),
            row.get("lon", lon),
            tags,
        )
        if not item:
            return None
        match_photos([item])
    else:
        return None
    enrich([item])
    return item


def local_food(area):
    """Follow links in regional cuisine article prose, excluding navigation templates."""
    if not area or "|" in area:
        return []
    url = "https://en.wikipedia.org/w/api.php"
    params = {"action": "query", "format": "json", "redirects": 1}
    source = request(
        url,
        {
            **params,
            "prop": "revisions",
            "rvprop": "content",
            "rvslots": "main",
            "titles": f"Cuisine of {area}|{area} cuisine",
        },
    )
    links = []
    for page in source.get("query", {}).get("pages", {}).values():
        revision = next(iter(page.get("revisions", [])), {})
        body = revision.get("slots", {}).get("main", {}).get("*", "")
        body = re.split(
            r"==\s*(?:See also|References|External links)\s*==",
            body,
            flags=re.IGNORECASE,
        )[0]
        body = re.sub(r"<ref\b.*?</ref>|\{\{.*?\}\}", "", body, flags=re.DOTALL)
        sections = re.split(r"^==+\s*([^=\n]+?)\s*==+\s*$", body, flags=re.MULTILINE)
        ranked = [
            sections[i + 1]
            for i in range(1, len(sections) - 1, 2)
            if re.search(
                r"\b(dishes|foods?|desserts?|breads?|snacks?|breakfast|specialties|meals?)\b",
                sections[i],
                re.IGNORECASE,
            )
        ]
        for title in re.findall(r"\[\[([^#|:\]\n]+)", "\n".join([*ranked, body])):
            title = title.strip()
            if (
                title
                and title.casefold() not in {v.casefold() for v in links}
                and len(title) < 75
            ):
                links.append(title)
            if len(links) == 20:
                break
    if not links:
        return []
    info = request(
        url,
        {
            **params,
            "titles": "|".join(links[:20]),
            "prop": "extracts|pageimages",
            "exintro": 1,
            "exsentences": 2,
            "explaintext": 1,
            "exlimit": 20,
            "pilimit": 20,
            "piprop": "name",
            "pilicense": "free",
        },
    )
    dishes = []
    for page in info.get("query", {}).get("pages", {}).values():
        intro = page.get("extract", "").strip()
        if not re.search(
            r"\b(?:is|are|refers to)\b.{0,100}\b(?:dishes|dish|snacks?|pancakes?|dessert|flatbread|bread|cake|sweet|curry|pudding|stew|breakfast food|porridge|dumplings?|soup|fritters?)\b",
            intro[:180],
            re.IGNORECASE,
        ):
            continue
        if re.search(
            r"\b(?:cuisine|list of|culture|history|district|tree|plant|seed|flour|leaf)\b",
            page["title"],
            re.IGNORECASE,
        ):
            continue
        dishes.append(
            {
                "dishName": page["title"],
                "description": intro[:500],
                "dietaryNote": "Confirm ingredients and availability directly with restaurants.",
                "source": area + " cuisine · Wikipedia (CC BY-SA)",
                "suggestedSpots": [],
                "url": "https://en.wikipedia.org/?curid=" + str(page["pageid"]),
                "commons_file": page.get("pageimage"),
            }
        )
    enrich(dishes)
    return [
        {
            **d,
            "imageUrl": d.get("image_url"),
            "imageCredit": d.get("image_credit"),
            "imageLicense": d.get("image_license"),
            "photoSource": d.get("raw_metadata", {}).get("photoSource"),
        }
        for d in dishes[:12]
    ]
