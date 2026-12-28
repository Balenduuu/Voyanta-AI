"""Geographic and notability signals from live travel providers."""

import math
import re
import unicodedata

TOPICS = {
    "beach": r"\bbeach(es)?\b",
    "waterfall": r"\b(waterfalls?|falls)\b",
    "temple": r"\b(temple|mandir|kovil)\b",
    "nature": r"\b(beach|lake|sanctuary|waterfalls?|falls|park|gardens?|forest|reserve|springs|valley|mountain)\b",
    "cultural": r"\b(temple|church|mosque|shrine|palace|heritage|museum|cathedral|monastery|gallery)\b",
    "adventure": r"\b(trek|trekking|trail|adventure|rafting|climbing|zipline|kayaking|hike)\b",
    "activities": r"\b(boating|theme park|amusement park|water park|aquarium|zoo|workshop|cruise)\b",
}


SIGHTS = re.compile(
    r"\b(waterfalls?|falls|beach(?:es)?|view\s?point|lookout|observation deck|"
    r"caves?|gorge|canyon|cliffs?|lake|glacier|mountain|volcano|peak|valley|"
    r"national park|wildlife sanctuary|nature reserve|botanical gardens?|"
    r"lighthouse|museum|gallery|castle|temple|shrine|palace|cathedral|monument|"
    r"fort(?:ress)?|gardens?|zoo|aquarium|memorial|basilica|mosque|abbey|pagoda|"
    r"mausoleum|tomb|tower|landmark|world heritage site|ruins|archaeological site|"
    r"amphitheat(?:er|re)|historic site|monastery|stupa|pyramid|sculpture|statue|"
    r"tourist attraction|triumphal arch|public square|plaza|castle ruins|"
    r"historic bridge|suspension bridge|theme park|national monument|dam)\b",
    re.IGNORECASE,
)
EXCLUDED = re.compile(
    r"\b(school|college|university|station|hospital|district|airport|railway|road|"
    r"junction|municipality|constituency|cemetery office|parking|bus stop|"
    r"hotel|resort|restaurant|apartments?|residential|industrial park|business park|"
    r"film|album|song|battle|siege|massacre|disaster|demolished|defunct|"
    r"proposed|unbuilt|legendary|fictional|mythical|former site|sports team|football club|shopping mall)\b",
    re.IGNORECASE,
)
MAJOR = re.compile(
    r"\b(world heritage|unesco|waterfalls?|falls|beach|view\s?point|lookout|"
    r"national park|palace|castle|fort(?:ress)?|mausoleum|historic site|"
    r"archaeological site|cathedral|monument|lighthouse|museum|caves?)\b",
    re.IGNORECASE,
)


def subject(page):
    """Classify the subject, never a landmark mentioned only in its address."""
    title = page.get("title", "").split(",")[0]
    description = page.get("description") or ""
    if (
        not title
        or "disambiguation" in (page.get("pageprops") or {})
        or EXCLUDED.search(title)
        or re.search(r"\(\d{3,4}\s*[-–—]\s*\d{3,4}\)$", description)
        or re.search(
            r"\b(?:was|is) (?:an? |the )?(?:legendary|unbuilt|proposed|mythical|fictional|planned)\b",
            (page.get("extract") or "")[:220],
            re.IGNORECASE,
        )
        or re.search(
            r"\b(?:mountain range|range of mountains|ecoregion|diversion dam|weir|hydroelectric power station|power plant)\b",
            description,
            re.IGNORECASE,
        )
        or EXCLUDED.search(description.split(" in ")[0])
        or re.match(r"(?:list of |history of |[0-9]{4} )", title, re.IGNORECASE)
    ):
        return None
    if re.match(
        r"(?:town|city|village|suburb|neighbou?rhood|district|municipality|commune|river|island|settlement|locality|county|state|region)\b",
        description,
        re.IGNORECASE,
    ):
        return None
    if re.search(
        r"\b(?:destroyed|demolished|no longer exists|burned down|unrealized)\b",
        description,
        re.IGNORECASE,
    ):
        return None
    if re.search(
        r"\bwas (?:an?|the) [^.;]{0,90}(?:palace|tower|building|monument)\b",
        (page.get("extract") or "")[:190],
        re.IGNORECASE,
    ):
        return None
    match = SIGHTS.search(description.split(" in ")[0]) or SIGHTS.search(title)
    if not match and not description:
        intro = (page.get("extract") or "").split(". ")[0]
        definition = re.search(r"\bis (?:an?|the) ([^,.;]{1,95})", intro, re.IGNORECASE)
        if definition:
            match = SIGHTS.search(definition[1].split(" in ")[0])
    return match[0].lower() if match else None


def identity(name):
    name = unicodedata.normalize("NFKD", name.casefold())
    name = "".join(c for c in name if not unicodedata.combining(c))
    return re.sub(r"[\W_]+", "", name.split(",")[0].split(" (")[0].removeprefix("the "))


def score(row, km, destination=""):
    meta = row.get("raw_metadata") or {}
    label = row.get("name", "") + " " + (meta.get("placeType") or "")
    value = 0
    if destination:
        name = identity(destination)
        if name and name == identity(row.get("city") or ""):
            value += 5
        elif len(name) >= 4 and name in identity(row.get("description") or ""):
            value += 3
    if MAJOR.search(label):
        value += 12
    elif SIGHTS.search(label):
        value += 6
    if row.get("primary_provider") == "wikipedia":
        value += 9
    if meta.get("heritage"):
        value += 12
    if meta.get("wikidata"):
        value += 4
    # Some MediaWiki responses omit traffic for part of the batch.
    # Inbound links still provide evidence even when traffic is unavailable.
    rank = meta.get("linkRank")
    links = 40 / math.sqrt(rank) if rank and rank > 0 else 0
    traffic = min(38, 7 * math.log10(1 + meta.get("views", 0)))
    value += max(links, traffic) + 0.35 * min(links, traffic)
    value += min(30, 13 * math.log10(1 + meta.get("languageEditions", 0)))
    if meta.get("placeType") == "viewpoint" and not SIGHTS.search(row.get("name", "")):
        value -= 6
    if row.get("category") == "experience" and not meta.get("heritage"):
        value -= 5
    if meta.get("placeType") == "place of worship" and not meta.get("wikidata"):
        value -= 5
    value += min(30, 6 * math.log10(1 + (row.get("review_count") or 0)))
    value += 7 * bool(row.get("image_url") or row.get("commons_file"))
    value += 3 * bool(row.get("description"))
    return value - min(km, 5) * 0.65 - max(0, km - 5) * 2.5
