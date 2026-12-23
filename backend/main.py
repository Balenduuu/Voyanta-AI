"""Run with python -m uvicorn backend.main:app --port 8000."""

from collections import defaultdict, deque
from os import getenv
from time import monotonic

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.exceptions import HTTPException

from . import admin, ai, auth, discovery, library, trips
from .config import origins
from .db import DB, users

app = FastAPI(
    title="VOYANTA AI",
    version="2.0.0",
    description="Travel discovery, itineraries and account management. Sign in via POST /api/auth/login to use the HTTP-only session cookie.",
)
for module in (auth, discovery, library, trips, ai, admin):
    app.include_router(module.router, prefix="/api")


@app.get("/api/health", tags=["System"])
def health(db: DB):
    db.execute(select(users.c.id).limit(1))
    return {"status": "ok"}


buckets = defaultdict(deque)
limits = {
    "/api/auth/register": 15,
    "/api/auth/login": 20,
    "/api/auth/reset": 8,
    "/api/auth/forgot": 8,
    "/api/routes/driving": 10,
    "/api/chat": 25,
    "/api/trips/generate": 10,
    "/api/food/guide": 15,
    "/api/places/search": 40,
    "/api/locations/suggest": 60,
}


def error(code, message):
    return JSONResponse({"error": message}, status_code=code)


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if (
        discovery.offline
        and getenv("APP_ENV") != "test"
        and (
            path.startswith(("/api/places/", "/api/locations/", "/api/food/"))
            or path
            in {
                "/api/destinations",
                "/api/featured",
                "/api/trips/generate",
                "/api/chat",
            }
        )
    ):
        return error(
            503, "Live discovery is offline. Reconnect to search for current places."
        )
    if path.startswith("/api/"):
        origin = request.headers.get("origin")
        if request.method not in ("GET", "OPTIONS", "HEAD"):
            if (
                origin
                and origin not in origins
                and origin != str(request.base_url).rstrip("/")
            ):
                return error(403, "Untrusted request origin.")
            if (
                request.cookies.get(auth.cookie)
                and not origin
                and request.headers.get("X-Requested-With") != "VOYANTA-SPA"
            ):
                return error(403, "Missing request header.")
            if request.headers.get("content-type", "").split(";")[0] not in (
                "",
                "application/json",
            ):
                return error(415, "JSON required.")
            max_bytes = (
                4 * 1024 * 1024
                if path == "/api/trips" and request.method == "POST"
                else 524288
            )
            length = request.headers.get("content-length", "0")
            if not length.isdigit() or len(length) > 10 or int(length) > max_bytes:
                return error(413, "Payload too large.")
            if request.headers.get("transfer-encoding"):
                return error(411, "Content length required.")
            if len(await request.body()) > max_bytes:
                return error(413, "Payload too large.")
        ip = request.client.host if request.client else "unknown"
        now = monotonic()
        key = (
            "timing" if path.endswith("/best-time") else path if path in limits else ""
        )
        if path == "/api/auth/admin-login":
            key = "/api/auth/login"
        for group, limit in [("all", 240)] + (
            [(key, limits.get(key, 20))] if key else []
        ):
            q = buckets[ip, group]
            window = 900 if group in ("/api/auth/reset", "/api/auth/forgot") else 60
            while q and q[0] < now - window:
                q.popleft()
            if len(q) >= limit:
                res = error(429, "Too many requests. Try again later.")
                res.headers["Retry-After"] = str(int(window - now + q[0]) + 1)
                return res
            q.append(now)
    events = {}
    scope = discovery.provider.lookups.set({})
    trace = discovery.provider.retrievals.set(events)
    try:
        response = await call_next(request)
    finally:
        discovery.provider.lookups.reset(scope)
        discovery.provider.retrievals.reset(trace)
    if events:
        response.headers["X-Discovery-Sources"] = ", ".join(
            f"{host}={ts}" for host, ts in sorted(events.items())
        )
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return error(exc.status_code, exc.detail)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    e = exc.errors()[0]
    if request.url.path in {"/api/trips/generate", "/api/trips"}:
        if e["type"] == "value_error" and e["loc"] == ("body",):
            return error(400, e["msg"].removeprefix("Value error, "))
        field = e["loc"][1] if len(e["loc"]) > 1 else ""
        return error(
            400,
            {
                "startDate": "Choose a valid departure date.",
                "endDate": "Choose a valid end date.",
                "budgetAmount": "Enter a whole trip budget from 50 to 2,000,000,000.",
                "rates": "Enter whole estimated costs from 0 to 10,000,000.",
                "additionalDestinations": "Choose up to six additional destinations.",
                "originCity": "Enter a starting city using 2 to 120 characters.",
                "destinationName": "Enter a destination using 2 to 120 characters.",
                "itinerary": "This itinerary is incomplete or invalid. Generate it again before saving.",
                "specialRequirements": "Keep special requests under 501 characters.",
            }.get(
                field,
                "Check the travel dates, traveler counts and preferences, then try again.",
            ),
        )
    return error(400, ".".join(map(str, e["loc"])) + " — " + e["msg"])


@app.exception_handler(IntegrityError)
async def conflict(request, exc):
    return error(409, "Record already exists or references an unavailable record.")


@app.exception_handler(SQLAlchemyError)
async def unavailable(request, exc):
    return error(503, "Database request failed.")
