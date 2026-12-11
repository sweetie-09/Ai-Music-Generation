from __future__ import annotations

import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Query

from app.database.db import (
    get_connection,
    row_to_history_dict,
    row_to_track_dict,
    utc_now_iso,
)
from app.database.models import UserPreferencesUpdate
from app.services.auth_service import get_optional_user
from app.services.cache_service import get_cache_service

router = APIRouter(tags=["history-dashboard"])


@router.get("/api/music/history")
def get_history(
    limit: int = Query(default=50, ge=1, le=200),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    where_clause = "WHERE t.user_id = ?" if current_user else "WHERE t.user_id IS NULL"
    params = (current_user["id"], limit) if current_user else (limit,)

    with get_connection() as conn:
        rows = conn.execute(
            f"""
            SELECT
                h.*,
                t.title AS track_title,
                t.mood AS mood,
                t.genre AS genre,
                t.tempo AS tempo,
                t.instruments AS instruments,
                t.duration AS duration,
                t.generation_engine AS generation_engine,
                t.is_ai_audio AS is_ai_audio
            FROM generation_history h
            LEFT JOIN tracks t ON h.track_id = t.id
            {where_clause}
            ORDER BY h.created_at DESC
            LIMIT ?
            """,
            params,
        ).fetchall()
        items = [row_to_history_dict(r) for r in rows]

    return {
        "success": True,
        "message": f"Retrieved {len(items)} history entries",
        "data": {"history": items, "total": len(items)},
    }


@router.get("/api/dashboard")
def get_dashboard(
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    user_id = current_user["id"] if current_user else None
    cache = get_cache_service()
    cache_key = cache.build_key(cache.user_scope(user_id), "dashboard")
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    scope_sql = "user_id = ?" if user_id is not None else "user_id IS NULL"
    scope_params: tuple = (user_id,) if user_id is not None else ()

    with get_connection() as conn:
        agg_row = conn.execute(
            f"""
            SELECT
                COUNT(*) AS total_tracks,
                COALESCE(SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END), 0) AS total_favorites
            FROM tracks
            WHERE {scope_sql}
            """,
            scope_params,
        ).fetchone()
        total_tracks = int(agg_row["total_tracks"] or 0) if agg_row else 0
        total_favorites = int(agg_row["total_favorites"] or 0) if agg_row else 0

        recent_rows = conn.execute(
            f"SELECT * FROM tracks WHERE {scope_sql} ORDER BY created_at DESC LIMIT 6",
            scope_params,
        ).fetchall()
        fav_rows = conn.execute(
            f"SELECT * FROM tracks WHERE {scope_sql} AND is_favorite = 1 ORDER BY created_at DESC LIMIT 6",
            scope_params,
        ).fetchall()

        mood_breakdown_rows = conn.execute(
            f"SELECT mood, COUNT(*) AS count FROM tracks WHERE {scope_sql} GROUP BY mood ORDER BY count DESC",
            scope_params,
        ).fetchall()
        genre_breakdown_rows = conn.execute(
            f"SELECT genre, COUNT(*) AS count FROM tracks WHERE {scope_sql} GROUP BY genre ORDER BY count DESC",
            scope_params,
        ).fetchall()

    payload = {
        "success": True,
        "message": "Dashboard summary loaded",
        "data": {
            "stats": {
                "total_tracks": total_tracks,
                "total_favorites": total_favorites,
                "most_frequent_mood": mood_breakdown_rows[0]["mood"] if mood_breakdown_rows else None,
                "most_frequent_genre": genre_breakdown_rows[0]["genre"] if genre_breakdown_rows else None,
            },
            "recent_tracks": [row_to_track_dict(r) for r in recent_rows],
            "favorite_tracks": [row_to_track_dict(r) for r in fav_rows],
            "mood_breakdown": [dict(r) for r in mood_breakdown_rows],
            "genre_breakdown": [dict(r) for r in genre_breakdown_rows],
        },
    }
    cache.set(cache_key, payload, ttl=20.0)
    return payload


@router.get("/api/preferences")
def get_preferences(
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    user_id = current_user["id"] if current_user else None
    cache = get_cache_service()
    cache_key = cache.build_key(cache.user_scope(user_id), "preferences")
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    with get_connection() as conn:
        if user_id is not None:
            row = conn.execute(
                "SELECT * FROM user_account_preferences WHERE user_id = ?",
                (user_id,),
            ).fetchone()
        else:
            row = conn.execute("SELECT * FROM user_preferences WHERE id = 1").fetchone()

        if row is None:
            prefs = {
                "preferred_moods": ["Relaxed", "Dreamy"],
                "preferred_genres": ["Lo-Fi", "Ambient"],
                "preferred_instruments": ["Piano", "Synthesizer"],
                "preferred_tempo": 95,
                "updated_at": utc_now_iso(),
            }
        else:
            prefs = {
                "preferred_moods": json.loads(row["preferred_moods"] or "[]"),
                "preferred_genres": json.loads(row["preferred_genres"] or "[]"),
                "preferred_instruments": json.loads(row["preferred_instruments"] or "[]"),
                "preferred_tempo": int(row["preferred_tempo"]),
                "updated_at": row["updated_at"],
            }

    res = {
        "success": True,
        "message": "User preferences loaded",
        "data": {"preferences": prefs},
    }
    cache.set(cache_key, res, ttl=30.0)
    return res


@router.put("/api/preferences")
def update_preferences(
    payload: UserPreferencesUpdate,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    now_iso = utc_now_iso()
    with get_connection() as conn:
        if current_user is not None:
            conn.execute(
                """
                INSERT INTO user_account_preferences (
                    user_id, preferred_moods, preferred_genres,
                    preferred_instruments, preferred_tempo, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    preferred_moods = excluded.preferred_moods,
                    preferred_genres = excluded.preferred_genres,
                    preferred_instruments = excluded.preferred_instruments,
                    preferred_tempo = excluded.preferred_tempo,
                    updated_at = excluded.updated_at
                """,
                (
                    current_user["id"],
                    json.dumps(payload.preferred_moods),
                    json.dumps(payload.preferred_genres),
                    json.dumps(payload.preferred_instruments),
                    int(payload.preferred_tempo),
                    now_iso,
                ),
            )
        else:
            conn.execute(
                """
                UPDATE user_preferences
                SET preferred_moods = ?,
                    preferred_genres = ?,
                    preferred_instruments = ?,
                    preferred_tempo = ?,
                    updated_at = ?
                WHERE id = 1
                """,
                (
                    json.dumps(payload.preferred_moods),
                    json.dumps(payload.preferred_genres),
                    json.dumps(payload.preferred_instruments),
                    int(payload.preferred_tempo),
                    now_iso,
                ),
            )

    get_cache_service().invalidate_user(current_user["id"] if current_user else None)

    return {
        "success": True,
        "message": "Preferences saved",
        "data": {
            "preferences": {
                **payload.model_dump(),
                "updated_at": now_iso,
            }
        },
    }
