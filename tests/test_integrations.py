from decimal import Decimal
from types import SimpleNamespace

import httpx
from fastapi.testclient import TestClient

from backend import ai
from backend import providers as p
from backend.main import app
from backend.trips import RequestPlan, allocate, projection


def test_money():
    for code in ("JPY", "EUR", "USD", "SGD", "INR", "GBP"):
        for total in (51, 101, 5367, 1000000):
            body = SimpleNamespace(
                currency=code,
                budget_amount=total,
                dates=[1, 2, 3],
                adults=2,
                children=1,
            )
            lines = allocate(body, [27, 32, 21, 13, 7])
            assert sum(Decimal(b.estimated_range.split()[1]) for b in lines) == total
            assert all(("." in b.estimated_range) == (code != "JPY") for b in lines)


def test_transfer_days_and_group_estimates():
    body = RequestPlan(
        originCity="Thrissur",
        destinationName="Munnar",
        additionalDestinations=["Kochi"],
        roundTrip=True,
        startDate="2028-02-26",
        endDate="2028-03-05",
        adults=2,
        children=1,
        budgetAmount=12001,
        travelType="group",
        transportPreference="bus",
        accommodationPreference="hotel",
        foodPreference="local",
        interests=[],
        rates={"fare": 400, "local": 100, "food": 500, "room": 1500},
    )
    lines = allocate(body, [22, 38, 20, 10, 10])
    assert lines[0].daily_estimates == [1500, 300, 300, 300, 300, 1500, 300, 300, 1500]
    assert lines[1].daily_estimates == [3000] * 8 + [0]
    assert sum(sum(b.daily_estimates) for b in lines) == sum(projection(body)[0])
    for b in lines:
        assert sum(Decimal(d.split()[1]) for d in b.daily) == Decimal(
            b.estimated_range.split()[1]
        )
    single = body.model_copy(
        update={"end_date": body.start_date, "additional_destinations": []}
    )
    amounts = projection(single)[0]
    assert amounts[:3] == [2700, 0, 1500]
    assert projection(single.model_copy(update={"round_trip": False}))[0][0] == 1500


def test_cache_and_cooldown(monkeypatch):
    hits = []

    def handler(request):
        hits.append(request)
        if len(hits) > 1:
            return httpx.Response(429, headers={"Retry-After": "90"})
        return httpx.Response(200, json={"valid": True})

    monkeypatch.setattr(p, "offline", False)
    monkeypatch.setattr(
        p, "client", httpx.Client(transport=httpx.MockTransport(handler))
    )
    token = p.lookups.set({})
    try:
        for _ in range(2):
            assert p.request("https://service.invalid/a", {})
        assert len(hits) == 1
    finally:
        p.lookups.reset(token)
    # The next search must not return the previous payload on failure.
    for path in ("a", "b", "c"):
        assert not p.request("https://service.invalid/" + path, {})
    assert len(hits) == 2


def test_routes(monkeypatch):
    client = TestClient(app)
    hotels = client.get("/api/places/search?q=Kyoto&category=hotel").json()["places"]
    ids = [r["id"] for r in hotels]
    assert (
        client.post("/api/routes/driving", json={"placeIds": [-1, *ids]}).status_code
        == 404
    )
    coords = [[r["longitude"], r["latitude"]] for r in hotels]
    monkeypatch.setattr(
        p,
        "request",
        lambda *args, **kw: {
            "code": "Ok",
            "routes": [
                {"distance": 1250, "duration": 122, "geometry": {"coordinates": coords}}
            ],
        },
    )
    route = client.post("/api/routes/driving", json={"placeIds": ids}).json()
    assert route["points"] == [v[::-1] for v in coords]
    assert route["distanceKm"] == 1.25 and route["minutes"] == 3


def test_model_validation(monkeypatch):
    monkeypatch.setattr(ai, "gemini", "test-only")
    monkeypatch.setattr(ai, "status_cache", (0, "unchecked"))
    for code, expected in [
        (403, "access denied"),
        (404, "model unavailable"),
        (429, "rate limited"),
        (200, "unsupported model"),
    ]:
        monkeypatch.setattr(ai, "status_cache", (0, "unchecked"))
        monkeypatch.setattr(
            ai.httpx,
            "get",
            lambda *args, status=code, **kw: httpx.Response(
                status, json={"supportedGenerationMethods": []}
            ),
        )
        assert ai.gemini_status() == expected
        assert ai.ask("test", {}) is None


def test_ingest_nearby():
    from sqlalchemy.orm import Session

    from backend.config import engine, url
    from backend.discovery import ingest

    assert url.database.startswith("voyanta_test_")
    with Session(engine) as db:
        first = p.osm(
            "node", 123456, "Temporary Fixture", "hotel", 35.01048, 135.76, {}
        )
        second = p.osm(
            "way", 123457, "Temporary Fixture", "hotel", 35.01055, 135.76, {}
        )
        for row in (first, second):
            row.update(city="Kyoto", country="Japan")
        assert ingest(db, first.copy()) == ingest(db, second) == ingest(db, first)
        db.rollback()


def test_overpass_parser(monkeypatch):
    monkeypatch.setattr(
        p,
        "request",
        lambda *a, **kw: {
            "elements": [
                {
                    "type": "way",
                    "id": 1,
                    "center": {"lat": 35, "lon": 135},
                    "tags": {"name": "Test", "amenity": "restaurant"},
                }
            ]
        },
    )
    item = next(p.overpass(35, 135, "Kyoto", "food"))
    assert item["category"] == "restaurant" and item["external_id"] == "osm:way/1"


def test_references_and_hours():
    client = TestClient(app)

    def listings(group):
        return client.get("/api/places/search?q=Kyoto&category=" + group).json()[
            "places"
        ]

    stays = listings("stays")
    assert len({venue["bookingUrl"] for venue in stays if venue["bookingUrl"]}) == 5
    for venue in stays:
        if venue["bookingUrl"]:
            assert (
                venue["bookingUrl"].startswith("https://")
                and venue["bookingUrl"] == venue["officialUrl"]
            )
    assert sum(bool(venue.get("menuItems")) for venue in listings("food")) == 2
    for venue in listings("attraction"):
        if venue.get("visitWindow"):
            guide = client.post(
                f"/api/places/{venue['id']}/best-time",
                json={"travelDate": "2035-01-01"},
            ).json()["analysis"]
            assert guide["hoursEvidence"] == venue["openingHours"]
            assert guide["weatherEvidence"] == "No forecast for this date"


def test_kerala_defaults():
    from backend.config import ROOT
    from backend.kerala import destinations, venues

    client = TestClient(app)
    cities = client.get("/api/destinations").json()["destinations"]
    assert [d["name"] for d in cities[:9]] == list(destinations)
    for d in cities[:9]:
        assert d["summary"] and d["stateRegion"] == "Kerala" and d["imageCredit"]
        assert (
            (ROOT / "public" / d["imageUrl"].lstrip("/"))
            .read_bytes()
            .startswith(bytes([255, 216]))
        )
    for cat in (
        "hotel",
        "resort",
        "homestay",
        "food",
        "restaurant",
        "attraction",
        "experience",
        "experiences",
    ):
        result = client.get("/api/places/search", params={"category": cat}).json()
        assert result["weatherLocation"] == "Munnar" and result["places"]
        assert all(p["externalId"] in venues for p in result["places"])
    assert (
        client.get("/api/places/search?q=Paris").json()["center"]["country"] == "France"
    )
    assert (
        client.get("/api/places/search?q=Kyoto").json()["center"]["country"] == "Japan"
    )
