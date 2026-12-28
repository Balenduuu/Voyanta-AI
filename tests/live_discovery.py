"""Opt-in network check. Run python -m tests.live_discovery with PostgreSQL running locally."""

import json
import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine, text

from backend.config import url


def run():
    from fastapi.testclient import TestClient

    from backend.db import engine
    from backend.main import app

    assert engine.url.database.startswith("voyanta_test_")
    with engine.connect() as conn:
        for table in ("places", "destinations"):
            assert conn.scalar(text("select count(*) from " + table)) == 0
    if "--regions" in sys.argv:
        from collections import Counter
        from time import monotonic

        with TestClient(app) as client:
            for query in sys.argv[sys.argv.index("--regions") + 1 :]:
                start = monotonic()
                response = client.get(
                    "/api/places/search", params={"q": query, "limit": 60}
                )
                response.raise_for_status()
                data = response.json()
                center = data.get("center") or {}
                rows = data["places"]
                print(
                    query,
                    center.get("level"),
                    round(monotonic() - start, 1),
                    [c["name"] for c in center.get("cities", [])],
                    Counter(r["category"] for r in rows),
                    [(r["name"], r["city"]) for r in rows[:6]],
                    "photos",
                    sum(bool(r.get("imageUrl")) for r in rows),
                    flush=True,
                )
                assert all(r["discoverySource"] == "provider" for r in rows)
        return
    if "--landmarks" in sys.argv:
        with TestClient(app) as client:
            for query in sys.argv[sys.argv.index("--landmarks") + 1 :]:
                response = client.get(
                    "/api/places/search", params={"q": query, "limit": 60}
                )
                response.raise_for_status()
                data = response.json()
                sights = [
                    row
                    for row in data["places"]
                    if row["category"] in ("attraction", "viewpoint")
                ]
                assert all(
                    row["discoverySource"] == "provider"
                    and row["sourceUrl"]
                    and row["description"]
                    for row in sights
                )
                assert len({row["externalId"] for row in sights}) == len(sights)
                print(
                    query,
                    (data.get("center") or {}).get("city"),
                    len(sights),
                    "photos",
                    sum(bool(row["imageUrl"]) for row in sights[:6]),
                    [(row["name"], row["distanceKm"]) for row in sights[:8]],
                    flush=True,
                )
        return
    if "--nearby" in sys.argv:
        from collections import Counter

        with TestClient(app) as client:
            for lat, lon in [(9.965, 76.242), (48.858, 2.294)]:
                response = client.get(
                    "/api/places/search", params={"lat": lat, "lon": lon, "limit": 60}
                )
                response.raise_for_status()
                results = response.json()["places"]
                assert results and all(
                    r["discoverySource"] == "provider" for r in results
                )
                assert len({r["externalId"] for r in results}) == len(results)
                photos = [r for r in results if r.get("imageUrl")]
                assert len({r["imageUrl"] for r in photos}) == len(photos)
                print(
                    lat,
                    lon,
                    Counter(r["category"] for r in results),
                    "Photos",
                    Counter(r["category"] for r in photos),
                    response.headers.get("x-discovery-sources"),
                    flush=True,
                )
        return
    out = []
    failed = []

    def fetch(path, key="", payload=None):
        response = (
            c.post("/api/" + path, json=payload) if payload else c.get("/api/" + path)
        )
        data = response.json()
        items = data.get(key, []) if key else [data.get("place", data)]
        trace = response.headers.get("x-discovery-sources", "")
        entry = {
            "path": path,
            "received": datetime.now(UTC).isoformat(timespec="seconds"),
            "sources": trace,
            "status": response.status_code,
            "center": data.get("center"),
            "count": len(items),
            "records": [
                {
                    k: v[k]
                    for k in (
                        "name",
                        "title",
                        "provider",
                        "category",
                        "stayType",
                        "address",
                        "photoSource",
                        "imageCredit",
                        "imageLicense",
                        "dishName",
                        "latitude",
                        "longitude",
                        "distanceKm",
                        "primaryProvider",
                        "externalId",
                        "source",
                        "providerSource",
                        "sourceUrl",
                        "imageUrl",
                        "retrievedAt",
                        "url",
                    )
                    if v.get(k) is not None
                }
                for v in items
            ],
            "message": data.get("message") or data.get("error"),
        }
        if "itinerary" in data:
            entry["plan"] = data["itinerary"]["summary"][:25]
        if "provider" in data:
            entry["assistant"] = data["provider"]
            entry["groundedPlacesCount"] = data.get("groundedPlacesCount")
        out.append(entry)
        Path("live-discovery-report.json").write_text(
            json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(
            path,
            response.status_code,
            len(items),
            entry.get("assistant", ""),
            entry.get("plan", ""),
            (items or [{}])[0].get("name", ""),
            flush=True,
        )
        if not response.is_success or not items or not trace:
            failed.append(path)
        return data

    with TestClient(app) as c:
        q = "Snehatheeram Beach"
        if "--hotels" in sys.argv:
            path = Path("live-discovery-report.json")
            if path.exists():
                out.extend(json.loads(path.read_text(encoding="utf-8")))
            hotels = fetch("places/search?q=" + q + "&category=hotel", "places")
            assert not failed and all(
                v["name"].casefold() != "canteen" and v["distanceKm"] <= 12
                for v in hotels["places"]
            )
            return
        if "--food" in sys.argv:
            path = Path("live-discovery-report.json")
            if path.exists():
                out.extend(json.loads(path.read_text(encoding="utf-8")))
            food = fetch("food/guide?destination=" + q, "dishes")
            assert not failed and all(
                "tree" not in v["dishName"].lower() for v in food.get("dishes", [])
            )
            return
        a = fetch("places/search?q=" + q, "places")
        hits = a["places"]
        assert (
            hits
            and hits[0]["name"] in (q, "Snehatheram Beach")
            and hits[0]["distanceKm"] == 0
        )
        assert all(
            p["distanceKm"] <= 12 and p["discoverySource"] == "provider" for p in hits
        )
        fetch("places/" + str(hits[0]["id"]))
        fetch(
            "places/"
            + str(next(v["id"] for v in hits if v["category"] == "restaurant"))
        )
        fetch("routes/driving", payload={"placeIds": [v["id"] for v in hits[:2]]})
        fetch("weather?lat=10.433&lon=76.0767")
        fetch("destinations?q=" + q, "destinations")
        fetch("locations/suggest?q=Snehatheeram Beech", "suggestions")
        fetch("places/search?q=Snehatheeram Beech", "places")
        for kind in [
            "hotel",
            "resort",
            "homestay",
            "restaurant",
            "cafe",
            "experiences",
            "beach",
            "temple",
        ]:
            data = fetch("places/search?q=" + q + "&category=" + kind, "places")
            assert all(p["distanceKm"] <= 12 for p in data["places"])
        fetch("places/search?q=Thalikulam", "places")
        fetch("places/search?q=Athirappilly Falls", "places")
        fetch("places/search?q=hotels in Kyoto", "places")
        fetch("places/search?q=cafes in Paris", "places")
        food = fetch("food/guide?destination=" + q, "dishes")
        assert all("tree" not in v["dishName"].lower() for v in food.get("dishes", []))
        fetch("destinations", "destinations")
        fetch("featured", "places")
        fetch(
            "chat", "sources", {"message": "Which hotels are near Snehatheeram Beach?"}
        )
        fetch(
            "trips/generate",
            "groundedPlaces",
            {
                "originCity": "Thrissur",
                "destinationName": q,
                "adults": 1,
                "children": 0,
                "budgetAmount": 5000,
                "currency": "INR",
                "travelType": "solo",
                "transportPreference": "bus",
                "accommodationPreference": "hotel",
                "foodPreference": "local",
                "interests": ["Famous tourist attractions"],
                "startDate": "2027-03-04",
                "endDate": "2027-03-05",
            },
        )
    print("Empty or unavailable:", failed)
    assert not failed


if __name__ == "__main__":
    if "--isolated" in sys.argv:
        run()
    else:
        assert url.host in ("localhost", "127.0.0.1")
        name = "voyanta_test_" + uuid.uuid4().hex
        env = dict(
            os.environ,
            SQL_DB_NAME=name,
            APP_ENV="test",
            OFFLINE="false",
            GOOGLE_BILLING_APPROVED="false",
            GEMINI_SEARCH_GROUNDING="false",
        )
        with create_engine(url, isolation_level="AUTOCOMMIT").connect() as control:
            control.exec_driver_sql("CREATE DATABASE " + name)
            try:
                subprocess.run(
                    [sys.executable, "-m", "alembic", "upgrade", "head"],
                    env=env,
                    check=True,
                )
                if "--browser" in sys.argv:
                    import time

                    import httpx

                    env.update(
                        APP_URL="http://localhost:31989",
                        RUN_ID=uuid.uuid4().hex,
                        GEMINI_API_KEY="",
                    )
                    server = subprocess.Popen(
                        [
                            sys.executable,
                            "-m",
                            "uvicorn",
                            "tests.site:app",
                            "--port",
                            "31989",
                            "--log-level",
                            "warning",
                        ],
                        env=env,
                    )
                    try:
                        for _ in range(90):
                            try:
                                assert (
                                    httpx.get("http://127.0.0.1:31989/run-id").json()
                                    == env["RUN_ID"]
                                )
                                break
                            except httpx.HTTPError:
                                time.sleep(0.25)
                        else:
                            raise RuntimeError("Temporary test site did not start.")
                        subprocess.run(
                            ["node", "tests/live_browser.mjs"], env=env, check=True
                        )
                    finally:
                        server.terminate()
                        server.wait(15)
                else:
                    subprocess.run(
                        [
                            sys.executable,
                            "-m",
                            "tests.live_discovery",
                            "--isolated",
                            *sys.argv[1:],
                        ],
                        env=env,
                        check=True,
                    )
            finally:
                control.exec_driver_sql("DROP DATABASE " + name + " WITH (FORCE)")
