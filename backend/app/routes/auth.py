from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import get_settings
from app.database.db import get_connection, utc_now_iso
from app.database.models import (
    AuthCredentialsRequest,
    FirebaseAuthRequest,
    ProfileUpdateRequest,
)
from app.services.auth_service import (
    extract_bearer_token,
    invalidate_session_cache,
    login_or_register_firebase_user,
    login_user,
    register_user,
    require_user,
    serialize_user,
)
from app.services.cover_art_service import detect_image_format

router = APIRouter(prefix="/api/auth", tags=["auth"])

_ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".jfif"}
_MIME_TO_EXT = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
_MAX_AVATAR_BYTES = 5 * 1024 * 1024


@router.post("/register")
def register(payload: AuthCredentialsRequest) -> Dict[str, Any]:
    data = register_user(payload.username, payload.password)
    return {
        "success": True,
        "message": "Account created successfully",
        "data": data,
    }


@router.post("/login")
def login(payload: AuthCredentialsRequest) -> Dict[str, Any]:
    data = login_user(payload.username, payload.password)
    return {
        "success": True,
        "message": "Logged in successfully",
        "data": data,
    }


@router.post("/firebase")
def firebase_login(payload: FirebaseAuthRequest) -> Dict[str, Any]:
    data = login_or_register_firebase_user(
        id_token=payload.id_token,
        display_name=payload.display_name,
        photo_url=payload.photo_url,
    )
    return {
        "success": True,
        "message": "Authenticated with Firebase",
        "data": data,
    }


@router.post("/logout")
def logout(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    token = extract_bearer_token(authorization)
    if token:
        with get_connection() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
        invalidate_session_cache(token=token)
    return {"success": True, "message": "Logged out"}


@router.get("/me")
def get_me(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    return {"success": True, "message": "Authenticated", "data": {"user": user}}


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdateRequest,
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    now_iso = utc_now_iso()
    new_username = payload.username if payload.username is not None else user["username"]
    new_avatar = payload.avatar_url if payload.avatar_url is not None else user["avatar_url"]

    with get_connection() as conn:
        if new_username.lower() != user["username"].lower():
            conflict = conn.execute(
                "SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?",
                (new_username, user["id"]),
            ).fetchone()
            if conflict is not None:
                raise HTTPException(status_code=409, detail="Username is already taken")

        conn.execute(
            """
            UPDATE users
            SET username = ?, avatar_url = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_username, new_avatar, now_iso, user["id"]),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()

    invalidate_session_cache(user_id=user["id"])
    return {
        "success": True,
        "message": "Profile updated",
        "data": {"user": serialize_user(row)},
    }


@router.post("/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    user: Dict[str, Any] = Depends(require_user),
) -> Dict[str, Any]:
    settings = get_settings()
    content = await file.read()
    if not content or len(content) > _MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Image must be non-empty and under 5 MB.",
        )

    detected = detect_image_format(content)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in _ALLOWED_IMAGE_EXTS:
        ext = (detected[0] if detected else "") or _MIME_TO_EXT.get(
            (file.content_type or "").lower(), ""
        )
    elif ext == ".jfif":
        ext = ".jpg"

    if ext not in _ALLOWED_IMAGE_EXTS or (detected is None and not (file.content_type or "").startswith("image/")):
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Please upload PNG, JPG, WEBP, or GIF.",
        )

    settings.avatars_dir.mkdir(parents=True, exist_ok=True)
    filename = f"avatar_{user['id']}_{uuid.uuid4().hex[:8]}{ext}"
    dest = settings.avatars_dir / filename
    dest.write_bytes(content)

    # Clean up prior local uploaded avatar file if any
    old_url = user.get("avatar_url") or ""
    if old_url.startswith("/api/auth/avatar/"):
        old_name = old_url.rsplit("/", 1)[-1]
        old_path = settings.avatars_dir / old_name
        if old_path.exists() and old_path.is_file():
            try:
                old_path.unlink()
            except OSError:
                pass

    avatar_url = f"/api/auth/avatar/{filename}"
    now_iso = utc_now_iso()
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET avatar_url = ?, updated_at = ? WHERE id = ?",
            (avatar_url, now_iso, user["id"]),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()

    invalidate_session_cache(user_id=user["id"])
    return {
        "success": True,
        "message": "Profile picture updated",
        "data": {"user": serialize_user(row)},
    }


@router.get("/avatar/{filename}")
def get_avatar(filename: str) -> FileResponse:
    settings = get_settings()
    safe_name = Path(filename).name
    path = settings.avatars_dir / safe_name
    if not path.exists() or not path.is_file():
        raise HTTPException(status_code=404, detail="Avatar not found")
    return FileResponse(
        path=str(path),
        headers={
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=3600",
        },
    )
