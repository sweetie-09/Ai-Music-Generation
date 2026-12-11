from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.database.db import fetch_track_by_id, get_connection
from app.database.models import GenerateMusicRequest
from app.services.auth_service import get_optional_user
from app.services.job_queue import get_job_queue

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


class AsyncStudioProcessRequest(BaseModel):
    operation: str = Field(..., pattern="^(trim|merge|extend|mix|remix)$")
    params: Dict[str, Any] = Field(default_factory=dict)


def _assert_job_access(job: Dict[str, Any], current_user: Optional[Dict[str, Any]]) -> None:
    owner_id = job.get("user_id")
    if owner_id is not None:
        if current_user is None or int(current_user["id"]) != int(owner_id):
            if not (current_user and current_user.get("role") == "admin"):
                raise HTTPException(status_code=403, detail="Not authorized to access this job")


@router.post("/music/generate", status_code=202)
def enqueue_music_generation(
    payload: GenerateMusicRequest,
    x_idempotency_key: Optional[str] = Header(default=None),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    user_id = int(current_user["id"]) if current_user else None
    try:
        job, deduplicated = get_job_queue().submit(
            "music_generation",
            payload.model_dump(),
            user_id=user_id,
            idempotency_key=x_idempotency_key,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    return {
        "success": True,
        "message": (
            "Returned existing active music generation job"
            if deduplicated
            else "Music generation queued for background execution"
        ),
        "data": {"job": job, "deduplicated": deduplicated},
    }


@router.post("/studio/separate/{track_id}", status_code=202)
def enqueue_stem_separation(
    track_id: int,
    mode: str = Query(default="stems", pattern="^(stems|vocals_instrumental)$"),
    engine: str = Query(default="auto", pattern="^(auto|fast)$"),
    x_idempotency_key: Optional[str] = Header(default=None),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    if current_user and track.get("user_id") is not None and track["user_id"] != current_user["id"]:
        raise HTTPException(status_code=403, detail="Not authorized to separate stems for this track")

    user_id = int(current_user["id"]) if current_user else track.get("user_id")
    try:
        job, deduplicated = get_job_queue().submit(
            "stem_separation",
            {"track_id": track_id, "mode": mode, "engine": engine},
            user_id=user_id,
            idempotency_key=x_idempotency_key,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    return {
        "success": True,
        "message": (
            "Returned active stem separation job"
            if deduplicated
            else "Stem separation queued in compute pool"
        ),
        "data": {"job": job, "deduplicated": deduplicated},
    }


@router.post("/studio/process", status_code=202)
def enqueue_audio_processing(
    payload: AsyncStudioProcessRequest,
    x_idempotency_key: Optional[str] = Header(default=None),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    user_id = int(current_user["id"]) if current_user else None
    job_payload = {"operation": payload.operation, **payload.params}
    try:
        job, deduplicated = get_job_queue().submit(
            "audio_processing",
            job_payload,
            user_id=user_id,
            idempotency_key=x_idempotency_key,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))

    return {
        "success": True,
        "message": f"Studio {payload.operation} job queued",
        "data": {"job": job, "deduplicated": deduplicated},
    }


@router.post("/music/{track_id}/cover/regenerate", status_code=202)
def enqueue_cover_regeneration(
    track_id: int,
    x_idempotency_key: Optional[str] = Header(default=None),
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

    user_id = int(current_user["id"]) if current_user else track.get("user_id")
    job, deduplicated = get_job_queue().submit(
        "cover_art",
        {"track_id": track_id, "nonce": uuid.uuid4().hex[:8]},
        user_id=user_id,
        idempotency_key=x_idempotency_key,
    )
    return {
        "success": True,
        "message": "Cover artwork job queued",
        "data": {"job": job, "deduplicated": deduplicated},
    }


@router.get("")
def list_user_jobs(
    status: Optional[str] = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    user_id = int(current_user["id"]) if current_user else None
    jobs = get_job_queue().list_jobs(user_id=user_id, status=status, limit=limit)
    return {
        "success": True,
        "message": f"Retrieved {len(jobs)} jobs",
        "data": {"jobs": jobs},
    }


@router.get("/{job_id}")
def get_job_status(
    job_id: str,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    job = get_job_queue().get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    _assert_job_access(job, current_user)
    return {"success": True, "data": {"job": job}}


@router.get("/{job_id}/stream")
async def stream_job_progress(
    job_id: str,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> StreamingResponse:
    """Real-time Server-Sent Events stream for background AI task progress & completion."""
    queue_mgr = get_job_queue()
    initial = queue_mgr.get_job(job_id)
    if initial is None:
        raise HTTPException(status_code=404, detail="Job not found")
    _assert_job_access(initial, current_user)

    async def event_generator():
        last_seq = 0
        yield f"data: {json.dumps(initial)}\n\n"
        if initial["status"] in ("completed", "failed", "cancelled"):
            return

        while True:
            events, last_seq = await asyncio.to_thread(
                queue_mgr.wait_for_events,
                last_seq,
                None,
                job_id,
                10.0,
            )
            if events:
                for ev in events:
                    yield f"data: {json.dumps(ev)}\n\n"
                    if ev.get("status") in ("completed", "failed", "cancelled"):
                        return
            else:
                # Poll DB in case job finished across another worker/event window
                latest = queue_mgr.get_job(job_id)
                if latest and latest["status"] in ("completed", "failed", "cancelled"):
                    yield f"data: {json.dumps(latest)}\n\n"
                    return
                yield ": keepalive\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
