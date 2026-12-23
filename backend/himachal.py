"""OpenStreetMap contributors via Photon. References are locations, not availability."""

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert


def install(db):
    from .db import cities
    from .discovery import ingest

    for name, ref, lat, lon in [
        ("Manali", 245773022, 32.2454608, 77.1872926),
        ("Kasol", 756382658, 32.0104317, 77.3166036),
    ]:
        external_id = f"nominatim:node/{ref}"
        db.execute(
            insert(cities)
            .values(
                name=name,
                slug=name.lower() + "-himachal-pradesh",
                country="India",
                state_region="Himachal Pradesh",
                latitude=lat,
                longitude=lon,
                external_id=external_id,
                provider_source="OpenStreetMap",
                is_featured=False,
                summary=f"{name}, Himachal Pradesh, India",
            )
            .on_conflict_do_nothing()
        )
    kasol = db.scalar(
        select(cities.c.id).where(cities.c.external_id == "nominatim:node/756382658")
    )
    if not kasol:
        raise ValueError("Review existing Kasol destination before importing.")
    for name, category, ref, lat, lon in [
        ("Nature Park", "attraction", "way/1268606537", 32.0110179, 77.3149362),
        ("Kasol Hot Springs", "attraction", "node/773552991", 32.0126515, 77.3162594),
        (
            "Gurudwara Sahib Manikaran",
            "attraction",
            "node/11235363604",
            32.0269237,
            77.3449068,
        ),
        (
            "River view restaurant",
            "restaurant",
            "node/4421612494",
            32.0111382,
            77.3120009,
        ),
        ("Cafe Jungle Vibes", "cafe", "node/11809524340", 32.0111775, 77.2978891),
        ("cafe 420 kasol", "cafe", "node/9773355029", 32.0098549, 77.3109584),
        ("Hotel Kasol Inn", "hotel", "node/11813748255", 32.0100521, 77.3147008),
        ("Hotel Sandhya, Kasol", "hotel", "node/8583888831", 32.0115931, 77.3191074),
    ]:
        ingest(
            db,
            {
                "name": name,
                "category": category,
                "latitude": lat,
                "longitude": lon,
                "city": "Manikaran" if "Manikaran" in name else "Kasol",
                "country": "India",
                "destination_id": kasol,
                "external_id": "osm:" + ref,
                "primary_provider": "openstreetmap",
                "source_url": "https://www.openstreetmap.org/" + ref,
            },
        )
