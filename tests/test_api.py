import hashlib
import os
import re
import secrets

from fastapi.testclient import TestClient
from sqlalchemy import text

from backend import auth, mailer
from backend.config import engine, url
from backend.main import app
from backend.seed import seed

assert re.fullmatch(r"voyanta_test_[0-9a-f]{32}", url.database)


def test_platform(monkeypatch):
    seed()
    c = TestClient(app)
    c.headers.update({"X-Requested-With": "VOYANTA-SPA"})
    visited = set()

    def call(method, path, body=None, expected=200):
        response = c.request(method, "/api/" + path, json=body)
        assert response.status_code == expected, (method, path, response.text[:300])
        visited.add(
            (
                method,
                response.extensions.get("route")
                or re.sub(r"/[0-9]+(?=/|$)", "/{id}", "/api/" + path.split("?")[0]),
            )
        )
        return response.json()

    def get(path, status=200):
        return call("GET", path, None, status)

    def post(path, body=None, status=200):
        return call("POST", path, body, status)

    def sql(query, **params):
        with engine.begin() as db:
            return db.execute(text(query), params).scalar()

    assert c.get("/docs").is_success and c.get("/redoc").is_success
    spec = c.get("/openapi.json").json()["paths"]
    assert (
        "access-control-allow-origin"
        in c.options(
            "/api/health",
            headers={
                "Origin": "http://localhost:31987",
                "Access-Control-Request-Method": "GET",
            },
        ).headers
    )
    assert (
        c.post(
            "/api/auth/logout", headers={"Origin": "https://example.org"}
        ).status_code
        == 403
    )
    get("health")
    assert (
        get("locations/suggest?q=Pathanamtita")["suggestions"][0]["name"]
        == "Pathanamthitta"
    )
    get("trips", 401)
    get("admin/users", 401)
    post("auth/firebase-sync", {}, 401)
    email = "tester@example.org"
    password = os.environ.get("ADMIN_TEST_PASSWORD") or secrets.token_hex(18)
    credentials = {"email": email, "password": password}
    user = dict(**credentials, displayName="Sky Traveler")
    post("auth/register", dict(user, email="bad"), 400)
    post("auth/register", dict(user, roleName="admin"), 400)
    post("auth/register", dict(user, roleId=3), 400)
    sent = []
    monkeypatch.setenv("SMTP_URL", "smtps://mail.example.org")
    monkeypatch.setenv("MAIL_FROM", "travel@example.org")
    monkeypatch.setattr(
        auth, "send_code", lambda address, purpose, code: sent.append(code)
    )
    post("auth/register", dict(user, code="123456"), 400)
    first = post("auth/register", user, 201)["user"]
    assert not sent and sql("select count(*) from email_codes") == 0
    assert first["roleName"] == "user" and "passwordHash" not in first
    post("auth/register", user, 409)
    session = c.cookies.get("voyanta_session")
    assert session.count(".") == 2
    get("admin/users", 403)
    assert get("auth/me")["user"]["email"] == email
    post("auth/logout")
    assert not c.get(
        "/api/auth/me", headers={"Authorization": "Bearer " + session}
    ).json()["user"]
    post("auth/login", dict(credentials, password="wrong"), 401)
    post("auth/admin-login", dict(credentials, password="wrong"), 401)
    post("auth/admin-login", credentials, 403)
    assert not c.cookies.get("voyanta_session")
    get("admin/overview", 401)
    salt = secrets.token_hex(16)
    legacy = (
        salt
        + ":"
        + hashlib.scrypt(
            password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64
        ).hex()
    )
    sql("update users set password_hash=:legacy returning id", legacy=legacy)
    post("auth/login", credentials)
    assert sql("select password_hash from users").startswith("$argon2id$")
    changed = call(
        "PUT",
        "profile",
        {"bio": "Traveler", "homeCity": "Paris", "preferences": first["preferences"]},
    )["user"]
    assert changed["homeCity"] == "Paris"
    post(
        "profile/password", {"currentPassword": password, "newPassword": password + "1"}
    )
    sent.clear()
    post("auth/forgot", {"email": email})
    post("auth/reset", {"email": email, "code": sent[0], "password": password})
    post("auth/reset", {"email": email, "code": sent[0], "password": password}, 400)
    get("saved", 401)
    post("auth/login", credentials)
    city = get("destinations")["destinations"][0]
    assert first["preferences"]["currency"] == "INR"
    assert city["name"] == "Munnar"
    regional = get("featured")["places"]
    assert len(regional) >= 30 and all(p["country"] == "India" for p in regional)
    assert get("places/search")["center"]["city"] == "Kerala"
    assert get("food/guide")["dishes"][0]["source"] == "Kerala Tourism"
    dishes = get("food/guide?destination=Munnar")["dishes"]
    assert len(dishes) == 3 and all(
        d["suggestedSpots"] and d["menuUrl"].startswith("https://") for d in dishes
    )

    def category_rows(key):
        return get("places/search?q=Kerala&category=" + key)["places"]

    for key in ("hotel", "homestay", "resort", "restaurant"):
        assert {p["category"] for p in category_rows(key)} == {key}
    covered = set()
    for key in ("sightseeing", "nature", "adventure", "cultural", "activities"):
        ids = {p["id"] for p in category_rows(key)}
        assert ids and not ids.intersection(covered)
        covered.update(ids)
    assert covered == {p["id"] for p in category_rows("experiences")}
    get("weather?lat=35&lon=135", 502)
    get("places/google-photo?name=places/abc/photos/xyz", 404)
    get("places/search?lat=100&lon=0", 400)
    hotels = get("places/search?q=Kyoto&category=hotel")["places"]
    assert len(hotels) == 2 and all(p["bookingUrl"] == p["website"] for p in hotels)
    post("routes/driving", {"placeIds": [p["id"] for p in hotels]}, 503)
    key = str(hotels[0]["id"])
    assert get("places/" + key)["sources"]
    post("places/" + key + "/best-time", {"travelDate": "2027-03-21"})
    review = {
        "title": "Review for automated test",
        "comment": "Temporary database only",
        "rating": 4,
    }
    rid = post("places/" + key + "/reviews", review, 201)["review"]["id"]
    assert get("food/guide?destination=Kyoto")["dishes"]
    post("recent/" + key)
    assert get("recent")["places"][0]["name"] == hotels[0]["name"]
    bookmark = {
        "itemType": "destination",
        "destinationId": city["id"],
        "title": city["name"],
    }
    item = post("saved", bookmark, 201)["item"]
    assert post("saved", bookmark)["alreadySaved"]
    call("DELETE", "saved/" + str(item["id"]))
    plan = {
        "originCity": "Paris",
        "destinationName": "Kyoto",
        "startDate": "2027-03-21",
        "endDate": "2027-03-23",
        "adults": 2,
        "children": 0,
        "budgetAmount": 2300,
        "currency": "USD",
        "travelType": "cultural",
        "transportPreference": "train",
        "accommodationPreference": "hotel",
        "foodPreference": "local",
        "interests": ["nature"],
    }
    post("trips/generate", dict(plan, endDate="2026-01-01"), 400)
    from decimal import Decimal

    loop = dict(
        plan,
        originCity="Manali",
        destinationName="Kasol",
        endDate="2027-03-24",
        roundTrip=True,
        adults=1,
        travelType="solo",
        currency="INR",
        budgetAmount=15000,
    )
    itinerary = post("trips/generate", loop)["itinerary"]
    assert (
        len(itinerary["days"]) == 4
        and "Kasol to Manali" in itinerary["days"][-1]["transfers"][0]
    )
    assert (
        sum(
            Decimal(d.split()[1])
            for item in itinerary["budgetBreakdown"]
            for d in item["daily"]
        )
        == 15000
    )
    assert itinerary["budgetBreakdown"][1]["daily"][-1] == "INR 0.00"
    post("trips/generate", dict(loop, additionalDestinations=["Kasol"]), 400)
    multi = dict(
        plan,
        originCity="Thrissur",
        destinationName="Munnar",
        additionalDestinations=["Kochi"],
        roundTrip=True,
        saveToAccount=True,
        travelType="group",
    )
    saved = post("trips/generate", multi)["savedTripId"]
    record = get("trips")["trips"][0]
    assert record["additionalDestinations"] == ["Kochi"] and record["roundTrip"]
    assert "Kochi to Thrissur" in record["days"][-1]["transfers"][-1]
    call("DELETE", "trips/" + str(saved))
    import json
    from datetime import date, timedelta

    start = date(2028, 1, 1)
    long = dict(
        loop,
        startDate=str(start),
        endDate=str(start + timedelta(days=364)),
        rates={"food": 450},
    )
    invalid = post(
        "trips/generate", dict(long, endDate=str(start + timedelta(days=365))), 400
    )
    assert "365" in invalid["error"] and "body" not in invalid["error"]
    r = c.post(
        "/api/trips/generate", json=long, headers={"Accept": "application/x-ndjson"}
    )
    assert r.status_code == 200
    events = [json.loads(line) for line in r.iter_lines()]
    assert [e["completed"] for e in events[:-1]] == [0, *range(7, 365, 7), 365]
    full = events[-1]["itinerary"]
    assert [day["date"] for day in full["days"]] == [
        str(start + timedelta(days=i)) for i in range(365)
    ]
    assert full["days"][59]["date"] == "2028-02-29"
    assert all(not d["weatherNote"] for d in full["days"])
    assert sum(len(d["transfers"]) for d in full["days"]) == 2
    assert "Return" in full["days"][-1]["transfers"][0]
    assert (
        sum(a["timeSlot"] == "stay" for day in full["days"] for a in day["activities"])
        == 364
    )
    assert (
        full["projectedTotal"] > 15000
        and full["budgetWarning"]
        and full["alternatives"]
    )
    assert (
        sum(Decimal(x.split()[1]) for b in full["budgetBreakdown"] for x in b["daily"])
        == 15000
    )
    assert full["budgetBreakdown"][2]["projectedCost"] == 450 * 365
    # Exercise the large save endpoint even when sparse itineraries use fewer stops.
    for day in full["days"]:
        day["activities"][0]["notes"] += " Long itinerary payload test." * 18
    assert len(json.dumps(full, separators=(",", ":"))) > 524288
    original = full["days"][10]["date"]
    full["days"][10]["date"] = full["days"][9]["date"]
    post("trips", dict(long, itinerary=full), 400)
    full["days"][10]["date"] = original
    long_id = post("trips", dict(long, itinerary=full), 201)["tripId"]
    loaded = get("trips")["trips"][0]
    assert loaded["rates"] == long["rates"]
    assert loaded["budgetBreakdown"] == full["budgetBreakdown"]
    assert (
        sum(sum(line["dailyEstimates"]) for line in full["budgetBreakdown"])
        == full["projectedTotal"]
    )
    assert len(loaded["days"]) == 365 and loaded["days"][-1]["dayNumber"] == 365
    assert all(len(d["activities"]) >= 2 for d in loaded["days"])
    call("DELETE", "trips/" + str(long_id))
    from backend import trips as planner

    batches = []

    def suggestion(task, ctx, schema, *, timeout):
        dates = [d["date"] for d in ctx["schedule"]]
        batches.append(dates)
        if len(batches) == 2:
            dates[1] = dates[0]  # Invalid model dates must trigger a local batch only.
        return {
            "summary": "Test suggestions",
            "days": [
                {
                    "travelDate": str(day),
                    "theme": "Test batch",
                    "stops": [
                        {"placeId": pid, "durationMinutes": 45, "notes": "Visit"}
                        for pid in ctx["schedule"][i]["placeIds"][:3]
                    ],
                }
                for i, day in enumerate(dates)
            ],
            "practicalTips": [],
            "alternatives": [],
            "budgetPercentages": [20, 35, 20, 15, 10],
        }

    with monkeypatch.context() as patch:
        patch.setattr(planner, "ask", suggestion)
        now = date.today()
        patch.setattr(
            planner,
            "forecast",
            lambda *coords: {
                "daily": [
                    {
                        "date": str(now),
                        "condition": "Clear",
                        "tempMinC": 12,
                        "tempMaxC": 22,
                    }
                ]
            },
        )
        mid = dict(loop, startDate=str(now), endDate=str(now + timedelta(days=14)))
        medium = post("trips/generate", mid)["itinerary"]
        assert [len(b) for b in batches] == [7, 7, 1]
        assert "8 of 15" in medium["summary"]
        assert [d["date"] for d in medium["days"]] == [
            str(now + timedelta(days=i)) for i in range(15)
        ]
        assert sum(bool(d["weatherNote"]) for d in medium["days"]) == 1
        assert all(
            d["activities"][-1]["timeSlot"] == "stay" for d in medium["days"][:-1]
        )
        assert sum(len(d["transfers"]) for d in medium["days"]) == 2
    result = post("trips/generate", plan)["itinerary"]
    assert len(result["days"]) == 3 and len(result["budgetBreakdown"]) == 5
    post("trips", dict(plan, budgetAmount=999, itinerary=result), 400)
    trip = post("trips", dict(plan, itinerary=result), 201)["tripId"]
    assert len(get("trips")["trips"][0]["days"]) == 3
    call("PATCH", "trips/" + str(trip), {"title": "Spring holiday"})
    sid = post("chat", {"message": "Travel to Kyoto"})["sessionId"]
    post("chat", {"message": "Where to stay?", "sessionId": sid})
    assert len(get("chat/sessions")["sessions"][0]["messages"]) == 4
    nid = get("notifications")["notifications"][0]["id"]
    call("PATCH", f"notifications/{nid}/read")
    post("notifications/read-all")
    post("auth/logout")
    other = {
        "email": "other@example.org",
        "password": password,
        "displayName": "Second user",
    }
    second = post("auth/register", other, 201)["user"]
    call("DELETE", "trips/" + str(trip), None, 404)
    post("chat", {"message": "Private", "sessionId": sid}, 404)
    post("auth/logout")
    sql(
        "update users set role_name='admin',role_id=(select id from roles where name='admin') where id=:id returning id",
        id=first["id"],
    )
    post("auth/login", credentials)
    assert get("admin/overview")["stats"]["users"] == 2
    get("admin/users")
    get("admin/reports")
    call("PATCH", "admin/users/" + str(second["id"]), {"roleName": "curator"})
    call("PATCH", "admin/users/" + str(first["id"]), {"isActive": False}, 400)
    get("admin/places")
    call("PATCH", "admin/destinations/" + str(city["id"]), {"isTrending": True})
    draft = {
        "name": "Test fixture",
        "city": "Kyoto",
        "country": "Japan",
        "category": "attraction",
        "latitude": city["latitude"],
        "longitude": city["longitude"],
        "sourceUrl": "https://example.org/",
    }
    pid = post("admin/places", draft, 201)["place"]["id"]
    call("DELETE", "admin/places/" + str(pid))
    pid = post("admin/places", draft, 201)["place"]["id"]
    call("PATCH", "admin/places/" + str(pid), {"isVerified": True})
    post("saved", {"itemType": "attraction", "placeId": pid, "title": "Fixture"}, 201)
    post("admin/duplicates/merge", {"keepId": int(key), "mergeId": pid})
    assert get("saved")["items"][0]["placeId"] == int(key)
    post("admin/manage", {"area": "Reviews", "id": rid})
    post(
        "admin/manage",
        {"area": "Send", "id": first["id"], "message": "Test notification"},
    )
    role = sql("select id from roles where name='curator'")
    post("admin/manage", {"area": "Permissions", "id": role})
    call("DELETE", "trips/" + str(trip))
    post("auth/logout")
    post("auth/login", {"email": other["email"], "password": password})
    post("places/" + key + "/reviews", review, 403)
    get("admin/overview", 403)
    post("auth/logout")
    import getpass
    import sys

    import pytest

    from manage import create_admin

    with monkeypatch.context() as patch:
        patch.setattr(
            sys, "stdin", type("Terminal", (), {"isatty": lambda self: True})()
        )
        patch.setattr("builtins.input", lambda prompt: other["email"].upper())
        with pytest.raises(SystemExit, match="already registered"):
            create_admin()
        assert (
            sql("select role_name from users where id=:id", id=second["id"])
            == "curator"
        )
        admin_email = "console@example.org"
        patch.setattr("builtins.input", lambda prompt: admin_email)
        initial = secrets.token_hex(22)
        answers = iter([password, password + "x", initial, initial])
        patch.setattr(getpass, "getpass", lambda prompt, **kwargs: next(answers))
        with pytest.raises(SystemExit, match="did not match"):
            create_admin()
        create_admin()
    assert sql(
        "select password_hash from users where email=:email", email=admin_email
    ).startswith("$argon2id$")
    before = {"email": admin_email, "password": initial}
    assert post("auth/admin-login", before)["user"]["canAdmin"]
    count = len(sent)
    post("auth/forgot", {"email": admin_email})
    assert len(sent) == count + 1
    post(
        "profile/password",
        {"currentPassword": initial, "newPassword": "too-short"},
        400,
    )
    with monkeypatch.context() as patch:
        patch.setattr(
            sys, "stdin", type("Terminal", (), {"isatty": lambda self: True})()
        )
        patch.setattr("builtins.input", lambda prompt: other["email"])
        with pytest.raises(SystemExit, match="No active administrator"):
            create_admin(reset=True)
        patch.setattr("builtins.input", lambda prompt: admin_email.upper())
        patch.setattr(getpass, "getpass", lambda prompt, **kwargs: password)
        create_admin(reset=True)
    get("admin/overview", 401)
    post("auth/admin-login", before, 401)
    admin_credentials = {"email": admin_email, "password": password}
    assert post("auth/admin-login", admin_credentials)["user"]["roleName"] == "admin"
    assert get("auth/me")["user"]["canAdmin"]
    for path in ("admin/users", "admin/overview", "admin/reports", "auth/me"):
        result = str(get(path))
        assert not any(
            key in result
            for key in (
                "$argon2",
                "passwordHash",
                "resetDigest",
                "password_hash",
                password,
                initial,
            )
        )
    get("admin/overview")
    post("auth/logout")
    expected = {(m.upper(), path) for path, ops in spec.items() for m in ops}
    assert not expected - visited, expected - visited


def test_provider_paths(monkeypatch):
    import json

    import httpx

    from backend import ai, discovery, providers
    from backend.config import ROOT

    client = TestClient(app, client=("provider-tests", 50000))
    monkeypatch.setattr(ai, "gemini", "test-only")
    monkeypatch.setattr(ai, "status_cache", (0, "unchecked"))
    monkeypatch.setattr(
        ai.httpx,
        "get",
        lambda url, **kwargs: httpx.Response(
            200,
            json={
                "name": "models/" + ai.model,
                "supportedGenerationMethods": ["generateContent"],
            },
        ),
    )
    payload = {}

    def stub(url, **kwargs):
        assert kwargs["headers"]["x-goog-api-key"] == "test-only"
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
            },
        )

    monkeypatch.setattr(ai.httpx, "post", stub)
    payload["travelRelated"] = True
    payload["reply"] = "Test response"
    payload["placeIds"] = []
    assert (
        client.post("/api/chat", json={"message": "Kyoto"}).json()["reply"]
        == "Test response"
    )
    payload["placeIds"] = [-42]
    assert (
        client.post("/api/chat", json={"message": "Kyoto"}).json()["provider"]
        == "Local guide"
    )
    payload.clear()
    payload["dishes"] = [
        {
            "dishName": "Cuisine",
            "description": "Test",
            "dietaryNote": "Check",
            "suggestedSpots": ["unverified"],
        }
    ]
    assert (
        client.get("/api/food/guide?destination=Kyoto").json()["dishes"][0][
            "suggestedSpots"
        ]
        == []
    )
    sights = client.get("/api/places/search?q=Kyoto&category=attraction").json()[
        "places"
    ]
    payload.clear()
    payload.update(
        summary="Test plan",
        practicalTips=[],
        alternatives=[],
        budgetPercentages=[20, 30, 20, 20, 10],
        days=[
            {
                "theme": "Sightseeing",
                "stops": [
                    {"placeId": p["id"], "durationMinutes": 60, "notes": "Test"}
                    for p in sights[:3]
                ],
            }
        ],
    )
    body = {
        "originCity": "Paris",
        "destinationName": "Kyoto",
        "startDate": "2027-03-23",
        "endDate": "2027-03-23",
        "adults": 1,
        "children": 0,
        "budgetAmount": 800,
        "currency": "USD",
        "travelType": "cultural",
        "transportPreference": "train",
        "accommodationPreference": "hotel",
        "foodPreference": "local",
        "interests": [],
    }
    assert (
        client.post("/api/trips/generate", json=body)
        .json()["itinerary"]["summary"]
        .startswith("Gemini")
    )
    hotel = client.get("/api/places/search?q=Kyoto&category=hotel").json()["places"][0]
    original = payload["days"][0]["stops"][2]["placeId"]
    payload["days"][0]["stops"][2]["placeId"] = hotel["id"]
    payload["days"] *= 2
    response = client.post(
        "/api/trips/generate", json={**body, "endDate": "2027-03-24"}
    ).json()["itinerary"]
    assert response["summary"].startswith("Gemini")
    activities = response["days"][0]["activities"]
    assert sum(a["placeId"] == hotel["id"] for a in activities) == 1
    assert activities[-1]["placeId"] == hotel["id"]
    payload["days"].pop()
    payload["days"][0]["stops"][2]["placeId"] = original
    payload["days"][0]["stops"][0]["placeId"] = -1
    assert (
        client.post("/api/trips/generate", json=body)
        .json()["itinerary"]["summary"]
        .startswith("Local")
    )
    monkeypatch.setattr(discovery, "google", "test-only")
    image = (ROOT / "public/travel/The Westin Miyako Kyoto.jpg").read_bytes()
    monkeypatch.setattr(
        providers.client,
        "get",
        lambda *args, **kwargs: httpx.Response(
            200, content=image, headers={"content-type": "image/jpeg"}
        ),
    )
    assert (
        client.get("/api/places/google-photo?name=places/abc/photos/xyz").content
        == image
    )


def test_firebase_signature(monkeypatch):
    import time
    from types import SimpleNamespace

    import jwt
    from cryptography.hazmat.primitives.asymmetric import rsa

    project = "local-test"
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setenv("VITE_FIREBASE_PROJECT_ID", project)
    monkeypatch.setattr(
        auth.firebase_keys,
        "get_signing_key_from_jwt",
        lambda token: SimpleNamespace(key=private.public_key()),
    )
    now = int(time.time())
    claims = {
        "sub": "test-subject",
        "iat": now,
        "exp": now + 300,
        "email": "firebase@example.org",
        "email_verified": True,
        "firebase": {"sign_in_provider": "google.com"},
        "aud": project,
        "iss": "https://securetoken.google.com/" + project,
    }
    client = TestClient(app)

    def sync():
        token = jwt.encode(claims, private, algorithm="RS256")
        return client.post(
            "/api/auth/firebase-sync", headers={"Authorization": "Bearer " + token}
        )

    assert sync().json()["user"]["roleName"] == "user"
    claims["email_verified"] = False
    assert sync().status_code == 401


def test_codes(monkeypatch):
    from datetime import timedelta

    from sqlalchemy import func, update
    from sqlalchemy.orm import Session

    sent = []
    monkeypatch.setattr(
        auth, "send_code", lambda address, purpose, code: sent.append(code)
    )
    email = "recovery@example.org"
    codes = auth.T["email_codes"]
    with Session(engine) as db:
        auth.issue_code(db, email, "reset", 1)
        assert not auth.consume(db, email, "register", sent[-1])
        wrong = str((int(sent[-1]) + 1) % 1000000).zfill(6)
        for _ in range(5):
            assert not auth.consume(db, email, "reset", wrong, 1)
        assert not auth.consume(db, email, "reset", sent[-1], 1)
        db.execute(
            update(codes)
            .where(codes.c.email == email)
            .values(sent_at=func.now() - timedelta(seconds=65))
        )
        auth.issue_code(db, email, "reset", 1)
        assert len(sent) == 2
        db.execute(
            update(codes)
            .where(codes.c.email == email)
            .values(sent_at=func.now() - timedelta(minutes=11))
        )
        assert not auth.consume(db, email, "reset", sent[-1], 1)
        db.rollback()


def test_browser_registration(monkeypatch):
    if not os.environ.get("BROWSER_TEST_PASSWORD"):
        return
    sent = []
    monkeypatch.setattr(
        auth, "send_code", lambda address, purpose, code: sent.append(code)
    )
    user = {
        "email": "browser@example.org",
        "password": os.environ["BROWSER_TEST_PASSWORD"],
        "displayName": "Sky Traveler",
    }
    client = TestClient(app, client=("browser-fixture", 50000))
    assert client.post("/api/auth/register", json=user).status_code == 201
    assert not sent


def test_smtp_delivery(monkeypatch):
    from unittest.mock import MagicMock

    monkeypatch.setenv("MAIL_FROM", "voyanta@example.org")
    for scheme, transport in [("smtp", "SMTP"), ("smtps", "SMTP_SSL")]:
        server = MagicMock()
        monkeypatch.setattr(mailer.smtplib, transport, server)
        monkeypatch.setenv("SMTP_URL", f"{scheme}://user:secret%21@mail.example.org")
        code = str(secrets.randbelow(1000000)).zfill(6)
        connection = server.return_value
        connection.send_message.return_value = {}
        auth.send_code("recipient@example.org", "reset", code)
        assert connection.starttls.called == (scheme == "smtp")
        connection.login.assert_called_once_with("user", "secret!")
        message = connection.send_message.call_args.args[0]
        assert message["To"] == "recipient@example.org"
        assert code in message.get_content()
        assert message["Date"] and message["Message-ID"]


def test_gmail_transport_and_safe_failures(monkeypatch, caplog):
    from unittest.mock import MagicMock

    import pytest
    from fastapi import HTTPException

    monkeypatch.setenv(
        "SMTP_URL",
        "smtps://sender%40example.org:abcd%20efgh%20ijkl%20mnop@smtp.gmail.com:465",
    )
    monkeypatch.setenv("MAIL_FROM", "sender@example.org")
    server = MagicMock()
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", server)
    client = server.return_value
    client.send_message.return_value = {}
    client.quit.side_effect = TimeoutError()
    code = str(secrets.randbelow(1000000)).zfill(6)
    auth.send_code("recipient@example.org", "reset", code)
    client.login.assert_called_once_with("sender@example.org", "abcdefghijklmnop")
    client.close.assert_called_once()
    client.login.side_effect = mailer.smtplib.SMTPAuthenticationError(
        535, b"confidential server reply"
    )
    with pytest.raises(HTTPException) as err:
        auth.send_code("recipient@example.org", "reset", code)
    assert err.value.status_code == 503
    assert "authentication" in caplog.text and "535" in caplog.text
    assert not any(
        v in caplog.text
        for v in ("@example.org", "abcdefghijklmnop", "confidential", code)
    )
    assert client.send_message.call_count == 1


def test_gmail_port_fallback_only_before_submission(monkeypatch):
    from unittest.mock import MagicMock

    import pytest
    from fastapi import HTTPException

    monkeypatch.setenv("SMTP_URL", "smtps://user:secret@smtp.gmail.com:465")
    monkeypatch.setenv("MAIL_FROM", "sender@example.org")
    implicit = MagicMock(side_effect=ConnectionRefusedError())
    explicit = MagicMock()
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", implicit)
    monkeypatch.setattr(mailer.smtplib, "SMTP", explicit)
    with mailer.mail_connection() as smtp:
        assert smtp is explicit.return_value
        assert smtp.starttls.called and smtp.login.called
    assert explicit.call_args.args[1] == 587
    implicit.side_effect = None
    implicit.return_value.send_message.side_effect = TimeoutError()
    with pytest.raises(HTTPException):
        mailer.send_code(
            "test@example.org", "reset", str(secrets.randbelow(1000000)).zfill(6)
        )
    assert explicit.call_count == 1


def test_reset_transient_rejection(monkeypatch):
    from unittest.mock import MagicMock

    monkeypatch.setenv("SMTP_URL", "smtps://mail.example.org")
    monkeypatch.setenv("MAIL_FROM", "sender@example.org")
    server = MagicMock()
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", server)
    send = server.return_value.send_message
    send.side_effect = [mailer.smtplib.SMTPDataError(451, b"Retry"), {}]
    mailer.send_code("recipient@example.org", "reset", "123456")
    assert send.call_count == 2
    assert send.call_args_list[0] == send.call_args_list[1]


def test_forgot_smtp_failure_allows_immediate_retry(monkeypatch):
    from unittest.mock import MagicMock

    client = TestClient(app, client=("recovery-fixture", 50000))
    client.headers.update({"X-Requested-With": "VOYANTA-SPA"})
    account = {"email": "recovery@example.org"}
    signup = dict(account, displayName="Recovery", password=secrets.token_hex(20))
    monkeypatch.setenv("SMTP_URL", "")
    assert client.post("/api/auth/register", json=signup).status_code == 201
    monkeypatch.setenv("SMTP_URL", "smtps://mail.example.org")
    monkeypatch.setenv("MAIL_FROM", "sender@example.org")
    server = MagicMock()
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", server)
    send = server.return_value.send_message
    send.side_effect = [mailer.smtplib.SMTPDataError(550, b"Rejected"), {}]
    assert client.post("/api/auth/forgot", json=account).status_code == 503
    assert client.post("/api/auth/forgot", json=account).status_code == 200
    message = send.call_args.args[0]
    assert message["To"] == account["email"]
    code = re.search(r"\b[0-9]{6}\b", message.get_content())[0]
    assert client.post("/api/auth/forgot", json=account).status_code == 200
    assert send.call_count == 2
    reset = dict(account, code=code, password=secrets.token_hex(20))
    assert client.post("/api/auth/reset", json=reset).status_code == 200
    assert client.get("/api/auth/me").json()["user"] is None
