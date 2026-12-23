from collections import Counter

from backend import discovery, providers


def test_balanced_category_windows():
    rows = [
        {
            "category": category,
            "distanceKm": index / 100,
            "primaryProvider": "openstreetmap",
        }
        for category in ("hotel", "restaurant", "attraction")
        for index in range(30)
    ]
    result = discovery.ranked_nearby(rows, "all", 36)
    assert Counter(p["category"] for p in result) == {
        "hotel": 12,
        "restaurant": 12,
        "attraction": 12,
    }
    assert len({id(p) for p in result}) == len(result)


def test_address_is_not_an_attraction(monkeypatch):
    pages = {
        str(i): {
            "title": title,
            "pageid": i,
            "coordinates": [{"lat": 9.96, "lon": 76.24}],
        }
        for i, title in enumerate(
            ["Fort Kochi Beach", "High School, Fort Kochi", "College Road, Fort Kochi"]
        )
    }
    monkeypatch.setattr(providers, "request", lambda *args: {"query": {"pages": pages}})
    assert [r["name"] for r in providers.wikipedia(9.96, 76.24, "", "all")] == [
        "Fort Kochi Beach"
    ]


def test_commons_requires_subject_and_proximity(monkeypatch):
    files = [
        {"title": "File:Fort Kochi Beach map.jpg", "lat": 9.96, "lon": 76.24},
        {"title": "File:Fort Kochi Beach.jpg", "lat": 10.01, "lon": 76.24},
        {"title": "File:Fort Kochi Beach 02.jpg", "lat": 9.96, "lon": 76.24},
    ]
    monkeypatch.setattr(
        providers, "request", lambda *args, **kwargs: {"query": {"geosearch": files}}
    )
    row = {"name": "Fort Kochi Beach", "latitude": 9.96, "longitude": 76.24}
    providers.nearby_files([row], 9.96, 76.24)
    assert row["commons_file"] == files[-1]["title"]


def test_cafes_not_hidden_behind_restaurants():
    rows = [
        {"category": category, "distanceKm": i + 1, "primaryProvider": "openstreetmap"}
        for category in ("hotel", "restaurant", "cafe", "attraction")
        for i in range(12)
    ]
    result = discovery.ranked_nearby(rows, "all", 24)
    assert Counter(r["category"] for r in result) == dict.fromkeys(
        ("hotel", "restaurant", "cafe", "attraction"), 6
    )


def test_documented_sights_and_five_categories():
    categories = ("hotel", "restaurant", "cafe", "attraction", "experience")
    rows = [
        {"category": cat, "distanceKm": i / 100, "primaryProvider": "openstreetmap"}
        for cat in categories
        for i in range(1, 21)
    ]
    rows += [
        {"category": "attraction", "distanceKm": 7, "primaryProvider": "wikipedia"}
        for _ in range(6)
    ]
    result = discovery.ranked_nearby(rows, "all", 60)
    assert Counter(r["category"] for r in result) == dict.fromkeys(categories, 12)
    assert all(r["primaryProvider"] == "wikipedia" for r in result[:6])
