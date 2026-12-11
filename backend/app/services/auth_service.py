from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import httpx
from fastapi import Header, HTTPException

from app.config import get_settings
from app.database.db import get_connection, utc_now_iso
from app.services.cache_service import get_cache_service

_PBKDF2_ITERS = 120_000
_SESSION_TTL_DAYS = 30


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERS
    )
    return f"pbkdf2_sha256${_PBKDF2_ITERS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            int(iters_str),
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def serialize_user(row: Any) -> Dict[str, Any]:
    keys = row.keys() if hasattr(row, "keys") else []
    role = str(row["role"]) if "role" in keys and row["role"] else "user"
    return {
        "id": int(row["id"]),
        "username": row["username"],
        "avatar_url": row["avatar_url"] or "",
        "email": row["email"] if "email" in keys else "",
        "firebase_uid": row["firebase_uid"] if "firebase_uid" in keys else None,
        "auth_provider": row["auth_provider"] if "auth_provider" in keys else "local",
        "role": role,
        "is_admin": role == "admin",
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _resolve_initial_role(username: str, email: str, user_count: int) -> str:
    settings = get_settings()
    if user_count == 0:
        return "admin"
    if username.strip().lower() in settings.admin_usernames:
        return "admin"
    if email.strip().lower() in settings.admin_emails:
        return "admin"
    return "user"


def invalidate_session_cache(token: Optional[str] = None, user_id: Optional[int] = None) -> None:
    cache = get_cache_service()
    if token:
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:24]
        cache.invalidate_prefix(f"auth:token:{digest}")
    if user_id is not None:
        cache.invalidate_user(user_id)
        cache.invalidate_prefix("auth:token:")


def create_session(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=_SESSION_TTL_DAYS)
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (token, user_id, now.isoformat(), expires.isoformat()),
        )
    return token


def register_user(username: str, password: str) -> Dict[str, Any]:
    now_iso = utc_now_iso()
    pw_hash = hash_password(password)

    with get_connection() as conn:
        existing = conn.execute(
            "SELECT id FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()
        if existing is not None:
            raise HTTPException(status_code=409, detail="Username is already taken")

        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        role = _resolve_initial_role(username, "", user_count)
        cur = conn.execute(
            """
            INSERT INTO users (username, password_hash, avatar_url, role, created_at, updated_at)
            VALUES (?, ?, '', ?, ?, ?)
            """,
            (username, pw_hash, role, now_iso, now_iso),
        )
        user_id = int(cur.lastrowid)

        # If this is the very first registered account, assign any legacy unowned tracks to it
        if user_count == 0:
            conn.execute(
                "UPDATE tracks SET user_id = ? WHERE user_id IS NULL",
                (user_id,),
            )

        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        user = serialize_user(row)

    token = create_session(user["id"])
    return {"user": user, "token": token}


def login_user(username: str, password: str) -> Dict[str, Any]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()
        if row is None or not verify_password(password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid username or password")
        user = serialize_user(row)

    token = create_session(user["id"])
    return {"user": user, "token": token}


def verify_firebase_id_token(id_token: str) -> Dict[str, Any]:
    """Verify a Firebase ID token against Google Identity Toolkit."""
    settings = get_settings()
    if not settings.firebase_web_api_key:
        raise HTTPException(
            status_code=503, detail="Firebase authentication is not configured on backend."
        )

    url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={settings.firebase_web_api_key}"
    try:
        resp = httpx.post(url, json={"idToken": id_token}, timeout=15.0)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to verify Firebase session with Google: {exc}",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired Firebase session.")

    users = resp.json().get("users") or []
    if not users or not users[0].get("localId"):
        raise HTTPException(status_code=401, detail="Firebase account could not be verified.")

    info = users[0]
    providers = info.get("providerUserInfo") or []
    provider_id = providers[0].get("providerId", "firebase") if providers else "firebase"
    return {
        "uid": str(info["localId"]),
        "email": str(info.get("email") or ""),
        "display_name": str(info.get("displayName") or ""),
        "photo_url": str(info.get("photoUrl") or ""),
        "provider_id": str(provider_id),
    }


def _derive_unique_username(
    conn: Any,
    preferred_name: str,
    email: str,
    firebase_uid: str,
) -> str:
    raw = (preferred_name or email.split("@", 1)[0] or "creator").strip()
    cleaned = re.sub(r"[^A-Za-z0-9_.\- ]+", "", raw).strip()[:24]
    if len(cleaned) < 3:
        cleaned = f"creator_{firebase_uid[:6]}"

    candidate = cleaned
    suffix_idx = 0
    while conn.execute(
        "SELECT 1 FROM users WHERE username = ? COLLATE NOCASE", (candidate,)
    ).fetchone():
        suffix_idx += 1
        tag = f"_{firebase_uid[:4]}" if suffix_idx == 1 else f"_{suffix_idx}"
        candidate = f"{cleaned[: max(3, 32 - len(tag))]}{tag}"
    return candidate


def login_or_register_firebase_user(
    id_token: str,
    display_name: Optional[str] = None,
    photo_url: Optional[str] = None,
) -> Dict[str, Any]:
    verified = verify_firebase_id_token(id_token)
    fb_uid = verified["uid"]
    email = verified["email"]
    resolved_name = (display_name or verified["display_name"] or "").strip()
    resolved_photo = (photo_url or verified["photo_url"] or "").strip()
    provider_id = verified["provider_id"]
    now_iso = utc_now_iso()

    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE firebase_uid = ?", (fb_uid,)
        ).fetchone()

        if row is not None:
            next_avatar = row["avatar_url"] or resolved_photo
            next_email = email or (row["email"] if "email" in row.keys() else "")
            conn.execute(
                """
                UPDATE users
                SET email = ?, auth_provider = ?, avatar_url = ?, updated_at = ?
                WHERE id = ?
                """,
                (next_email, provider_id, next_avatar, now_iso, row["id"]),
            )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
        else:
            user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            username = _derive_unique_username(conn, resolved_name, email, fb_uid)
            role = _resolve_initial_role(username, email, user_count)
            # Placeholder unusable password hash for Firebase-managed users
            pw_hash = f"firebase_managed${secrets.token_hex(16)}"
            cur = conn.execute(
                """
                INSERT INTO users (
                    username, password_hash, avatar_url, firebase_uid, email, auth_provider, role, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    username,
                    pw_hash,
                    resolved_photo,
                    fb_uid,
                    email,
                    provider_id,
                    role,
                    now_iso,
                    now_iso,
                ),
            )
            user_id = int(cur.lastrowid)
            if user_count == 0:
                conn.execute(
                    "UPDATE tracks SET user_id = ? WHERE user_id IS NULL",
                    (user_id,),
                )
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

        user = serialize_user(row)

    token = create_session(user["id"])
    return {"user": user, "token": token}


def get_user_by_token(token: str) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    cache = get_cache_service()
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:24]
    cache_key = f"auth:token:{digest}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT u.*, s.expires_at
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        if row is None:
            return None
        try:
            exp = datetime.fromisoformat(row["expires_at"])
            if exp < datetime.now(timezone.utc):
                conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
                return None
        except Exception:
            pass
        user = serialize_user(row)
        cache.set(cache_key, user, ttl=15.0)
        return user


def extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def get_optional_user(
    authorization: Optional[str] = Header(default=None),
) -> Optional[Dict[str, Any]]:
    token = extract_bearer_token(authorization)
    if not token:
        return None
    return get_user_by_token(token)


def require_user(
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    token = extract_bearer_token(authorization)
    user = get_user_by_token(token) if token else None
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user


def require_admin(
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user = require_user(authorization=authorization)
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=403,
            detail="Administrator privileges required to access system monitoring",
        )
    return user
