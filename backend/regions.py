"""Travel hubs from live administrative boundaries and regional travel guides."""

import re
from collections import OrderedDict, defaultdict
from threading import Lock
from time import monotonic
from urllib.parse import quote

from . import landmarks
from . import providers as p

AREAS = {"country", "state", "district"}


def level(geo):
    kind = geo.get("admin_kind") or geo.get("feature_type")
    if kind in ("country", "nation"):
        return "country"
    if kind in ("state", "province", "region", "territory", "autonomous_region"):
        return "state"
    if kind in ("district", "state_district", "county", "department", "prefecture"):
        return "district"
    if kind in ("village", "hamlet", "isolated_dwelling"):
        return "village"
    if kind in p.types:
        return "attraction"
    return "city"


def contains(geo, lat, lon):
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return False
    try:
        south, north, west, east = map(float, geo["bounds"])
        return south <= lat <= north and (
            west <= lon <= east if west <= east else lon >= west or lon <= east
        )
    except (KeyError, TypeError, ValueError):
        return True


def guide(geo):
    names = [geo["name"]]
    if level(geo) == "district" and "district" not in names[0].lower():
        names.insert(0, names[0] + " District")
    for title in names:
        data = p.request(
            "https://en.wikivoyage.org/w/api.php",
            {
                "action": "query",
                "format": "json",
                "titles": title,
                "redirects": 1,
                "prop": "revisions|pageprops",
                "rvprop": "content",
                "rvslots": "main",
            },
            timeout=3,
        )
        pages = data.get("query", {}).get("pages", {})
        for page in pages.values():
            qid = page.get("pageprops", {}).get("wikibase_item")
            if geo.get("wikidata_id") and qid and geo["wikidata_id"] != qid:
                continue
            revisions = page.get("revisions") or []
            if not revisions:
                continue
            source = "https://en.wikivoyage.org/wiki/" + quote(
                page["title"].replace(" ", "_")
            )
            body = revisions[0]["slots"]["main"]["*"]
            cities = []
            for template in re.findall(
                r"\{\{marker\s*\|(.*?)\}\}", body, re.DOTALL | re.IGNORECASE
            ):
                fields = {
                    k.lower(): v.strip()
                    for k, v in re.findall(
                        r"(?:^|\|)\s*(\w+)\s*=\s*(.*?)(?=\|\s*\w+\s*=|$)",
                        template,
                        re.DOTALL,
                    )
                }
                if fields.get("type") not in ("city", "town", "village"):
                    continue
                name = re.sub(
                    r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]", r"\1", fields.get("name", "")
                ).strip("' ")
                try:
                    lat, lon = float(fields["lat"]), float(fields["long"])
                except (ValueError, KeyError):
                    continue
                if (
                    not name
                    or re.search(r"[{}|<>\[\]]", name)
                    or not contains(geo, lat, lon)
                ):
                    continue
                cities.append(
                    {"name": name, "latitude": lat, "longitude": lon, "source": source}
                )
            if cities:
                return cities
    return []


def osm_cities(geo):
    ref = re.fullmatch(r"nominatim:relation/(\d+)", geo["external_id"])
    if not ref:
        return []
    kind = "city|town" if level(geo) != "country" else "city"
    query = f'[out:json][timeout:5];rel({ref[1]});map_to_area->.a;node(area.a)["place"~"^({kind})$"]["name"];out 100;'
    data = p.request(
        p.getenv("OVERPASS_URL") or "https://overpass-api.de/api/interpreter",
        {"data": query},
        timeout=4,
        interval=1.1,
    )
    rows = []
    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        name = tags.get("name:en") or tags.get("name")
        if not name or not contains(geo, el["lat"], el["lon"]):
            continue
        rows.append(
            {
                "name": name,
                "latitude": el["lat"],
                "longitude": el["lon"],
                "source": "https://www.openstreetmap.org/node/" + str(el["id"]),
                "size": int(re.sub(r"\D", "", tags.get("population", ""))[:12] or 0),
            }
        )
    return sorted(rows, key=lambda r: -r.pop("size"))


def wiki_cities(geo):
    name = geo["name"]
    if level(geo) == "district" and "district" not in name.lower():
        name += " district"
    data = p.request(
        "https://en.wikipedia.org/w/api.php",
        {
            "action": "query",
            "format": "json",
            "generator": "search",
            "gsrsearch": f'incategory:"Cities and towns in {name}" OR incategory:"Cities in {name}"',
            "gsrsort": "incoming_links_desc",
            "gsrlimit": 40,
            "prop": "coordinates|description",
            "colimit": 50,
        },
        timeout=3,
    )
    rows = []
    for page in sorted(
        data.get("query", {}).get("pages", {}).values(),
        key=lambda a: a.get("index", 100),
    ):
        point = next(iter(page.get("coordinates") or []), None)
        if not point or not contains(geo, point["lat"], point["lon"]):
            continue
        if not re.search(
            r"\b(city|town|capital|municipality)\b",
            page.get("description", ""),
            re.IGNORECASE,
        ):
            continue
        rows.append(
            {
                "name": page["title"].split(",")[0],
                "latitude": point["lat"],
                "longitude": point["lon"],
                "source": "https://en.wikipedia.org/?curid=" + str(page["pageid"]),
            }
        )
    return rows


def photon_cities(geo):
    """Sample named settlements, checking their parent address and the administrative extent."""
    points = [(geo["latitude"], geo["longitude"])]
    if geo.get("bounds"):
        south, north, west, east = map(float, geo["bounds"])
        if north - south > 2 or east - west > 2:
            points.extend(
                (south + (north - south) * y, west + (east - west) * x)
                for y, x in ((0.7, 0.3), (0.3, 0.7), (0.3, 0.3), (0.7, 0.7))
            )
    grouped = []
    for lat, lon in points:
        tags = ["place:city"]
        if len(points) == 1:
            tags.append("place:town")
        data = p.request(
            "https://photon.komoot.io/reverse",
            {
                "lat": lat,
                "lon": lon,
                "radius": 100,
                "osm_tag": tags,
                "lang": "en",
                "limit": 50,
            },
            timeout=2.5,
        )
        batch = []
        for f in data.get("features", []):
            props = f["properties"]
            x, y = f["geometry"]["coordinates"]
            kind = {"N": "node", "W": "way", "R": "relation"}.get(props.get("osm_type"))
            if (
                not kind
                or not props.get("osm_id")
                or not props.get("name")
                or not contains(geo, y, x)
            ):
                continue
            if geo.get("country") and props.get("country") != geo["country"]:
                continue
            if level(geo) == "state" and landmarks.identity(
                props.get("state") or ""
            ) != landmarks.identity(geo["name"]):
                continue
            if (
                level(geo) == "district"
                and not geo.get("bounds")
                and geo["name"] not in (props.get("district"), props.get("county"))
            ):
                continue
            batch.append(
                {
                    "name": props["name"],
                    "latitude": y,
                    "longitude": x,
                    "source": f"https://www.openstreetmap.org/{kind}/{props['osm_id']}",
                    "town": props.get("osm_value") != "city",
                }
            )
        grouped.append(sorted(batch, key=lambda a: a["town"]))
    return [group[i] for i in range(12) for group in grouped if i < len(group)]


_areas = OrderedDict()
_area_lock = Lock()


def hubs(geo):
    key = geo["external_id"]
    with _area_lock:
        cached = _areas.get(key)
        if cached and cached[0] > monotonic():
            return cached[1]
    rows = discover_hubs(geo)
    if rows:
        with _area_lock:
            _areas[key] = (monotonic() + 300, rows)
            if len(_areas) > 128:
                _areas.popitem(last=False)
    return rows


def discover_hubs(geo):
    (rows,) = p.batches([(guide, (geo,))], 5)
    if len(rows) < 3:
        for extra in p.batches(
            [(osm_cities, (geo,)), (wiki_cities, (geo,)), (photon_cities, (geo,))], 6.5
        ):
            rows.extend(extra)
    unique = {}
    for row in rows:
        key = landmarks.identity(row["name"])
        if key and key != landmarks.identity(geo["name"]):
            unique.setdefault(key, row)
    return list(unique.values())[:12]


def regional_wiki(geo, cities, category):
    rows = []
    for city in cities[:5]:
        if p.remaining(12) < 0.5:
            break
        lat, lon = city["latitude"], city["longitude"]
        batch = list(p.wikipedia(lat, lon, city["name"], category, 10, True))
        for row in batch:
            if contains(geo, row["latitude"], row["longitude"]):
                row["city"] = city["name"]
                rows.append(row)
    return rows


def regional_osm(geo, cities, category):
    rows = []
    if category == "all":
        targets = [
            "sights",
            "sights",
            "hotel",
            "restaurant",
            "cafe",
            "experience",
            "sights",
        ]
    else:
        targets = [category] * 5
    for i, target in enumerate(targets):
        if p.remaining(12) < 0.5:
            break
        city = cities[
            (i if target == "sights" or category != "all" else i - 2) % len(cities)
        ]
        lat, lon = city["latitude"], city["longitude"]
        batch = []
        for row in p.photon(lat, lon, city["name"], target, 8):
            if not row or not contains(geo, row["latitude"], row["longitude"]):
                continue
            if p.distance(lat, lon, row["latitude"], row["longitude"]) > 10:
                continue
            if (
                row.get("country")
                and geo.get("country")
                and row["country"].casefold() != geo["country"].casefold()
            ):
                continue
            if (
                level(geo) == "state"
                and row.get("raw_metadata", {}).get("region")
                and landmarks.identity(row["raw_metadata"]["region"])
                != landmarks.identity(geo["name"])
            ):
                continue
            row["city"] = row.get("city") or city["name"]
            batch.append(row)
        rows.extend(sorted(batch, key=lambda r: -landmarks.score(r, 0))[:15])
    return rows


def limited(fn, *args):
    with p.budget(8.5):
        return fn(*args)


def collect(geo, cities, category):
    if not cities:
        return []
    jobs = [(regional_osm, (geo, cities, category))]
    if category in ("all", "experiences", "attraction", "viewpoint", *p.TOPIC_TYPES):
        jobs.append((regional_wiki, (geo, cities, category)))
    rows = [
        r
        for group in p.batches([(limited, (fn, *args)) for fn, args in jobs], 10)
        for r in group
    ]
    rows.sort(key=lambda r: -landmarks.score(r, 0))
    try:
        p.venue_details(p.balanced_candidates(rows))
        p.enrich(rows)
    except (TypeError, ValueError, KeyError, IndexError, AttributeError):
        p.unavailable("regional media", [])
    return rows


def spread(rows):
    # Keep the strongest result per city in each category before a second round.
    counts = defaultdict(int)

    def position(row):
        group = (
            "sight"
            if row["category"] in ("attraction", "viewpoint")
            else row["category"]
        )
        key = (group, landmarks.identity(row.get("city") or ""))
        counts[key] += 1
        return counts[key]

    return sorted(rows, key=position)
