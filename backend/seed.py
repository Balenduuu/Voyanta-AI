"""Install the original attributed starter collection on new databases."""

import json

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from . import kerala
from .catalogue import install
from .config import ROOT, engine
from .db import cities
from .discovery import ingest


def seed():
    countries = {
        "Kyoto": "Japan",
        "Paris": "France",
        "Bali": "Indonesia",
        "Porto": "Portugal",
        "Jaipur": "India",
        "Zurich": "Switzerland",
        "Mount Fuji": "Japan",
    }
    descriptions = [
        "Temple walks and historic streets",
        "Art, architecture and riverside walks",
        "Lakeside temples and nature",
        "Local food and riverside architecture",
        "Palaces, architecture and crafts",
        "Lake views and old town walks",
        "Mountain scenery and nature",
    ]
    data = json.loads((ROOT / "catalog.json").read_text(encoding="utf8"))
    extra = json.loads((ROOT / "extra.json").read_text(encoding="utf8"))
    with Session(engine) as db, db.begin():
        for d in data[:6] + extra[2:]:
            name = d["name"]
            if name not in countries:
                continue
            country = countries[name]
            img = "Japan" if name == "Mount Fuji" else name
            db.execute(
                insert(cities)
                .values(
                    name=name,
                    country=country,
                    slug=(name + "-" + country).lower().replace(" ", "-"),
                    external_id=d["externalId"],
                    provider_source="Wikipedia",
                    latitude=d["latitude"],
                    longitude=d["longitude"],
                    image_url="/travel/" + img + ".jpg",
                    image_credit="Unsplash",
                    image_source_url="/help",
                    summary=descriptions[list(countries).index(name)],
                    is_featured=True,
                    season_tag="Check seasonal conditions",
                )
                .on_conflict_do_nothing()
            )
        kyoto = db.scalar(select(cities.c.id).where(cities.c.slug == "kyoto-japan"))
        for d in data[6:] + extra[:2]:
            website = d.get("website")
            ingest(
                db,
                {
                    "name": d["name"],
                    "primary_provider": "wikipedia",
                    "external_id": d["externalId"],
                    "latitude": d["latitude"],
                    "longitude": d["longitude"],
                    "destination_id": kyoto,
                    "city": "Kyoto",
                    "country": "Japan",
                    "category": "hotel" if website else "attraction",
                    "website": website,
                    "booking_url": website,
                    "image_url": "/travel/" + d["name"] + ".jpg"
                    if d.get("credit")
                    else None,
                    "image_credit": d["credit"] + " / Wikimedia Commons"
                    if d.get("credit")
                    else None,
                    "image_license": d.get("license"),
                    "source_url": d["sourceUrl"],
                    "raw_metadata": {"photoSource": d.get("photoSource")},
                },
            )

        install(db)
        kerala.install(db)
        from . import himachal

        himachal.install(db)


if __name__ == "__main__":
    seed()
