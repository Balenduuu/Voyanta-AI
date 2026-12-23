"""Trip arithmetic and day structure in backend.verify's isolated PostgreSQL database."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from backend.config import url
from backend.main import app

assert url.database.startswith("voyanta_test_")
client = TestClient(app, client=("qa-trips", 50000))


@pytest.mark.parametrize(
    "origin,dest,count,cap,currency,loop,expected",
    [
        ("Manali", "Kasol", 4, 15000, "INR", True, [1600, 4500, 2000, 800, 890]),
        ("Thrissur", "Munnar", 3, 8000, "INR", False, [950, 3000, 1500, 600, 605]),
        ("Osaka", "Kyoto", 3, 60000, "JPY", True, [13900, 20000, 10500, 5400, 4980]),
    ],
)
def test_itinerary(origin, dest, count, cap, currency, loop, expected, monkeypatch):
    if origin == "Osaka":
        from backend import trips
        from backend.locations import resolve

        # The disposable deployment has no geocoder. Use a public city centre.
        monkeypatch.setattr(
            trips,
            "locate",
            lambda db, q: (
                {"name": "Osaka", "latitude": 34.6937, "longitude": 135.5023}
                if q == "Osaka"
                else resolve(db, q)
            ),
        )

    start = date(2027, 3, 4)
    payload = {
        "originCity": origin,
        "destinationName": dest,
        "startDate": str(start),
        "endDate": str(start + timedelta(days=count - 1)),
        "adults": 1,
        "children": 0,
        "budgetAmount": cap,
        "currency": currency,
        "travelType": "solo",
        "transportPreference": "public_transit",
        "accommodationPreference": "hotel",
        "foodPreference": "local",
        "interests": ["Nature", "Culture"],
        "roundTrip": loop,
    }
    data = client.post("/api/trips/generate", json=payload).json()
    itinerary = data["itinerary"]
    lines = itinerary["budgetBreakdown"]
    assert [line["projectedCost"] for line in lines] == expected
    assert sum(expected) == itinerary["projectedTotal"] <= cap
    assert sum(Decimal(line["estimatedRange"].split()[1]) for line in lines) == cap
    for line in lines:
        assert sum(line["dailyEstimates"]) == line["projectedCost"]
        assert sum(Decimal(s.split()[1]) for s in line["daily"]) == Decimal(
            line["estimatedRange"].split()[1]
        )
        assert all(
            s.startswith(currency + " ") and (currency != "JPY" or "." not in s)
            for s in line["daily"]
        )
    days = itinerary["days"]
    assert [d["date"] for d in days] == [
        str(start + timedelta(days=i)) for i in range(count)
    ]
    assert sum(len(d["transfers"]) for d in days) == 1 + int(loop)
    assert days[0]["activities"][0]["timeSlot"] == "afternoon"
    if loop:
        assert (
            origin in days[-1]["transfers"][-1]
            and days[-1]["activities"][-1]["timeSlot"] == "afternoon"
        )
    hotels = []
    ids = {p["id"] for p in data["groundedPlaces"]}
    for day in days:
        stops = day["activities"]
        assert any(s["category"] in ("restaurant", "cafe", "food") for s in stops)
        assert all(s["placeId"] in ids or s["category"] == "flexible" for s in stops)
        hotels.extend(s["placeId"] for s in stops if s["timeSlot"] == "stay")
    assert len(hotels) == count - 1 and len(set(hotels)) == 1 and hotels[0]
    assert lines[1]["dailyEstimates"][-1] == 0


def test_meal_windows_and_flight_days():
    from backend.trips import meal_open

    hours = {"openingHours": "07:00 to 18:00 daily"}
    assert not meal_open(hours, "evening", date(2027, 3, 4))
    assert meal_open(hours, "afternoon", date(2027, 3, 4))
    payload = {
        "originCity": "Paris",
        "destinationName": "Kyoto",
        "startDate": "2027-03-04",
        "endDate": "2027-03-06",
        "adults": 1,
        "children": 0,
        "budgetAmount": 160000,
        "currency": "JPY",
        "travelType": "solo",
        "transportPreference": "flight",
        "accommodationPreference": "hotel",
        "foodPreference": "local",
        "interests": [],
        "roundTrip": True,
    }
    plan = client.post("/api/trips/generate", json=payload).json()["itinerary"]
    assert plan["projectedTotal"] == 131780
    for day in (plan["days"][0], plan["days"][-1]):
        assert "airport" in day["activities"][0]["title"]
        assert "No direct flight is implied" in day["transfers"][0]


@pytest.mark.parametrize(
    "exclude,total",
    [
        (["food"], 5005),
        (["accommodation"], 3355),
        (["transport"], 5610),
        (["food", "accommodation", "transport"], 660),
        (["food", "accommodation"], 1705),
        (["transport", "food"], 3960),
        (["transport", "accommodation"], 2310),
    ],
)
def test_self_arranged(exclude, total, monkeypatch):
    from backend import trips

    payload = {
        "originCity": "Thrissur",
        "destinationName": "Munnar",
        "startDate": "2027-03-04",
        "endDate": "2027-03-06",
        "adults": 1,
        "children": 0,
        "budgetAmount": 500,
        "currency": "INR",
        "travelType": "solo",
        "transportPreference": "bus",
        "accommodationPreference": "hotel",
        "foodPreference": "local",
        "interests": ["Famous tourist attractions", "Nature"],
        "rates": {},
    }
    blocked = set()
    for key in exclude:
        payload[key + "Preference"] = "none"
        for rate in {
            "transport": ["fare", "local"],
            "food": ["food"],
            "accommodation": ["room"],
        }[key]:
            payload["rates"][rate] = 900000
        blocked.update(
            {"transport": [], "food": trips.MEALS, "accommodation": trips.LODGING}[key]
        )
    client = TestClient(app, client=("qa-exclusions", 50000))
    calls = []

    def invalid(task, context, schema, **kwargs):
        calls.append(context)
        return {"days": "invalid response"}

    monkeypatch.setattr(trips, "ask", invalid)
    response = client.post("/api/trips/generate", json=payload)
    assert response.status_code == 200, response.text
    data = response.json()
    assert calls and all(p["category"] not in blocked for p in calls[0]["places"])
    assert all(p["category"] not in blocked for p in data["groundedPlaces"])
    ids = data["destinations"][0]["attractionIds"]
    assert ids and any(
        p["id"] in ids and p["isVerified"] and p["name"] == "Eravikulam National Park"
        for p in data["groundedPlaces"]
    )
    plan = data["itinerary"]
    assert plan["summary"].startswith("Local planning template")
    assert plan["projectedTotal"] == total
    assert "shortfall" in plan["budgetWarning"]
    assert len(plan["budgetBreakdown"]) == 5 - len(exclude)
    assert sum(sum(line["dailyEstimates"]) for line in plan["budgetBreakdown"]) == total
    assert all(
        not line["daily"] and not line["estimatedRange"] and line["percent"] == 0
        for line in plan["budgetBreakdown"]
    )
    for day in plan["days"]:
        assert all(a["category"] not in blocked for a in day["activities"])
        if "transport" in exclude:
            assert not day["transfers"]
        if "accommodation" in exclude:
            assert all(a["timeSlot"] != "stay" for a in day["activities"])
    assert trips.price_label({"entryFee": 0}) == "Free entry"
    assert trips.price_label({}) == "Price unavailable"


def test_structured_opt_out_and_save(monkeypatch):
    import secrets

    from backend import trips

    c = TestClient(app, client=("qa-optout-save", 50000))
    c.headers.update({"X-Requested-With": "VOYANTA-SPA"})
    assert (
        c.post(
            "/api/auth/register",
            json={
                "displayName": "Planner QA",
                "email": "optout-test@example.org",
                "password": secrets.token_hex(20),
            },
        ).status_code
        == 201
    )
    body = {
        "originCity": "Thrissur",
        "destinationName": "Munnar",
        "startDate": "2027-03-04",
        "endDate": "2027-03-06",
        "adults": 1,
        "children": 0,
        "budgetAmount": 8000,
        "currency": "INR",
        "travelType": "solo",
        "transportPreference": "none",
        "accommodationPreference": "none",
        "foodPreference": "none",
        "interests": [],
        "rates": {"food": 50, "local": 100, "room": 3000, "activities": 0},
    }

    def structured(task, context, schema, **kwargs):
        assert "rates" not in context["request"]
        assert schema["type"] == "object"
        return {
            "summary": "Discarded dining recommendation",
            "practicalTips": ["Discarded tip"],
            "alternatives": ["Discarded alternative"],
            "budgetPercentages": [0] * 5,
            "days": [
                {
                    "theme": "Discarded theme",
                    "stops": [
                        {
                            "placeId": pid,
                            "durationMinutes": 45,
                            "notes": "Discarded hotel",
                        }
                        for pid in d["placeIds"][:3]
                    ],
                }
                for d in context["schedule"]
            ],
        }

    monkeypatch.setattr(trips, "ask", structured)
    data = c.post("/api/trips/generate", json=body).json()
    plan = data["itinerary"]
    assert plan["summary"].startswith("Gemini")
    assert "Discarded" not in str(plan)
    assert plan["projectedTotal"] == 0
    assert plan["days"][0]["activities"][0]["durationMinutes"] == 45
    assert c.post("/api/trips", json={**body, "itinerary": plan}).status_code == 201
    saved = c.get("/api/trips").json()["trips"][0]
    assert saved["rates"] == {"activities": 0}
    assert saved["budgetBreakdown"] == plan["budgetBreakdown"]
    plan["days"][0]["transfers"] = ["Excluded transfer"]
    assert c.post("/api/trips", json={**body, "itinerary": plan}).status_code == 400
    plan["days"][0]["transfers"] = []
    plan["budgetBreakdown"][0]["projectedCost"] = 1
    assert c.post("/api/trips", json={**body, "itinerary": plan}).status_code == 400
    assert len(c.get("/api/trips").json()["trips"]) == 1
