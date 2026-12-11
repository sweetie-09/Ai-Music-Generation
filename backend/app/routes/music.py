from __future__ import annotations

import json
import logging
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from app.database.db import (
    fetch_track_by_id,
    get_connection,
    row_to_track_dict,
    utc_now_iso,
)
from app.database.models import (
    FavoriteRequest,
    GenerateMusicRequest,
    RenameTrackRequest,
)
from app.services.audio_generation import AudioGenerationService
from app.services.auth_service import get_optional_user
from app.services.cache_service import get_cache_service
from app.services.cover_art_service import (
    detect_image_format,
    get_cover_art_service,
    get_cover_media_type,
)
from app.services.groq_service import GroqMusicPlanner
from app.services.job_queue import get_job_queue
from app.services.recommendation_service import get_recommendation_service
from app.utils.audio_utils import get_audio_media_type

_MAX_COVER_BYTES = 8 * 1024 * 1024

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/music", tags=["music"])

_planner = GroqMusicPlanner()
_audio_service = AudioGenerationService()


@router.post("/generate")
def generate_music(
    payload: GenerateMusicRequest,
    background_tasks: BackgroundTasks,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    """
    Full AI music generation pipeline:
    1. Interpret user inputs & natural language prompt via Groq LLM.
    2. Generate instrumental audio (HuggingFace MusicGen or Algorithmic MIDI fallback).
    3. Persist track & generation history in SQLite3.
    4. Compute embedding once and index into FAISS & ChromaDB.
    5. Return track metadata, composition plan, and similar recommendations.
    """
    now_iso = utc_now_iso()
    raw_params = payload.model_dump()

    try:
        # Step 1: Groq structured composition planning
        plan = _planner.plan_composition(
            mood=payload.mood,
            genre=payload.genre,
            tempo=payload.tempo,
            instruments=payload.instruments,
            duration=payload.duration,
            prompt=payload.prompt,
            interpret_from_prompt=payload.interpret_from_prompt,
        )

        # Step 2: Audio generation
        audio_info = _audio_service.generate_audio(plan)

        # Step 3: Persist to SQLite3
        user_id = current_user["id"] if current_user else None
        with get_connection() as conn:
            cur = conn.execute(
                """
                INSERT INTO tracks (
                    user_id, title, mood, genre, tempo, instruments, duration,
                    prompt, structured_prompt, audio_path,
                    cover_path, cover_status, cover_source, cover_updated_at,
                    generation_engine, is_ai_audio, created_at, is_favorite
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'generating', 'ai', ?, ?, ?, ?, 0)
                """,
                (
                    user_id,
                    plan["title"],
                    plan["mood"],
                    plan["genre"],
                    int(plan["tempo"]),
                    json.dumps(plan["instruments"]),
                    int(plan["duration"]),
                    payload.prompt.strip(),
                    json.dumps(plan),
                    audio_info["audio_path"],
                    now_iso,
                    audio_info["generation_engine"],
                    1 if audio_info["is_ai_audio"] else 0,
                    now_iso,
                ),
            )
            track_id = int(cur.lastrowid)

            conn.execute(
                """
                INSERT INTO generation_history (
                    track_id, generation_parameters, status, error_message, created_at
                ) VALUES (?, ?, 'completed', NULL, ?)
                """,
                (track_id, json.dumps(raw_params), now_iso),
            )

        track = fetch_track_by_id(track_id)
        if track is None:
            raise HTTPException(status_code=500, detail="Track persisted but could not be reloaded")

        # Step 4: Index vector embedding in FAISS + ChromaDB without cold-start stalls
        rec_service = get_recommendation_service()
        try:
            if rec_service.is_embedder_ready:
                rec_service.index_track(track)
                similar = rec_service.recommend_similar_to_track(
                    track_id, limit=4, include_explanation=False
                )
            else:
                rec_service.warmup_async()
                background_tasks.add_task(rec_service.index_track, track)
                similar = rec_service.quick_similar_by_metadata(track, limit=4)
        except Exception as rec_exc:
            logger.warning("Vector indexing/recommendation warning: %s", rec_exc)
            similar = []

        # Step 5: Generate unique cover artwork asynchronously via priority job queue
        q_mgr = get_job_queue()
        if q_mgr.is_running:
            q_mgr.submit("cover_art", {"track_id": track_id, "nonce": "init"}, user_id=user_id)
        else:
            background_tasks.add_task(
                get_cover_art_service().generate_and_save_cover, track_id
            )
        get_cache_service().invalidate_user(user_id)

        return {
            "success": True,
            "message": "Instrumental track generated successfully",
            "data": {
                "track": track,
                "composition_plan": plan,
                "engine_info": {
                    "generation_engine": audio_info["generation_engine"],
                    "is_ai_audio": audio_info["is_ai_audio"],
                    "engine_label": audio_info["engine_label"],
                    "fallback_reason": audio_info["fallback_reason"],
                },
                "recommendations": similar,
            },
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Music generation failed: %s", exc)
        with get_connection() as conn:
            conn.execute(
                """
                INSERT INTO generation_history (
                    track_id, generation_parameters, status, error_message, created_at
                ) VALUES (NULL, ?, 'failed', ?, ?)
                """,
                (json.dumps(raw_params), str(exc), now_iso),
            )
        raise HTTPException(status_code=500, detail=f"Music generation failed: {exc}")


@router.get("/library")
def get_library(
    search: Optional[str] = Query(default=None),
    mood: Optional[str] = Query(default=None),
    genre: Optional[str] = Query(default=None),
    favorites_only: bool = Query(default=False),
    sort: str = Query(default="newest", pattern="^(newest|oldest|title|tempo)$"),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    cache = get_cache_service()
    user_id = current_user["id"] if current_user is not None else None
    cache_key = cache.build_key(
        cache.user_scope(user_id),
        "library",
        {
            "search": (search or "").strip(),
            "mood": mood or "All",
            "genre": genre or "All",
            "favorites_only": favorites_only,
            "sort": sort,
        },
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    clauses: List[str] = []
    params: List[Any] = []

    if user_id is not None:
        clauses.append("user_id = ?")
        params.append(user_id)
    else:
        clauses.append("user_id IS NULL")

    if search and search.strip():
        q = f"%{search.strip()}%"
        clauses.append("(title LIKE ? OR prompt LIKE ? OR instruments LIKE ? OR mood LIKE ? OR genre LIKE ?)")
        params.extend([q, q, q, q, q])
    if mood and mood != "All":
        clauses.append("mood = ?")
        params.append(mood)
    if genre and genre != "All":
        clauses.append("genre = ?")
        params.append(genre)
    if favorites_only:
        clauses.append("is_favorite = 1")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    order_map = {
        "newest": "created_at DESC",
        "oldest": "created_at ASC",
        "title": "title COLLATE NOCASE ASC",
        "tempo": "tempo DESC",
    }
    order_sql = order_map.get(sort, "created_at DESC")

    with get_connection() as conn:
        rows = conn.execute(
            f"SELECT * FROM tracks {where_sql} ORDER BY {order_sql}",
            params,
        ).fetchall()
        tracks = [row_to_track_dict(r) for r in rows]

    res = {
        "success": True,
        "message": f"Retrieved {len(tracks)} tracks",
        "data": {"tracks": tracks, "total": len(tracks)},
    }
    cache.set(cache_key, res, ttl=20.0)
    return res


@router.post("/favorite")
def toggle_favorite(
    payload: FavoriteRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, user_id, is_favorite FROM tracks WHERE id = ?",
            (payload.track_id,),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Track not found")
        if current_user and row["user_id"] is not None and row["user_id"] != current_user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to modify this track")

        new_val = (
            (1 if payload.is_favorite else 0)
            if payload.is_favorite is not None
            else (0 if row["is_favorite"] else 1)
        )
        conn.execute(
            "UPDATE tracks SET is_favorite = ? WHERE id = ?",
            (new_val, payload.track_id),
        )

    updated = fetch_track_by_id(payload.track_id)
    get_cache_service().invalidate_user(updated.get("user_id") if updated else (current_user["id"] if current_user else None))
    return {
        "success": True,
        "message": "Favorite status updated",
        "data": {"track": updated},
    }


@router.patch("/{track_id}")
def rename_track(
    track_id: int,
    payload: RenameTrackRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to rename this track")

    with get_connection() as conn:
        conn.execute(
            "UPDATE tracks SET title = ? WHERE id = ?",
            (payload.title, track_id),
        )

    updated = fetch_track_by_id(track_id)
    get_cache_service().invalidate_user(updated.get("user_id") if updated else (current_user["id"] if current_user else None))
    if updated:
        try:
            get_recommendation_service().index_track(updated)
        except Exception as exc:
            logger.warning("Re-indexing renamed track failed: %s", exc)

    return {
        "success": True,
        "message": "Track renamed successfully",
        "data": {"track": updated},
    }


@router.delete("/{track_id}")
def delete_track(
    track_id: int,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to delete this track")

    audio_file = Path(track["audio_path"])
    if audio_file.exists():
        try:
            audio_file.unlink()
        except OSError as exc:
            logger.warning("Could not remove audio file %s: %s", audio_file, exc)

    cover_path_str = track.get("cover_path") or ""
    if cover_path_str:
        cover_file = Path(cover_path_str)
        if cover_file.exists() and cover_file.is_file():
            try:
                cover_file.unlink()
            except OSError as exc:
                logger.warning("Could not remove cover file %s: %s", cover_file, exc)

    with get_connection() as conn:
        conn.execute("DELETE FROM tracks WHERE id = ?", (track_id,))

    get_cache_service().invalidate_user(track.get("user_id"))

    try:
        get_recommendation_service().delete_track(track_id)
    except Exception as exc:
        logger.warning("Could not remove track %s from vector indices: %s", track_id, exc)

    return {
        "success": True,
        "message": "Track deleted successfully",
        "data": {"deleted_id": track_id},
    }


@router.get("/{track_id:int}")
def get_track_detail(
    track_id: int,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to access this track")
    return {"success": True, "data": {"track": track}}


@router.get("/{track_id}/cover")
def get_track_cover(track_id: int) -> FileResponse:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    cover_path_str = track.get("cover_path") or ""
    if not cover_path_str:
        raise HTTPException(status_code=404, detail="Cover artwork not ready yet")

    file_path = Path(cover_path_str)
    if not file_path.exists() or not file_path.is_file():
        raise HTTPException(status_code=404, detail="Cover artwork file missing")

    return FileResponse(
        path=str(file_path),
        media_type=get_cover_media_type(file_path),
        filename=file_path.name,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=31536000",
        },
    )


@router.post("/{track_id}/cover/regenerate")
def regenerate_track_cover(
    track_id: int,
    background_tasks: BackgroundTasks,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to update this track")

    with get_connection() as conn:
        conn.execute(
            "UPDATE tracks SET cover_status = 'generating' WHERE id = ?",
            (track_id,),
        )

    q_mgr = get_job_queue()
    nonce = uuid.uuid4().hex[:10]
    if q_mgr.is_running:
        q_mgr.submit(
            "cover_art",
            {"track_id": track_id, "nonce": nonce},
            user_id=current_user["id"] if current_user else track.get("user_id"),
        )
    else:
        background_tasks.add_task(
            get_cover_art_service().generate_and_save_cover,
            track_id,
            nonce,
        )
    updated = fetch_track_by_id(track_id)
    get_cache_service().invalidate_user(updated.get("user_id") if updated else None)
    return {
        "success": True,
        "message": "Artwork generation started",
        "data": {"track": updated},
    }


@router.post("/{track_id}/cover/upload")
async def upload_track_cover(
    track_id: int,
    file: UploadFile = File(...),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to update this track")

    content = await file.read()
    if not content or len(content) > _MAX_COVER_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Cover image must be non-empty and under 8 MB.",
        )

    detected = detect_image_format(content)
    if detected is None:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Please upload PNG, JPG, WEBP, or GIF.",
        )

    ext, _ = detected
    updated = get_cover_art_service().save_uploaded_cover(track_id, content, ext)
    if updated is None:
        raise HTTPException(status_code=500, detail="Could not save uploaded cover artwork")

    get_cache_service().invalidate_user(updated.get("user_id"))
    return {
        "success": True,
        "message": "Custom cover artwork uploaded",
        "data": {"track": updated},
    }


@router.get("/{track_id}/stream")
def stream_track(track_id: int) -> FileResponse:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    file_path = Path(track["audio_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing on disk")

    return FileResponse(
        path=str(file_path),
        media_type=get_audio_media_type(file_path),
        filename=file_path.name,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        },
    )


@router.get("/{track_id}/download")
def download_track(track_id: int) -> FileResponse:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")

    file_path = Path(track["audio_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing on disk")

    safe_title = "".join(
        c if c.isalnum() or c in (" ", "-", "_") else "_" for c in track["title"]
    ).strip() or f"track_{track_id}"
    download_name = f"{safe_title}{file_path.suffix}"

    return FileResponse(
        path=str(file_path),
        media_type=get_audio_media_type(file_path),
        filename=download_name,
        headers={"Content-Disposition": f'attachment; filename="{download_name}"'},
    )
