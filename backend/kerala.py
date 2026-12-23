"""Source-backed Kerala collection, shared by new installs and existing databases."""

import json

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from .config import ROOT

catalogue = (
    json.loads((ROOT / "kerala.json").read_text(encoding="utf8"))
    if (ROOT / "kerala.json").exists()
    else {"destinations": [], "places": [], "photos": {}}
)
destinations = {row["name"]: row for row in catalogue["destinations"]}
venues = {row["external_id"]: row for row in catalogue["places"]}
# Wikipedia's Kerala reference point is for the map, not a statewide forecast.
region = {"name": "Kerala", "country": "India", "latitude": 10.0, "longitude": 76.3}
aliases = {
    "alleppey": "Alappuzha",
    "cochin": "Kochi",
    "trichur": "Thrissur",
    "kerala, india": "Kerala",
    "kerala": "Kerala",
}
malabar_menu = "https://www.hyatt.com/content/dam/hotel/propertysites/assets/grand/cokgh/documents/en_US/dining/malabar-cafe/GHKB-Malabar-Cafe.pdf"
rice_boat_menu = "https://assets.tajhotels.com/en-in/hotels/taj-malabar-cochin/restaurants/the-rice-boat/the-rice-boat-menu.pdf"
recipes = [
    (
        "Puttu and kadala curry",
        "Steamed rice flour and coconut served with black chickpea curry.",
        "puttu-kadala/43",
        "Malabar Cafe, Grand Hyatt Kochi Bolgatty",
        malabar_menu,
    ),
    (
        "Appam and mutton stew",
        "Lacy rice pancakes served with a coconut milk and mutton stew.",
        "appam-mutton-stew/36",
        "Malabar Cafe, Grand Hyatt Kochi Bolgatty",
        malabar_menu,
    ),
    (
        "Karimeen pollichathu",
        "Pearl spot fish cooked with spices in a banana leaf.",
        "karimeen-pollichathu/35",
        "The Rice Boat, Taj Malabar, Kochi",
        rice_boat_menu,
    ),
]
dishes = [
    {
        "dishName": name,
        "description": description,
        "dietaryNote": "Regional recipe",
        "source": "Kerala Tourism",
        "url": "https://www.keralatourism.org/kerala-food/" + path + "/",
        "suggestedSpots": [venue],
        "menuUrl": menu,
    }
    for name, description, path, venue, menu in recipes
]


def install(db):
    from .db import cities
    from .discovery import ingest

    ids = {}
    for name, row in destinations.items():
        photo = catalogue["photos"][name]
        fields = {
            "summary": row["summary"],
            "image_url": row["image_url"],
            "image_credit": photo["credit"]
            + " / Wikimedia Commons / "
            + photo["license"],
            "image_source_url": photo["photoSource"],
            "state_region": "Kerala",
            "season_tag": "Check seasonal conditions",
        }
        existing = (
            db.execute(
                select(cities).where(
                    func.lower(cities.c.name) == name.lower(),
                    func.lower(cities.c.country) == "india",
                    func.abs(cities.c.latitude - row["latitude"]) < 0.25,
                    func.abs(cities.c.longitude - row["longitude"]) < 0.25,
                )
            )
            .mappings()
            .first()
        )
        if existing:
            ids[name] = existing["id"]
            # Refresh the public destination card once. Preserve subsequent admin choices.
            if existing["image_source_url"] != photo["photoSource"]:
                db.execute(
                    cities.update()
                    .where(cities.c.id == existing["id"])
                    .values(**fields, is_featured=True)
                )
        else:
            db.execute(
                insert(cities)
                .values(
                    **{**row, **fields},
                    slug=name.lower() + "-india",
                    country="India",
                    provider_source="Wikipedia",
                    is_featured=True,
                )
                .on_conflict_do_nothing()
            )
            ids[name] = db.scalar(
                select(cities.c.id).where(cities.c.external_id == row["external_id"])
            )
            if not ids[name]:
                raise ValueError("Existing destination needs review: " + name)
    for item in venues.values():
        record = dict(item, country="India", destination_id=ids[item["city"]])
        photo = catalogue["photos"].get(item["name"])
        if photo:
            record.update(
                image_credit=photo["credit"] + " / Wikimedia Commons",
                image_license=photo["license"],
                raw_metadata={"photoSource": photo["photoSource"]},
            )
        ingest(db, record)
