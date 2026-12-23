import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from os import getenv
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
)
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from .config import prod, secret
from .db import DB, T, alerts, api, audit, create, notify, one, roles, users
from .mailer import mail_configured, send_code

router = APIRouter(tags=["Accounts"])
cookie = "voyanta_session"
hasher = PasswordHasher()
bearer = HTTPBearer(auto_error=False)
firebase_keys = jwt.PyJWKClient(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
    timeout=6,
)


class Input(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        allow_inf_nan=False,
    )


class Email(Input):
    email: EmailStr


class Login(Email):
    password: str = Field(min_length=1, max_length=256)


class Register(Login):
    password: str = Field(min_length=8, max_length=256)
    display_name: str = Field(min_length=2, max_length=80, pattern=r"\S")
    home_city: str | None = Field(None, max_length=80)


class Reset(Email):
    code: str = Field(pattern="^[0-9]{6}$")
    password: str = Field(min_length=8, max_length=256)


class Password(Input):
    current_password: str | None = None
    new_password: str = Field(min_length=8, max_length=256)


class Preferences(Input):
    currency: str = Field(pattern="^[A-Z]{3}$")
    travel_type: str
    accommodation_preference: str
    food_preference: str
    transport_preference: str
    accessibility_needs: str
    interests: list[str] = Field(max_length=30)
    email_notifications: bool
    weather_alerts: bool


class Profile(Input):
    display_name: str | None = Field(None, min_length=2, max_length=80, pattern=r"\S")
    home_city: str | None = Field(None, max_length=100)
    bio: str | None = Field(None, max_length=1000)
    preferences: Preferences | None = None


def valid(password, stored):
    if not stored:
        return False
    try:
        if stored.startswith("$argon2id$"):
            return hasher.verify(stored, password)
        salt, digest = stored.split(":")
        return hmac.compare_digest(
            hashlib.scrypt(
                password.encode(), salt=salt.encode(), n=16384, r=8, p=1, dklen=64
            ),
            bytes.fromhex(digest),
        )
    except (VerificationError, InvalidHashError, ValueError):
        return False


def public(u):
    data = api(u)
    return {
        **{
            k: data[k]
            for k in (
                "id",
                "uid",
                "email",
                "displayName",
                "roleName",
                "homeCity",
                "bio",
                "avatarUrl",
                "preferences",
                "isActive",
            )
        },
        **(
            {
                "canAdmin": u["role_name"] == "admin"
                and bool({"admin:access", "*"} & u["grants"])
            }
            if "grants" in u
            else {}
        ),
        "hasPassword": bool(u["password_hash"]),
        "authProvider": "password" if u["uid"].startswith("local:") else "google",
    }


def issue(response, u):
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "sub": u["uid"],
            "ver": u["session_version"],
            "iat": now,
            "exp": now + timedelta(days=7),
            "iss": "voyanta",
            "aud": "voyanta-web",
            "jti": uuid.uuid4().hex,
        },
        secret,
        algorithm="HS256",
    )
    response.set_cookie(
        cookie, token, max_age=604800, httponly=True, secure=prod, samesite="lax"
    )


def grants(db, rid):
    p, rp = T["permissions"], T["role_permissions"]
    return set(db.scalars(select(p.c.name).join(rp).where(rp.c.role_id == rid)))


def firebase(db, token):
    project = getenv("VITE_FIREBASE_PROJECT_ID")
    if not project:
        raise HTTPException(401, "Google login is disabled.")
    try:
        claims = jwt.decode(
            token,
            firebase_keys.get_signing_key_from_jwt(token).key,
            algorithms=["RS256"],
            issuer="https://securetoken.google.com/" + project,
            audience=project,
            options={"require": ["sub", "exp", "iat"]},
        )
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid Google sign-in.")
    if (
        not claims.get("email_verified")
        or not claims.get("email")
        or claims.get("firebase", {}).get("sign_in_provider") != "google.com"
        or claims["sub"].startswith("local:")
    ):
        raise HTTPException(401, "Verified Google identity required.")
    uid = claims["sub"]
    if not db.scalar(select(users.c.id).where(users.c.uid == uid)):
        register_user(
            db,
            uid,
            claims["email"].lower(),
            claims.get("name") or claims["email"].split("@")[0],
            avatar_url=claims.get("picture", ""),
        )
    return uid


def optional(
    request: Request,
    db: DB,
    auth: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    token = auth.credentials if auth else request.cookies.get(cookie)
    if not token:
        return None
    version = None
    try:
        if auth and jwt.get_unverified_header(token).get("alg") == "RS256":
            uid = firebase(db, token)
        else:
            claims = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                issuer="voyanta",
                audience="voyanta-web",
                options={"require": ["sub", "ver", "exp", "iat"]},
            )
            uid, version = claims["sub"], claims["ver"]
    except jwt.PyJWTError:
        return None
    u = (
        db.execute(select(users).where(users.c.uid == uid, users.c.is_active))
        .mappings()
        .first()
    )
    if not u or (version is not None and version != u["session_version"]):
        return None
    name = db.scalar(select(roles.c.name).where(roles.c.id == u["role_id"]))
    if name:
        return dict(u, role_name=name, grants=grants(db, u["role_id"]))


OptionalUser = Annotated[dict | None, Depends(optional)]


def require(u: OptionalUser):
    if not u:
        raise HTTPException(401, "Please sign in to continue.")
    return u


User = Annotated[dict, Depends(require)]


def check(user, name):
    if not {"*", name} & user["grants"]:
        raise HTTPException(403, "Permission denied.")


def allow(permission):
    def dependency(u: User):
        check(u, permission)
        return u

    return Depends(dependency)


def register_user(db, uid, email, name, **values):
    rid = db.scalar(select(roles.c.id).where(roles.c.name == "user"))
    u = create(
        db,
        users,
        uid=uid,
        email=email,
        display_name=name.strip(),
        role_id=rid,
        role_name="user",
        **values,
    )
    notify(
        db,
        u["id"],
        "Welcome to VOYANTA AI",
        "Your account is ready. Explore destinations or plan a trip.",
        link="/planner",
    )
    audit(db, u, "user.register", "user", u["id"])
    return u


@router.post("/auth/register", status_code=201)
def register(body: Register, response: Response, db: DB):
    email = body.email.lower()
    if db.scalar(select(users.c.id).where(func.lower(users.c.email) == email)):
        raise HTTPException(409, "Email already registered.")
    u = register_user(
        db,
        "local:" + str(uuid.uuid4()),
        email,
        body.display_name,
        home_city=body.home_city or "",
        password_hash=hasher.hash(body.password),
    )
    issue(response, u)
    return {"user": public(u)}


@router.post("/auth/login")
def login(body: Login, response: Response, db: DB):
    return password_login(body, response, db, administrator=False)


@router.post("/auth/admin-login")
def admin_login(body: Login, response: Response, db: DB):
    return password_login(body, response, db, administrator=True)


def require_admin(u: User):
    if u["role_name"] != "admin":
        raise HTTPException(403, "Administrator access required.")
    check(u, "admin:access")
    return u


def password_login(body, response, db, *, administrator):
    u = (
        db.execute(
            select(users)
            .where(func.lower(users.c.email) == body.email.lower())
            .with_for_update()
        )
        .mappings()
        .first()
    )
    if not u or not valid(body.password, u["password_hash"]):
        raise HTTPException(401, "Invalid email or password.")
    if not u["is_active"]:
        raise HTTPException(403, "Account disabled.")
    role_name = db.scalar(select(roles.c.name).where(roles.c.id == u["role_id"]))
    if not role_name:
        raise HTTPException(403, "Account role unavailable.")
    u = dict(u, role_name=role_name, grants=grants(db, u["role_id"]))
    if administrator:
        require_admin(u)
    if not u["password_hash"].startswith("$argon2id$") or hasher.check_needs_rehash(
        u["password_hash"]
    ):
        db.execute(
            update(users)
            .where(users.c.id == u["id"])
            .values(password_hash=hasher.hash(body.password))
        )
    issue(response, u)
    return {"user": public(u)}


@router.post("/auth/firebase-sync")
def sync(u: User):
    if u["uid"].startswith("local:"):
        raise HTTPException(403, "Google account required.")
    return {"user": public(u)}


@router.get("/auth/me")
def me(db: DB, u: OptionalUser):
    unread = (
        db.scalar(
            select(func.count())
            .select_from(alerts)
            .where(alerts.c.user_id == u["id"], ~alerts.c.is_read)
        )
        if u
        else 0
    )
    return {"user": public(u) if u else None, "unreadNotifications": unread}


@router.post("/auth/logout")
def logout(response: Response, db: DB, u: OptionalUser):
    if u:
        db.execute(
            update(users)
            .where(users.c.id == u["id"])
            .values(session_version=users.c.session_version + 1)
        )
    response.delete_cookie(cookie, httponly=True, secure=prod, samesite="lax")
    return {"ok": True}


@router.put("/profile")
def profile(body: Profile, db: DB, u: User):
    values = body.model_dump(exclude_none=True)
    if body.preferences:
        values["preferences"] = body.preferences.model_dump(by_alias=True)
    row = one(
        db,
        update(users)
        .where(users.c.id == u["id"])
        .values(**values, updated_at=func.now())
        .returning(users),
    )
    return {"user": public(row)}


def change_password(db, condition, password):
    account = db.execute(
        select(users.c.id, roles.c.name)
        .join(roles, roles.c.id == users.c.role_id)
        .where(condition, users.c.is_active)
        .with_for_update(of=users)
    ).one_or_none()
    if not account:
        raise HTTPException(400, "Expired or invalid request.")
    if account.name == "admin" and (len(password) < 15 or not password.strip()):
        raise HTTPException(
            400, "Administrator passwords require 15 to 256 characters."
        )
    stmt = (
        update(users)
        .where(users.c.id == account.id)
        .values(
            password_hash=hasher.hash(password),
            reset_digest=None,
            reset_expiry=None,
            session_version=users.c.session_version + 1,
            updated_at=func.now(),
        )
        .returning(users)
    )
    row = db.execute(stmt).mappings().first()
    if not row:
        raise HTTPException(400, "Expired or invalid request.")
    audit(db, row, "user.password_updated", "user", row["id"])
    return row


@router.post("/profile/password")
def password(body: Password, db: DB, u: User, response: Response):
    if u["password_hash"] and not valid(
        body.current_password or "", u["password_hash"]
    ):
        raise HTTPException(400, "Incorrect current password.")
    issue(
        response,
        change_password(
            db,
            (users.c.id == u["id"]) & (users.c.session_version == u["session_version"]),
            body.new_password,
        ),
    )
    return {"ok": True}


def code_digest(email, purpose, code):
    return hmac.digest(
        secret.encode(), f"voyanta-code|{purpose}|{email}|{code}".encode(), "sha256"
    ).hex()


def issue_code(db, email, purpose, version):
    if purpose != "reset":
        raise ValueError("Only password recovery supports codes")
    codes = T["email_codes"]
    code = f"{secrets.randbelow(1000000):06d}"
    now = datetime.now(UTC)
    db.execute(delete(codes).where(codes.c.sent_at < now - timedelta(minutes=10)))
    values = {
        "digest": code_digest(email, purpose, code),
        "sent_at": now,
        "attempts": 0,
        "version": version,
    }
    sent = db.scalar(
        insert(codes)
        .values(email=email, purpose=purpose, **values)
        .on_conflict_do_update(
            index_elements=[codes.c.email, codes.c.purpose],
            set_=values,
            where=codes.c.sent_at <= now - timedelta(seconds=60),
        )
        .returning(codes.c.email)
    )
    if sent:
        send_code(email, purpose, code)


def consume(db, email, purpose, code, version=None):
    codes = T["email_codes"]
    match = (codes.c.email == email) & (codes.c.purpose == purpose)
    row = db.execute(select(codes).where(match).with_for_update()).mappings().first()
    if (
        not row
        or row["attempts"] >= 5
        or row["sent_at"] <= datetime.now(UTC) - timedelta(minutes=10)
        or row["version"] != version
    ):
        return False
    if not hmac.compare_digest(row["digest"], code_digest(email, purpose, code)):
        db.execute(update(codes).where(match).values(attempts=codes.c.attempts + 1))
        return False
    db.execute(delete(codes).where(match))
    return True


def invalid_code():
    # Return normally so the failed attempt is committed by the request transaction.
    return JSONResponse(
        {"error": "Invalid or expired code. Request a new one after five attempts."},
        status_code=400,
    )


@router.post("/auth/forgot")
def forgot(body: Email, db: DB):
    if not mail_configured():
        raise HTTPException(
            503, "Email delivery is not configured. Contact the site administrator."
        )
    email = body.email.lower()
    version = db.scalar(
        select(users.c.session_version).where(
            func.lower(users.c.email) == email,
            users.c.is_active,
            users.c.password_hash.is_not(None),
        )
    )
    if version is not None:
        issue_code(db, email, "reset", version)
    return {
        "message": "If eligible, a code will be emailed. Wait 60 seconds before resending."
    }


@router.post("/auth/reset")
def reset(body: Reset, db: DB):
    email = body.email.lower()
    condition = (
        (func.lower(users.c.email) == email)
        & users.c.is_active
        & users.c.password_hash.is_not(None)
    )
    version = db.scalar(
        select(users.c.session_version).where(condition).with_for_update()
    )
    if version is None or not consume(db, email, "reset", body.code, version):
        return invalid_code()
    change_password(db, condition & (users.c.session_version == version), body.password)
    return {"message": "Password updated. Please sign in."}
