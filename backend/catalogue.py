"""Hand-checked Kyoto references. Match source ID, category and position before enriching."""

from sqlalchemy import select

from .kerala import venues

# Source identifier, display name, category, latitude, longitude, operator URL, facts.
records = [
    (
        "ja:566259",
        "Hotel Okura Kyoto",
        "hotel",
        35.01147222,
        135.76944444,
        "https://okura.com/japan/kyoto/hotel-okura-kyoto/",
        {
            "imageUrl": "/travel/okura-kyoto.jpg",
            "imageCredit": "\u6c5f\u6238\u6751\u306e\u3068\u304f\u305e\u3046 / Wikimedia Commons",
            "imageLicense": "CC BY-SA 4.0",
            "photoSource": "https://commons.wikimedia.org/wiki/File:Kyoto_Hotel_Okura-2.jpg",
        },
    ),
    (
        "ja:1154927",
        "The Westin Miyako Kyoto",
        "hotel",
        35.00888889,
        135.78777778,
        "https://www.marriott.com/en-us/hotels/ukywi-the-westin-miyako-kyoto/overview/",
        {},
    ),
    (
        "wikipedia:246341",
        "Kinkaku-ji",
        "attraction",
        35.0395,
        135.7285,
        "https://www.shokoku-ji.jp/en/kinkakuji/access/",
        {
            "openingHours": "09:00 to 17:00 daily. Special exhibitions may change hours.",
            "entryFee": "Published admission JPY 500 general / JPY 300 primary and middle school. Check special exhibitions.",
            "visitWindow": "09:00 to 10:00",
        },
    ),
    (
        "wikipedia:631068",
        "Kiyomizu-dera",
        "attraction",
        34.995,
        135.785,
        "https://www.kiyomizudera.or.jp/en/faq/",
        {
            "openingHours": "Opens at 06:00. Closing varies by season and event.",
            "visitWindow": "06:30 to 07:30",
        },
    ),
    (
        "osm:node/9168997527",
        "ROKU KYOTO, LXR Hotels & Resorts",
        "resort",
        35.0477278,
        135.7346119,
        "https://www.hilton.com/en/hotels/itmolol-roku-kyoto/",
        {},
    ),
    (
        "osm:node/12875007901",
        "Kyoto Uraraka Guest House",
        "homestay",
        35.017996,
        135.7475651,
        "https://kyoto-uraraka.jp/en/",
        {"stayType": "Guest house"},
    ),
    (
        "osm:node/4259599859",
        "Piece Hostel Sanjo",
        "homestay",
        35.0080462,
        135.7652048,
        "https://piecehotel.com/hotels/piecehostelsanjo",
        {"stayType": "Hostel"},
    ),
    (
        "osm:node/12148026701",
        "Zirael Vegan Restaurant",
        "restaurant",
        35.005078,
        135.777991,
        "https://ziraelinc.wixsite.com/zirael-restaurant/menu?menu=menu",
        {"cuisine": "Vegan", "menuItems": ["Kyoto local vegetable plate"]},
    ),
    (
        "osm:node/4550856991",
        "Organic Cafe Choice",
        "restaurant",
        35.009379,
        135.7738037,
        "https://hs-choice.com/drink",
        {
            "cuisine": "Vegan cafe",
            "menuItems": ["Soy latte", "Organic black tea", "Espresso"],
        },
    ),
    (
        "osm:way/269438455",
        "Funatsuru Kyoto Kamogawa Resort",
        "restaurant",
        34.9992428,
        135.7686843,
        "https://www.funatsuru.com/en/",
        {"cuisine": "Kyoto French"},
    ),
    (
        "ja:1229813",
        "Inoda Coffee Main Shop",
        "cafe",
        35.00819444,
        135.76305556,
        "https://www.inoda-coffee.co.jp/english/shop/",
        {
            "address": "140 Doyu-cho, Nakagyo-ku, Kyoto",
            "openingHours": "07:00 to 18:00 daily",
            "imageUrl": "/travel/inoda-kyoto.jpg",
            "imageCredit": "mariemon / Wikimedia Commons",
            "imageLicense": "CC BY 3.0",
            "photoSource": "https://commons.wikimedia.org/wiki/File:Inoda6770.JPG",
        },
    ),
    (
        "ja:3238420",
        "Hyotei",
        "restaurant",
        35.01136111,
        135.7865,
        "https://hyotei.co.jp/",
        {
            "openingHours": "Main restaurant 12:00 to 15:00 and 17:00 to 21:30. Closed Wednesdays and selected dates. Confirm last orders."
        },
    ),
]
index = {r[0]: r for r in records}
for ref, venue in venues.items():
    if venue.get("website"):
        index[ref] = (
            ref,
            venue["name"],
            venue["category"],
            venue["latitude"],
            venue["longitude"],
            venue["website"],
            {"stayType": "Homestay"} if venue["category"] == "homestay" else {},
        )
# These legacy results identify bike rentals or an unclassified building.
excluded = (
    "osm:way/31714946",
    "osm:way/798910882",
    "osm:way/895458017",
    "osm:way/891690271",
    "osm:node/11514514472",
    "wikipedia:300627",
    "wikipedia:179902",
    "wikipedia:28027440",
    "osm:way/134098564",
    "osm:way/647185522",
    "osm:node/7077112779",
    "osm:node/11830489872",
    "osm:node/11830489927",
    "osm:way/542246372",
)


def enrich(item):
    item["bookingUrl"] = None
    record = index.get(item.get("externalId"))
    if not record or not item.get("isVerified"):
        return
    ref, name, category, lat, lon, link, facts = record
    source = "openstreetmap" if ref.startswith("osm:") else "wikipedia"
    if (
        item.get("primaryProvider") != source
        or item.get("category") != category
        or abs(item["latitude"] - lat) > 0.0005
        or abs(item["longitude"] - lon) > 0.0005
    ):
        return
    item.update(facts)
    item.update(website=link, officialUrl=link)
    if category in ("hotel", "resort", "homestay"):
        item["bookingUrl"] = link
    if ref == "osm:node/12875007901":
        item["name"] = name


def install(db):
    from .db import cities
    from .discovery import ingest

    kyoto = db.scalar(select(cities.c.id).where(cities.c.slug == "kyoto-japan"))
    if not kyoto:
        raise RuntimeError("Seed Kyoto before importing venue references")
    for ref, name, category, lat, lon, link, facts in records[4:]:
        osm = ref.startswith("osm:")
        source = (
            "https://www.openstreetmap.org/" + ref[4:]
            if osm
            else "https://ja.wikipedia.org/?curid=" + ref[3:]
        )
        ingest(
            db,
            {
                "name": name,
                "category": category,
                "latitude": lat,
                "longitude": lon,
                "external_id": ref,
                "primary_provider": "openstreetmap" if osm else "wikipedia",
                "source_url": source,
                "city": "Kyoto",
                "country": "Japan",
                "destination_id": kyoto,
                "website": link,
            },
        )


if __name__ == "__main__":
    from sqlalchemy.orm import Session

    from .config import engine

    with Session(engine) as db, db.begin():
        install(db)
