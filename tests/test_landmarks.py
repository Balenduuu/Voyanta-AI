from backend import discovery, landmarks, providers


def test_wikipedia_subject_and_geography(monkeypatch):
    pages = {}
    for idx, (name, description, lat) in enumerate(
        [
            ("El Mirador", "Historic mountain fortress in the valley", 10.02),
            ("Museum Road", "Road in the old town", 10.01),
            ("Harbour", "University in Fort Town", 10.02),
            ("Hill Palace", "Demolished palace", 10.01),
            ("Sun Temple", "Temple", 11.0),
            ("Lower Falls", "Waterfall", 10.01),
        ],
        1,
    ):
        pages[str(idx)] = {
            "pageid": idx,
            "index": idx,
            "title": name,
            "description": description,
            "pageviews": {"day": 25, "missing": None},
            "coordinates": [{"lat": lat, "lon": 20.0}],
        }
    monkeypatch.setattr(providers, "request", lambda *args: {"query": {"pages": pages}})
    results = list(providers.wikipedia(10, 20, "", "all", popular=True))
    assert [r["name"] for r in results] == ["El Mirador", "Lower Falls"]
    assert results[0]["raw_metadata"]["views"] == 25
    assert results[0]["raw_metadata"]["linkRank"] == 1


def test_sparse_radius_uses_distinct_major_sights(monkeypatch):
    radii = []
    count = 6

    def search(lat, lon, city, category, radius=5, popular=False):
        radii.append(radius)
        for i in range(count):
            yield {
                "name": f"Fort {i}",
                "external_id": f"wikipedia:{i + 1}",
                "category": "attraction",
                "latitude": 10.01,
                "longitude": 20,
                "primary_provider": "wikipedia",
                "raw_metadata": {"wikidata": f"Q{i + 1}"},
            }
        yield {
            "name": "Castle Alias",
            "external_id": "osm:node/22",
            "category": "attraction",
            "latitude": 10.01,
            "longitude": 20,
            "raw_metadata": {"wikidata": "Q1"},
        }
        for i in range(15):
            yield providers.osm(
                "node", 35 + i, f"Photo spot {i}", "viewpoint", 10, 20, {}
            )

    monkeypatch.setattr(providers, "wikipedia", search)
    for method in (
        "photon",
        "overpass",
        "google_places",
        "venue_details",
        "match_photos",
        "enrich",
        "nearby_files",
    ):
        monkeypatch.setattr(providers, method, lambda *args: [])
    assert list(providers.collect((10, 20, "", "all")))
    assert radii == [5]
    count = 5
    radii.clear()
    assert list(providers.collect((10, 20, "", "all")))
    assert radii == [5, 5, 12, 18]


def test_signals_beat_proximity():
    major = {
        "name": "Citadel",
        "category": "attraction",
        "primary_provider": "wikipedia",
        "raw_metadata": {"linkRank": 2, "views": 54000, "heritage": True},
    }
    minor = {"name": "Local Viewpoint", "category": "viewpoint"}
    assert landmarks.score(major, 4) > landmarks.score(minor, 0.1)
    assert landmarks.score(major, 4) > landmarks.score(major, 11)
    assert landmarks.identity("The Château, Region") == landmarks.identity("Chateau")
    assert not providers.osm(
        "way", 1, "Private Falls", "waterfall", 1, 1, {"access": "private"}
    )


def test_cross_provider_ranking(monkeypatch):
    from fastapi.testclient import TestClient

    from backend.main import app

    monkeypatch.setattr(discovery, "offline", False)
    local = providers.osm("node", 77922, "Nearby Viewpoint", "viewpoint", 1.001, 2, {})
    castle = providers.osm(
        "way", 77923, "Citadel", "castle", 1.03, 2, {"wikidata": "Q1234"}
    )
    wiki = {
        "external_id": "wikipedia:2399417",
        "primary_provider": "wikipedia",
        "name": "Royal Castle",
        "category": "attraction",
        "latitude": 1.03,
        "longitude": 2,
        "description": "Historic castle",
        "source_url": "https://en.wikipedia.org/?curid=2399417",
        "raw_metadata": {"wikidata": "Q1234", "linkRank": 2, "views": 12345},
    }
    monkeypatch.setattr(providers, "collect", lambda args: [local, castle, wiki])
    with TestClient(app) as client:
        path = "/api/places/search?lat=1&lon=2"
        data = client.get(path).json()["places"]
        assert [r["name"] for r in data] == ["Royal Castle", "Nearby Viewpoint"]
        assert "_landmarkScore" not in data[0]
        assert (
            client.get(path + "&sort=distance").json()["places"][0]["name"]
            == "Nearby Viewpoint"
        )
