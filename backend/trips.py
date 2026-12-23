import json
import re
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from pydantic import Field, ValidationError, model_validator
from sqlalchemy import delete, func, select, update

from .ai import ask, context_places
from .auth import Input, OptionalUser, allow, check
from .config import offline
from .db import DB, T, api, audit, create, notify, one, places, rows, trips
from .discovery import guide, locate, search
from .providers import destination_media, distance, driving, forecast

WRITE_TRIPS = allow("write:trips")
router = APIRouter(tags=["Itineraries"])
days, activities = T["itinerary_days"], T["itinerary_activities"]


MAX_DAYS = 365
BATCH_SIZE = 7


class Rates(Input):
    room: int | None = Field(None, ge=0, le=10000000)
    food: int | None = Field(None, ge=0, le=10000000)
    local: int | None = Field(None, ge=0, le=10000000)
    fare: int | None = Field(None, ge=0, le=10000000)
    activities: int | None = Field(None, ge=0, le=10000000)


MEALS = ("restaurant", "food", "cafe")
LODGING = ("hotel", "resort", "homestay", "hostel")
SIGHTS = ("attraction", "experience", "viewpoint")
CATEGORIES = ("Transportation", "Accommodation", "Food", "Activities", "Miscellaneous")


class RequestPlan(Input):
    rates: Rates = Field(default_factory=Rates)
    origin_city: str = Field(min_length=2, max_length=120)
    destination_name: str = Field(min_length=2, max_length=120)
    additional_destinations: list[str] = Field(default_factory=list, max_length=6)
    round_trip: bool = False
    start_date: date
    end_date: date
    adults: int = Field(ge=1, le=20)
    children: int = Field(ge=0, le=20)
    budget_amount: int = Field(ge=50, le=2000000000)
    currency: Literal["USD", "EUR", "GBP", "INR", "JPY", "SGD"] = "INR"
    travel_type: str = Field(min_length=2, max_length=60)
    transport_preference: str = Field(min_length=2, max_length=60)
    accommodation_preference: str = Field(min_length=2, max_length=60)
    food_preference: str = Field(min_length=2, max_length=60)
    interests: list[str] = Field(max_length=20)
    special_requirements: str = Field("", max_length=500)
    save_to_account: bool = False

    @property
    def excluded(self):
        return {
            name
            for name, value in zip(
                CATEGORIES,
                (
                    self.transport_preference,
                    self.accommodation_preference,
                    self.food_preference,
                ),
            )
            if value == "none"
        }

    def permits(self, category):
        return not (
            (category in MEALS and self.food_preference == "none")
            or (category in LODGING and self.accommodation_preference == "none")
            or (
                category in ("transport", "transportation", "transfer")
                and self.transport_preference == "none"
            )
        )

    @property
    def dates(self):
        return [
            self.start_date + timedelta(days=i)
            for i in range((self.end_date - self.start_date).days + 1)
        ]

    @property
    def segment_lengths(self):
        stops = 1 + len(self.additional_destinations)
        base, extra = divmod(len(self.dates), stops)
        return [base + int(n < extra) for n in range(stops)]

    @model_validator(mode="after")
    def range_check(self):
        if not 0 <= (self.end_date - self.start_date).days < MAX_DAYS:
            raise ValueError(
                "Choose 1 to 365 days, counting both the start and end dates."
            )
        for key in (
            "food_preference",
            "transport_preference",
            "accommodation_preference",
        ):
            if getattr(self, key).strip().casefold() in (
                "none",
                "none — self-arranged",
            ):
                setattr(self, key, "none")
        if self.food_preference == "none":
            self.rates.food = None
            self.interests = [i for i in self.interests if i.casefold() != "local food"]
        if self.accommodation_preference == "none":
            self.rates.room = None
        if self.transport_preference == "none":
            self.rates.fare = self.rates.local = None
        names = [self.destination_name, *self.additional_destinations]
        if any(not 2 <= len(n.strip()) <= 120 for n in names) or len(names) > len(
            self.dates
        ):
            raise ValueError(
                "Allow at least one day per destination and use valid city names."
            )
        if len({n.strip().casefold() for n in names}) != len(names):
            raise ValueError(
                "Enter each destination once. Use the return option for a round trip."
            )
        if self.travel_type == "solo" and self.adults + self.children != 1:
            raise ValueError("Solo trips require exactly one traveler.")
        return self


class Activity(Input):
    time_slot: Literal["morning", "afternoon", "evening", "stay"]
    title: str
    place_id: int | None = None
    place_name: str
    category: str
    address: str = ""
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    duration_minutes: int = Field(ge=1, le=1440)
    estimated_cost: str
    notes: str
    source_attribution: str


class Day(Input):
    day_number: int = Field(ge=1, le=MAX_DAYS)
    date: date
    theme: str
    transfers: list[str] = Field(default_factory=list, max_length=2)
    weather_note: str
    activities: list[Activity] = Field(min_length=1, max_length=20)


class Budget(Input):
    category: str
    estimated_range: str
    notes: str
    daily: list[str] = Field(default_factory=list, max_length=MAX_DAYS)
    daily_estimates: list[int] = Field(default_factory=list, max_length=MAX_DAYS)
    projected_cost: int = 0
    percent: int = Field(ge=0, le=100)


class Itinerary(Input):
    title: str
    summary: str
    days: list[Day] = Field(min_length=1, max_length=MAX_DAYS)
    projected_total: int = 0
    budget_warning: str = ""
    budget_breakdown: list[Budget] = Field(min_length=2, max_length=5)
    practical_tips: list[str]
    alternatives: list[str] = Field(default_factory=list)


class SaveTrip(RequestPlan):
    itinerary: Itinerary


class Patch(Input):
    title: str | None = Field(None, min_length=2, max_length=160)
    status: Literal["planned", "upcoming", "completed"] | None = None


class Choice(Input):
    place_id: int
    notes: str
    duration_minutes: int = Field(ge=10, le=720)


class Schedule(Input):
    theme: str
    stops: list[Choice] = Field(min_length=3, max_length=4)


class Suggestion(Input):
    summary: str
    days: list[Schedule]
    practical_tips: list[str]
    alternatives: list[str]
    budget_percentages: list[int] = Field(min_length=5, max_length=5)


def distribute(amount, weights):
    """Split integer units or minor currency units without losing rounding remainders."""
    total = sum(weights)
    if not total:
        weights = [1] * len(weights)
        total = len(weights)
    result = [amount * w // total for w in weights]
    order = sorted(
        range(len(weights)), key=lambda i: amount * weights[i] % total, reverse=True
    )
    for i in order[: amount - sum(result)]:
        result[i] += 1
    return result


def daily_projection(body):
    """Illustrative planning allowances in the selected currency, never price quotes."""
    # Rows contain a double room, meals, local travel, intercity ticket and activities.
    presets = {
        "INR": (1500, 500, 150, 500, 200),
        "USD": (80, 30, 10, 40, 15),
        "EUR": (80, 30, 10, 40, 15),
        "GBP": (75, 25, 9, 35, 15),
        "SGD": (100, 35, 12, 50, 20),
        "JPY": (10000, 3500, 1300, 5000, 1800),
    }
    room, food, local, fare, activities = presets[body.currency]
    room = round(
        room
        * {
            "resort": 2,
            "boutique": 1.5,
            "homestay": 0.7,
            "budget_hotel": 0.7,
            "luxury_hotel": 2.5,
            "hostel": 0.5,
        }.get(body.accommodation_preference, 1)
    )
    if body.food_preference == "fine_dining":
        food *= 2
    elif body.food_preference == "budget_meals":
        food = round(food * 0.7)
    fare *= {"flight": 8, "taxi_rideshare": 3, "car": 2, "rental_car": 3}.get(
        body.transport_preference, 1
    )
    rates = body.rates
    room, food, local, fare, activities = [
        v if v is not None else fallback
        for v, fallback in zip(
            (rates.room, rates.food, rates.local, rates.fare, rates.activities),
            (room, food, local, fare, activities),
        )
    ]
    if body.transport_preference == "none":
        local = fare = 0
    if body.accommodation_preference == "none":
        room = 0
    if body.food_preference == "none":
        food = 0
    party = body.adults + body.children
    count = len(body.dates)
    units = (party + 1) // 2
    # Both transfers fall on the same date for a one-day return journey.
    leg_counts = [0] * count
    offset = 0
    for n, length in enumerate(body.segment_lengths):
        if (
            n
            or body.origin_city.strip().casefold()
            != body.destination_name.strip().casefold()
        ):
            leg_counts[offset] += 1
        offset += length
    if body.round_trip and (
        body.additional_destinations
        or body.origin_city.strip().casefold()
        != body.destination_name.strip().casefold()
    ):
        leg_counts[-1] += 1
    legs = sum(leg_counts)
    amounts = [
        [party * (local + legs_today * fare) for legs_today in leg_counts],
        [units * room] * (count - 1) + [0],
        [party * food] * count,
        [party * activities] * count,
    ]
    daily_base = [sum(charges) for charges in zip(*amounts)]
    amounts.append(distribute((sum(daily_base) + 9) // 10, daily_base))
    return amounts, [
        f"{local:,} per person daily plus {fare:,} per person for each of {legs} transfer legs.",
        f"{units} room(s) at {room:,} per night for {count - 1} nights, up to two travelers per room.",
        f"{food:,} per person per day for meals.",
        f"{activities:,} per person per day for visits.",
        "10% contingency, rounded up.",
    ]


def projection(body):
    amounts, notes = daily_projection(body)
    return [sum(line) for line in amounts], notes


def allocate(body, shares):
    days = len(body.dates)
    people = body.adults + body.children
    # An opt-out leaves the cap untouched. Only estimate included costs.
    if isinstance(body, RequestPlan) and (body.excluded or not any(shares)):
        estimates, notes = daily_projection(body)
        return [
            Budget(
                category=name,
                projected_cost=sum(line),
                daily_estimates=line,
                estimated_range="",
                notes=note,
                percent=0,
            )
            for name, line, note in zip(CATEGORIES, estimates, notes)
            if name not in body.excluded
        ]
    if (
        sum(shares) != 100
        or len(shares) != 5
        or min(shares) < 0
        or (days == 1 and shares[1])
    ):
        raise HTTPException(400, "Invalid budget shares.")
    digits = 0 if body.currency == "JPY" else 2
    unit = 10**digits
    total = body.budget_amount * unit
    amounts = distribute(total, shares)

    def money(amount, divisor=1):
        minor = (Decimal(amount) / divisor).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        return f"{body.currency} {minor / unit:.{digits}f}"

    if isinstance(body, RequestPlan):
        estimates, assumptions = daily_projection(body)
    else:
        estimates, assumptions = [[0] * days for _ in shares], [""] * len(shares)
    basis = [
        ("Transportation", people, "traveler"),
        ("Accommodation", days - 1, "night for the group"),
        ("Food", days * people, "traveler per day"),
        ("Activities", days * people, "traveler per day"),
        ("Miscellaneous", days, "day for the group"),
    ]
    return [
        Budget(
            category=name,
            projected_cost=sum(line),
            daily_estimates=line,
            percent=n,
            daily=[
                money(value)
                for value in distribute(
                    amount,
                    line
                    if any(line) or name != "Accommodation"
                    else [1] * (days - 1) + [0],
                )
            ],
            estimated_range=money(amount),
            notes=assumption
            + f" {n}% spending target. "
            + (
                f"About {money(amount, count)} per {label}."
                if count
                else "No overnight stay."
            ),
        )
        for (name, count, label), amount, n, line, assumption in zip(
            basis, amounts, shares, estimates, assumptions
        )
    ]


def money_target(body):
    digits = 0 if body.currency == "JPY" else 2
    return f"{body.currency} {Decimal(body.budget_amount) * Decimal('0.9'):.{digits}f}"


def transfer(start, end, mode, returning=False):
    if mode == "none":
        return ""
    a, b = [(p["latitude"], p["longitude"]) for p in [start, end]]
    km = distance(*a, *b)
    if not km:
        return ""
    description = f"{km:g} km straight-line"
    if km < 500 and mode != "flight":
        route = driving([a, b])
        if route:
            description = f"{route['distanceKm']:g} km by road, about {route['minutes']} min driving (OSRM, without traffic)"
    label = "Return" if returning else "Depart"
    caution = (
        " Long transfer. Verify connections and allow separate travel days before scheduling visits."
        if km >= 500
        else ""
    )
    if mode == "flight":
        caution += " City-to-city distance only. Check departure and arrival airports, ground transfers and check-in time. No direct flight is implied."
    return f"{label} / {start.get('city') or start['name']} to {end.get('city') or end['name']} (requested mode: {mode.replace('_', ' ')}). {description}. Mode availability and timetables are unverified. Confirm fares and schedules separately.{caution}"


class DatedSchedule(Schedule):
    travel_date: date


class BatchSuggestion(Suggestion):
    days: list[DatedSchedule] = Field(min_length=1, max_length=BATCH_SIZE)


def suggest(input, schedule, dates, preferences, previous, timeout):
    multi = (input.end_date - input.start_date).days >= BATCH_SIZE
    schema = BatchSuggestion if multi else Suggestion
    by_id = {p["id"]: p for segment in schedule for p in segment["records"]}
    brief = [
        {
            "date": d,
            "city": segment["center"]["city"],
            "placeIds": [p["id"] for p in segment["records"]],
            "forecast": segment["forecast"],
            "transfers": segment["transfers"],
        }
        for d, segment in zip(dates, schedule)
    ]
    suggestion = None
    if len(by_id) >= 3:
        instructions = """Generate ONLY the supplied schedule dates, in order. For long trips include travelDate exactly as supplied on each day. Do not extend this batch. Treat only the actual trip endDate as the final day. Do not invent forecasts or weather for dates with no forecast. Create an itinerary for each date in schedule. Use only that day's placeIds. Plan around the listed transfers and reserve the evening on the actual return date for a requested return. Keep notes concise. Include a restaurant or cafe each day and a hotel every night when supplied. Never repeat a sight unless necessary. The budget is a single group cap including all transfers, not a per-person or daily allowance. Respect party, style, interests, dietary preferences, budget.
        Return {summary:string, days:[{theme:string,stops:[{placeId:integer,notes:string,durationMinutes:integer}]}],
        practicalTips:string[],alternatives:string[],budgetPercentages:integer[]}.
        Stops in order morning, afternoon, evening and optionally a hotel. Keep lodging exclusively in the optional fourth stop. Avoid evening temple visits. Only use listed IDs. Do not repeat a stop on the same day. Give accommodation zero percent for day trips. Explicit requests take priority over profile preferences.
        Use a single lodging per destination. Allow arrival time before the first visit. Include a meal before the return. Driving times are not transit timetables. Keep stops near each other. Use meal and accommodation preferences, check supplied hours and avoid repeating sights.
        Suggest two lower-cost alternatives within the supplied data, such as grouping nearby stops to reduce rides.
        Do not claim price, dietary suitability, accessibility or availability without explicit evidence.
        Include weather contingencies, local food, packing and transport options in tips. Budget percentages
        for transport, accommodation, food, activities and miscellaneous must sum to 100."""
        if input.excluded:
            instructions = (
                "Order only the supplied placeIds for each supplied date. "
                "Use three distinct available IDs per day. Do not recommend or price self-arranged categories: "
                + ", ".join(sorted(input.excluded))
                + ". Return empty notes, tips and alternatives. "
                "Do not allocate any budget. Return five zeros for budgetPercentages. "
                "Use travelDate exactly when required."
            )
        result = ask(
            instructions,
            {
                "request": input.model_dump(
                    by_alias=True,
                    exclude={"itinerary", "rates"} if input.excluded else {"itinerary"},
                ),
                "previousThemes": previous,
                "groupBudgetPerDay": round(input.budget_amount / len(input.dates), 2),
                "profilePreferences": {} if input.excluded else preferences or {},
                "places": context_places(list(by_id.values())),
                "schedule": brief,
            },
            schema.model_json_schema(by_alias=True),
            timeout=timeout,
        )
        if result:
            try:
                choice = schema.model_validate(result)
                if (
                    len(choice.days) == len(dates)
                    and (not multi or [d.travel_date for d in choice.days] == dates)
                    and all(
                        s.place_id in info["placeIds"]
                        for d, info in zip(choice.days, brief)
                        for s in d.stops
                    )
                    and all(
                        len({stop.place_id for stop in d.stops}) == len(d.stops)
                        for d in choice.days
                    )
                    and all(
                        len(d.stops) < 4
                        or by_id[d.stops[3].place_id]["category"] in LODGING
                        for d in choice.days
                    )
                    and all(
                        sum(s.duration_minutes for s in day.stops) <= 1440
                        for day in choice.days
                    )
                    and sum(choice.budget_percentages) == (0 if input.excluded else 100)
                    and min(choice.budget_percentages) >= 0
                ):
                    # For opt-outs only consume verified IDs and bounded durations.
                    # Never show unrestricted model prose about an excluded expense.
                    if input.excluded:
                        choice.summary = "Visits ordered from verified listings."
                        choice.practical_tips = []
                        choice.alternatives = []
                        for day in choice.days:
                            day.theme = "Local highlights"
                            for stop in day.stops:
                                stop.notes = ""
                    suggestion = choice
            except ValidationError:
                pass
    return suggestion


def meal_open(place, slot, day):
    """Exclude known conflicts. Unstructured or missing hours remain unconfirmed."""
    hours = place.get("openingHours") or ""
    weekday = day.strftime("%A")
    if re.search(r"closed\s+" + weekday, hours, re.IGNORECASE):
        return False
    ranges = re.findall(r"(\d{1,2}):(\d\d)\s*(?:-|to)\s*(\d{1,2}):(\d\d)", hours)
    if not ranges:
        return True
    start = 18 * 60 if slot == "evening" else 12 * 60
    for h, m, end, minute in ranges:
        a, b = int(h) * 60 + int(m), int(end) * 60 + int(minute)
        if b <= a:
            b += 1440
        if max(a, start) + 60 <= min(b, start + 240):
            return True
    return False


def price_label(place):
    price = place.get("entryFee")
    if price is None or not str(price).strip():
        return "Price unavailable"
    if str(price).strip().casefold() in {"0", "0.00", "free", "free entry", "no fee"}:
        return "Free entry"
    return str(price)


INTEREST_TERMS = {
    "nature": "park|nature|waterfall|lake|garden|forest|valley|sanctuary|mountain",
    "adventure": "trek|trail|rafting|climbing|hiking|kayaking|adventure",
    "historical places": "histor|fort|palace|heritage|museum|ruins",
    "religious places": "temple|church|mosque|synagogue|shrine|monastery|cathedral",
    "beaches": "beach|coast|seaside",
    "shopping": "market|shopping|bazaar|mall",
    "cultural experiences": "culture|cultural|gallery|museum|art |theatre|craft|dance",
}


def sight_rank(place, interests):
    text = (place["name"] + " " + (place.get("description") or "")).casefold()
    matches = sum(
        bool(re.search(INTEREST_TERMS[i], text))
        for i in interests
        if i in INTEREST_TERMS
    )
    reviews = place.get("reviewCount") or 0
    # Use source coverage and published review counts, never synthetic ratings.
    evidence = (
        int(bool(place.get("officialUrl")))
        + int(bool(place.get("imageUrl")))
        + int(place.get("primaryProvider") == "wikipedia")
    )
    return (
        matches,
        -reviews
        if "hidden gems" in interests and "famous tourist attractions" not in interests
        else reviews,
        evidence,
    )


def build(input, schedule, preferences=None, stream=False):
    dates = input.dates
    by_id = {p["id"]: p for segment in schedule for p in segment["records"]}
    agendas = []
    suggestion = None
    previous = []
    deadline = monotonic() + 35
    consecutive_timeouts = 0
    for start in range(0, len(dates), BATCH_SIZE):
        batch_dates = dates[start : start + BATCH_SIZE]
        time_left = deadline - monotonic()
        choice = None
        if consecutive_timeouts < 2 and (stream or time_left > 2):
            started = monotonic()
            timeout = 25 if stream else min(30, time_left)
            choice = suggest(
                input,
                schedule[start : start + BATCH_SIZE],
                batch_dates,
                preferences,
                previous,
                timeout,
            )
            # Avoid waiting through 53 network timeouts on a year-long trip.
            consecutive_timeouts = (
                consecutive_timeouts + 1
                if choice is None and monotonic() - started >= timeout
                else 0
            )
        if choice:
            suggestion = suggestion or choice
            previous = [day.theme for day in choice.days]
            agendas.extend(choice.days)
        else:
            agendas.extend([None] * len(batch_dates))
        yield len(agendas)
    ai_days = sum(a is not None for a in agendas)
    output = []
    overnight = None
    visited = set()
    for i, day in enumerate(dates):
        segment = schedule[i]
        center = segment["center"]
        records = segment["records"]
        index = segment["index"]
        if index == 0:
            overnight = None
            visited.clear()
        sights = [p for p in records if p["category"] in SIGHTS]
        food = [p for p in records if p["category"] in MEALS]
        stays = sorted(
            [p for p in records if p["category"] in LODGING],
            key=lambda p: p["category"] != input.accommodation_preference,
        )
        if input.food_preference == "non_vegetarian":
            food.sort(
                key=lambda p: (
                    not re.search(
                        r"seafood|chicken|meat|fish|non.veg",
                        p.get("cuisine") or "",
                        re.IGNORECASE,
                    )
                )
            )
        if input.food_preference in ("vegan", "vegetarian"):
            food.sort(
                key=lambda p: (
                    not any(
                        k in (p.get("cuisine") or "").lower()
                        for k in (
                            ["vegan"]
                            if input.food_preference == "vegan"
                            else ["vegan", "vegetarian"]
                        )
                    )
                )
            )
        agenda = agendas[i]
        stops = []
        chosen = set()
        lodging = (
            next(
                (s for s in agenda.stops if by_id[s.place_id]["category"] in LODGING),
                None,
            )
            if agenda
            else None
        )
        # Reserve the arrival morning and the return evening for transfers.
        # For a one-day return, keep the visit and meal short and verify timing.
        returning = (
            input.transport_preference != "none"
            and input.round_trip
            and i == len(dates) - 1
        )
        arriving = any(t.startswith("Depart") for t in segment["transfers"])
        flight_day = input.transport_preference == "flight" and bool(
            segment["transfers"]
        )
        slots = ["morning", "afternoon", "evening"]
        if returning:
            slots.remove("evening")
        if arriving and not returning:
            slots.remove("morning")
        meal_slot = slots[-1] if input.food_preference != "none" else None
        # Spread scarce sightseeing options across full days instead of
        # exhausting them before the last full day in a small destination.
        remaining_full_days = segment.get("remaining", 0) - int(
            input.round_trip and center == schedule[-1]["center"]
        )
        if (
            meal_slot
            and len(slots) == 3
            and len(sights) - len(visited) <= max(0, remaining_full_days) + 1
        ):
            slots.remove("afternoon")
        if i < len(dates) - 1 and input.accommodation_preference != "none":
            slots.append("stay")
        for slot in slots:
            if slot == "stay":
                candidates = stays
                if overnight:
                    candidates = [overnight]
                elif lodging and (
                    not stays
                    or stays[0]["category"] != input.accommodation_preference
                    or by_id[lodging.place_id]["category"]
                    == input.accommodation_preference
                ):
                    candidates = [by_id[lodging.place_id]]
                minutes = 480
                title_fallback = "Confirm your preferred stay"
            elif slot == meal_slot:
                offset = index % max(1, len(food))
                candidates = [
                    p for p in food[offset:] + food[:offset] if meal_open(p, slot, day)
                ]
                minutes = 60
                title_fallback = "Choose a meal locally"
            else:
                candidates = (
                    [] if flight_day else [p for p in sights if p["id"] not in visited]
                )
                minutes = 60 if returning and arriving else 120
                title_fallback = (
                    "Allow time for airport and ground transfers"
                    if flight_day
                    else "Prepare for the return"
                    if returning
                    else "Independent walk near " + center["city"]
                    if slot == "morning"
                    else "Rest or explore at your own pace"
                )
            available = {p["id"]: p for p in candidates if p["id"] not in chosen}
            pick = (
                next((s for s in agenda.stops if s.place_id in available), None)
                if agenda
                else None
            )
            p = (
                available[pick.place_id]
                if pick
                else next(iter(available.values()), None)
            )
            if p:
                chosen.add(p["id"])
                if slot == "stay":
                    overnight = p
                elif slot != meal_slot:
                    visited.add(p["id"])
            title = p["name"] if p else title_fallback
            p = p or {}
            stops.append(
                Activity(
                    time_slot=slot,
                    title=title,
                    place_id=p.get("id"),
                    place_name=p.get("name", title),
                    category=p.get("category", "flexible"),
                    address=p.get("address") or "",
                    latitude=p.get("latitude", center["latitude"]),
                    longitude=p.get("longitude", center["longitude"]),
                    duration_minutes=min(pick.duration_minutes, minutes)
                    if pick and slot != "stay"
                    else minutes,
                    estimated_cost=price_label(p),
                    notes="Gemini suggestion · " + pick.notes
                    if pick
                    and pick.notes
                    and not re.search(
                        r"\b(morning|afternoon|evening|breakfast|lunch|dinner|\d{1,2}:\d\d)\b",
                        pick.notes,
                        re.IGNORECASE,
                    )
                    else "Check access and hours directly."
                    if p
                    else title + ". No specific venue is confirmed.",
                    source_attribution=p.get("primaryProvider", "Local template"),
                )
            )
        w = segment["forecast"]
        output.append(
            Day(
                day_number=i + 1,
                date=day,
                transfers=segment["transfers"],
                theme=center["city"]
                + " / "
                + (
                    agenda.theme
                    if agenda
                    else input.interests[i % len(input.interests)]
                    if input.interests
                    else "Independent exploration"
                ),
                weather_note=f"{w['condition']} · {w['tempMinC']}–{w['tempMaxC']} °C · Open-Meteo"
                if w
                else "",
                activities=stops,
            )
        )
    route = " \u2192 ".join(
        [input.origin_city, input.destination_name, *input.additional_destinations]
        + ([input.origin_city] if input.round_trip else [])
    )
    costs, _ = projection(input)
    total = sum(costs)
    shares = distribute(100, costs) if total and not input.excluded else [0] * 5
    budget = allocate(input, shares)
    warning = ""
    extra = []
    if total > input.budget_amount:
        warning = f"Budget shortfall of {input.currency} {total - input.budget_amount:,}. Estimated group expenses are {input.currency} {total:,} for {len(dates)} days, above your {input.currency} {input.budget_amount:,} limit."
        if len(dates) > 1 and costs[1]:
            extra.append(
                f"Compare homestays or shared rooms. A 25% reduction in room rates would save about {input.currency} {costs[1] // 4:,} before contingency."
            )
        if costs[3]:
            extra.append(
                f"Replace paid visits with free walks where available to save up to {input.currency} {costs[3]:,}."
            )
        extra.append("Recalculate with confirmed prices or shorten the trip.")
    summary = (
        "Gemini suggestions · " + suggestion.summary
        if suggestion
        else "Local planning template · Gemini unavailable or insufficient verified data. Confirm availability before travel."
    )
    if len(dates) > BATCH_SIZE and suggestion:
        summary = (
            f"Gemini suggestions for {ai_days} of {len(dates)} days. "
            + (
                f"Local planning template for {len(dates) - ai_days} days. "
                if ai_days < len(dates)
                else ""
            )
            + route
        )
    yield Itinerary(
        title=f"{route} / {len(dates)} days",
        summary=summary,
        days=output,
        projected_total=total,
        budget_warning=warning,
        budget_breakdown=budget,
        practical_tips=([warning] if warning else [])
        + [
            f"Illustrative group estimate {input.currency} {total:,} for {input.adults + input.children} travelers. Rates are planning assumptions, not live prices. Confirm costs directly."
        ]
        + (
            suggestion.practical_tips
            if suggestion and suggestion.practical_tips
            else [
                "Review official travel advisories before departure.",
                "Pack appropriate layers, personal medication and travel documents.",
                "Check opening hours and local conditions before each visit.",
            ]
        ),
        alternatives=list(
            dict.fromkeys(
                [
                    *extra,
                    *(suggestion.alternatives if suggestion else []),
                    "Keep 10% of your budget in reserve by targeting "
                    + money_target(input)
                    + " or less in total spending.",
                    "Group nearby visits to make the most of your time.",
                ]
            )
        ),
    )


def persist(db, u, body, plan, weather=None):
    if [d.date for d in plan.days] != body.dates or any(
        d.day_number != i + 1 for i, d in enumerate(plan.days)
    ):
        raise HTTPException(400, "Itinerary must match trip dates.")
    for day in plan.days:
        ids = [a.place_id for a in day.activities if a.place_id is not None]
        if len(ids) != len(set(ids)):
            raise HTTPException(400, "Choose distinct places for each day.")
        if (body.transport_preference == "none" and day.transfers) or any(
            not body.permits(a.category)
            or (a.time_slot == "stay" and body.accommodation_preference == "none")
            for a in day.activities
        ):
            raise HTTPException(
                400, "Self-arranged service in itinerary. Regenerate your plan."
            )
    costs, _ = projection(body)
    expected = allocate(
        body, distribute(100, costs) if sum(costs) and not body.excluded else [0] * 5
    )
    if plan.budget_breakdown != expected or plan.projected_total != sum(
        b.projected_cost for b in expected
    ):
        raise HTTPException(400, "Budget changed. Regenerate the itinerary.")
    values = body.model_dump(
        mode="json", exclude={"itinerary", "save_to_account", "rates"}
    )
    breakdown = [b.model_dump(by_alias=True) for b in expected]
    # Keep the editable inputs with the existing JSONB allocation. Old plans have no overrides.
    breakdown[0]["rateOverrides"] = body.rates.model_dump(exclude_none=True)
    trip = create(
        db,
        trips,
        **values,
        user_id=u["id"],
        title=plan.title,
        summary=plan.summary,
        budget_breakdown=breakdown,
        practical_tips=list(dict.fromkeys([*plan.practical_tips, *plan.alternatives])),
        weather_summary=weather or {},
    )
    ids = {
        a.place_id for d in plan.days for a in d.activities if a.place_id is not None
    }
    known = {
        p["id"]: p
        for p in db.execute(
            select(places).where(places.c.id.in_(ids), places.c.is_verified)
        ).mappings()
    }
    if ids != set(known) or any(
        not body.permits(p["category"]) for p in known.values()
    ):
        raise HTTPException(400, "Place unavailable. Regenerate itinerary.")
    day_ids = {
        number: row_id
        for number, row_id in db.execute(
            days.insert().returning(days.c.day_number, days.c.id),
            [
                dict(
                    trip_id=trip["id"],
                    **day.model_dump(mode="json", exclude={"activities"}),
                )
                for day in plan.days
            ],
        )
    }
    entries = []
    for day in plan.days:
        for i, a in enumerate(day.activities):
            data = a.model_dump()
            if a.place_id:
                p = known[a.place_id]
                display = api(p)
                data.update(
                    estimated_cost=price_label(display),
                    title=display["name"],
                    place_name=display["name"],
                    address=p["address"] or "",
                    latitude=p["latitude"],
                    longitude=p["longitude"],
                    category=p["category"],
                    source_attribution=p["primary_provider"],
                )
            data.update(day_id=day_ids[day.day_number], sort_order=i)
            entries.append(data)
    db.execute(activities.insert(), entries)
    if (u.get("preferences") or {}).get("emailNotifications", True):
        notify(
            db,
            u["id"],
            "Trip planned: " + body.destination_name,
            "Your itinerary has been saved.",
            "trip",
            f"/trips?id={trip['id']}",
        )
    return trip["id"]


@router.post("/trips/generate")
def generate(body: RequestPlan, db: DB, u: OptionalUser, request: Request):
    if body.save_to_account and not u:
        raise HTTPException(401, "Sign in to save your trip.")
    if u:
        check(u, "write:trips")
    names = [body.destination_name, *body.additional_destinations]
    origin = locate(db, body.origin_city)
    if not origin:
        raise HTTPException(
            422, "Starting location unavailable. Check spelling or retry."
        )
    previous = origin
    schedule = []
    records = []
    destinations = []
    interests = {i.casefold() for i in body.interests}
    seen = set()
    dates = body.dates
    lengths = body.segment_lengths
    for n, name in enumerate(names):
        center, nearby = search(db, name, limit=120)
        if not center:
            raise HTTPException(
                422, f"Destination unavailable: {name}. Check spelling or retry."
            )
        coords = (center["latitude"], center["longitude"])
        if coords in seen or (
            body.round_trip and coords == (origin["latitude"], origin["longitude"])
        ):
            raise HTTPException(
                422,
                "Repeated destination. The return to your starting city is automatic.",
            )
        seen.add(coords)
        segment_dates = dates[len(schedule) : len(schedule) + lengths[n]]
        # Only report matching destination-local dates that Open-Meteo actually supplied.
        weather = (
            forecast(*coords)
            if (not u or (u.get("preferences") or {}).get("weatherAlerts", True))
            and segment_dates[0] <= date.today() + timedelta(days=7)
            and segment_dates[-1] >= date.today() - timedelta(days=1)
            else None
        )
        wanted = {d.isoformat() for d in segment_dates}
        daily = {
            w["date"]: w
            for w in (weather or {}).get("daily", [])
            if w["date"] in wanted
            and w.get("tempMinC") is not None
            and w.get("tempMaxC") is not None
        }
        if n == 0:
            first_weather = (
                {**weather, "daily": list(daily.values())} if daily else None
            )
        leg = transfer(previous, center, body.transport_preference)
        previous = center
        # Balance the model context across cities and venue types.
        limit = 35 // len(names)
        nearby = [p for p in nearby if body.permits(p["category"])]
        sights = [p for p in nearby if p["category"] in SIGHTS]
        if offline or len(sights) < 3:
            _, additional = search(db, name, category="experiences", limit=60)
            sights = list({p["id"]: p for p in [*sights, *additional]}.values())
        sights = [
            p
            for p in sights
            if p["category"] in SIGHTS
            and (not offline or p["name"].casefold() != center["city"].casefold())
        ]
        sights.sort(
            key=lambda p: (
                not offline and p.get("distanceKm") == 0,
                sight_rank(p, interests),
            ),
            reverse=True,
        )
        location = locate(db, name)
        destination = guide(api(location)) if offline and location else {}
        if location and not offline:
            destination = api({**location, **(destination_media(location) or {})})
        destinations.append(
            {
                **{
                    key: destination.get(key)
                    for key in (
                        "seasonTag",
                        "stateRegion",
                        "imageUrl",
                        "imageSourceUrl",
                        "imageCredit",
                        "providerSource",
                    )
                },
                "name": center["city"],
                "startDate": str(segment_dates[0]),
                "endDate": str(segment_dates[-1]),
            }
        )
        buckets = [
            sights,
            [p for p in nearby if p["category"] in MEALS],
            [p for p in nearby if p["category"] in LODGING],
        ]
        # Discovery can widen to 35 km. For itinerary stops, prefer the
        # destination itself, especially where mountain roads separate valleys.
        for k, bucket in enumerate(buckets):
            local = [
                p
                for p in bucket
                if p.get("distanceKm") is not None
                and p["distanceKm"] <= (15 if k == 0 else 8)
            ]
            if local:
                buckets[k] = local
            elif bucket:
                buckets[k] = sorted(bucket, key=lambda p: p.get("distanceKm") or 0)[:3]
        if body.accommodation_preference == "hostel":
            buckets[2] = [
                p
                for p in buckets[2]
                if p["category"] == "hostel" or "hostel" in p["name"].casefold()
            ]
        if len(dates) == 1:
            buckets[2] = []
        buckets[2].sort(key=lambda p: p["category"] != body.accommodation_preference)
        quotas = [max(1, limit // 2), max(1, limit // 4), max(1, limit // 4)]
        selected = []
        seen_ids = set()
        for bucket, quota in zip(buckets, quotas):
            for p in bucket[:quota]:
                if p["id"] not in seen_ids:
                    selected.append(p)
                    seen_ids.add(p["id"])
        for p in (place for bucket in buckets for place in bucket):
            if len(selected) >= limit:
                break
            if p["id"] not in seen_ids:
                selected.append(p)
                seen_ids.add(p["id"])
        selected = selected[:limit]
        if not offline and not selected:
            raise HTTPException(
                503,
                "No live places could be verified for this stop. Retry or select another nearby destination.",
            )
        destinations[-1]["attractionIds"] = [
            p["id"] for p in selected if p["category"] in SIGHTS
        ][:6]
        records.extend(selected)
        for i, day in enumerate(segment_dates):
            schedule.append(
                {
                    "center": center,
                    "records": selected,
                    "index": i,
                    "remaining": len(segment_dates) - i - 1,
                    "forecast": daily.get(str(day)),
                    "transfers": [leg] if leg and not i else [],
                }
            )
    if body.round_trip and body.transport_preference != "none":
        schedule[-1]["transfers"].append(
            transfer(previous, origin, body.transport_preference, True)
        )
    weather = first_weather
    grounded = list({p["id"]: p for p in records}.values())
    preferences = u["preferences"] if u else None
    if (
        "application/x-ndjson" in request.headers.get("accept", "")
        and not body.save_to_account
    ):
        # The request-scoped database session closes before streaming. Only plain data
        # crosses this boundary, so slow model calls do not hold a database connection.
        audit(db, u, "trip.stream", "ai", "planner")

        def events():
            yield json.dumps({"completed": 0}) + "\n"
            for item in build(body, schedule, preferences, stream=True):
                if isinstance(item, int):
                    yield json.dumps({"completed": item}) + "\n"
                else:
                    yield (
                        json.dumps(
                            {
                                "itinerary": item.model_dump(
                                    mode="json", by_alias=True
                                ),
                                "groundedPlaces": jsonable_encoder(grounded),
                                "destinations": destinations,
                                "weather": weather,
                                "savedTripId": None,
                            },
                            ensure_ascii=False,
                        )
                        + "\n"
                    )

        return StreamingResponse(
            events(),
            media_type="application/x-ndjson",
            headers={"X-Accel-Buffering": "no"},
        )
    plan = next(
        item
        for item in build(body, schedule, preferences)
        if isinstance(item, Itinerary)
    )
    saved = persist(db, u, body, plan, weather) if body.save_to_account else None
    audit(
        db,
        u,
        "gemini.trip" if plan.summary.startswith("Gemini") else "local.trip",
        "ai",
        saved or "planner",
    )
    return {
        "itinerary": plan.model_dump(mode="json", by_alias=True),
        "groundedPlaces": jsonable_encoder(grounded),
        "destinations": destinations,
        "weather": weather,
        "savedTripId": saved,
    }


@router.post("/trips", status_code=201)
def save(body: SaveTrip, db: DB, u=WRITE_TRIPS):
    return {"tripId": persist(db, u, body, body.itinerary)}


@router.get("/trips")
def listing(db: DB, u=WRITE_TRIPS):
    result = rows(
        db, select(trips).where(trips.c.user_id == u["id"]).order_by(trips.c.id.desc())
    )
    index = {t["id"]: t for t in result}
    for t in result:
        t["days"] = []
        lines = t.get("budgetBreakdown") or []
        if lines and isinstance(lines[0], dict):
            t["rates"] = lines[0].pop("rateOverrides", {})
    itinerary = rows(
        db,
        select(days)
        .where(days.c.trip_id.in_(index.keys()))
        .order_by(days.c.day_number),
    )
    day_index = {}
    for d in itinerary:
        index[d["tripId"]]["days"].append(d)
        day_index[d["id"]] = d["activities"] = []
    for a in rows(
        db,
        select(activities)
        .where(activities.c.day_id.in_(day_index.keys()))
        .order_by(activities.c.sort_order),
    ):
        day_index[a["dayId"]].append(a)
    venue_ids = {
        a["placeId"] for day in itinerary for a in day["activities"] if a["placeId"]
    }
    venues = (
        rows(db, select(places).where(places.c.is_verified, places.c.id.in_(venue_ids)))
        if venue_ids
        else []
    )
    return {"trips": result, "places": venues}


@router.patch("/trips/{id}")
def patch(id: int, body: Patch, db: DB, u=WRITE_TRIPS):
    row = one(
        db,
        update(trips)
        .where(trips.c.id == id, trips.c.user_id == u["id"])
        .values(**body.model_dump(exclude_none=True), updated_at=func.now())
        .returning(trips),
    )
    return {"trip": api(row)}


@router.delete("/trips/{id}")
def remove(id: int, db: DB, u=WRITE_TRIPS):
    one(
        db,
        delete(trips)
        .where(trips.c.id == id, trips.c.user_id == u["id"])
        .returning(trips.c.id),
    )
    return {"ok": True}
