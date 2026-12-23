from backend import providers


def test_linked_images(monkeypatch):
    def claim(value):
        return [{"mainsnak": {"datavalue": {"value": value}}}]

    def lookup(url, params, ttl):
        if "wikidata.org" in url:
            return {
                "entities": {
                    key: {
                        "labels": {"en": {"value": "Pookode Lake"}},
                        "claims": {
                            "P625": claim({"latitude": 11.54, "longitude": 76.02}),
                            "P18": claim("Pookode Lake.jpg"),
                        },
                    }
                    for key in params["ids"].split("|")
                }
            }
        assert params["titles"] == "File:Pookode Lake.jpg"
        return {}

    monkeypatch.setattr(providers, "request", lookup)
    rows = [
        {
            "linked_entity": "Q1",
            "name": "Pookode Lake",
            "latitude": 11.54,
            "longitude": 76.02,
        },
        {
            "linked_entity": "Q2",
            "name": "Pookode Lake",
            "latitude": 11.60,
            "longitude": 76.02,
        },
        {"linked_entity": "Q3", "name": "Lake", "latitude": 11.54, "longitude": 76.02},
    ]
    providers.linked_photos(rows)
    assert ["commons_file" in row for row in rows] == [True, False, False]
    providers.enrich(
        rows
        + [
            {"commons_file": "File:Kerala_locator_map.png"},
            {"commons_file": "File:Flag.svg"},
        ]
    )
    assert all("linked_entity" not in row and "image_url" not in row for row in rows)
