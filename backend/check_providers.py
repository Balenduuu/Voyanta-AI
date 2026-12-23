"""Opt-in online checks with public coordinates and no user profile."""

from collections import Counter

import httpx
from fastapi.testclient import TestClient

from . import providers as p
from .ai import gemini_status, model
from .main import app


def main():
    p.client.event_hooks["response"].append(
        lambda r: print(r.request.url.host, r.status_code)
    )
    state = gemini_status()
    print("Gemini", model, state)
    if state == "supported":
        with TestClient(app) as c:
            answer = c.post(
                "/api/chat",
                json={
                    "message": "Suggest one museum or attraction in Munnar from the supplied places."
                },
            )
            print("Chat generation", answer.status_code, answer.json().get("provider"))
            plan = c.post(
                "/api/trips/generate",
                json={
                    "originCity": "Thrissur",
                    "destinationName": "Munnar",
                    "adults": 1,
                    "children": 0,
                    "budgetAmount": 10000,
                    "currency": "INR",
                    "travelType": "cultural",
                    "transportPreference": "public_transit",
                    "accommodationPreference": "hotel",
                    "foodPreference": "local",
                    "interests": ["Architecture"],
                    "startDate": "2027-03-04",
                    "endDate": "2027-03-04",
                },
            )
            print(
                "Plan generation",
                plan.status_code,
                plan.json()
                .get("itinerary", {})
                .get("summary", "")
                .startswith("Gemini"),
            )
            print("Model status after generation", gemini_status())
    print("Nominatim", bool(p.geocode("Munnar")))
    print("Open-Meteo days", len((p.forecast(10.0892, 77.0597) or {}).get("daily", [])))
    route = p.driving([(10.5256369, 76.214509), (10.0869959, 77.0600915)])
    print("OSRM km", route and route["distanceKm"])
    photos = [{"commons_file": "Munnar Overview.jpg"}]
    p.enrich(photos)
    print("Commons metadata", bool(photos[0].get("image_license")))
    if photos[0].get("image_url"):
        try:
            r = p.client.get(photos[0]["image_url"], timeout=15)
        except httpx.HTTPError:
            r = httpx.Response(503)
        print(
            "Commons image",
            r.is_success and r.headers.get("content-type", "").startswith("image/"),
        )
    for fn, category in [
        (p.overpass, "all"),
        (p.photon, "hotel"),
        (p.photon, "food"),
        (p.photon, "attraction"),
        (p.wikipedia, "all"),
    ]:
        items = [
            i
            for i in fn(10.0892, 77.0597, "Munnar", category)
            if i and p.distance(10.0892, 77.0597, i["latitude"], i["longitude"]) < 22
        ]
        print(
            fn.__name__,
            category,
            Counter(i["category"] for i in items) if items else "No usable records",
        )


if __name__ == "__main__":
    main()
