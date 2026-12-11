from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.config import get_settings
from app.database.db import fetch_track_by_id
from app.services.auth_service import get_optional_user
from app.services.cache_service import get_cache_service
from app.services.groq_service import GroqMusicPlanner
from app.services.studio_service import extract_waveform_peaks, get_studio_service
from app.utils.audio_utils import get_audio_media_type

router = APIRouter(prefix="/api/studio", tags=["studio"])
_planner = GroqMusicPlanner()


class TrimRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    start_ms: int = Field(..., ge=0)
    end_ms: int = Field(..., ge=100)
    save_as_track: bool = True
    title: Optional[str] = None


class MergeRequest(BaseModel):
    track_ids: List[int] = Field(..., min_length=2)
    crossfade_ms: int = Field(default=500, ge=0, le=5000)
    save_as_track: bool = True
    title: Optional[str] = None


class ExtendRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    extra_seconds: int = Field(default=15, ge=5, le=90)
    extend_mode: str = Field(default="ai_continuation")
    fade_out_sec: float = Field(default=1.5, ge=0.0, le=5.0)
    save_as_track: bool = True
    title: Optional[str] = None


class MixClipItem(BaseModel):
    track_id: int = Field(..., ge=1)
    stem_name: Optional[str] = None
    source_filename: Optional[str] = None
    start_ms: int = Field(default=0, ge=0)
    trim_start_ms: int = Field(default=0, ge=0)
    trim_end_ms: Optional[int] = None
    volume: float = Field(default=1.0, ge=0.0, le=1.5)
    pan: float = Field(default=0.0, ge=-1.0, le=1.0)
    speed: float = Field(default=1.0, ge=0.5, le=1.5)
    transpose: float = Field(default=0.0, ge=-12.0, le=12.0)
    muted: bool = False
    solo: bool = False


class CutRangeRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    stem_name: Optional[str] = None
    source_filename: Optional[str] = None
    start_ms: int = Field(..., ge=0)
    end_ms: int = Field(..., ge=200)
    mode: str = Field(default="delete_selection", pattern="^(delete_selection|keep_selection)$")


class SplitClipRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    stem_name: Optional[str] = None
    source_filename: Optional[str] = None
    split_ms: int = Field(..., ge=200)


class MultitrackMixRequest(BaseModel):
    clips: List[MixClipItem] = Field(..., min_length=1)
    export_format: str = Field(default="wav", pattern="^(wav|mp3)$")
    save_as_track: bool = True
    title: Optional[str] = None


class StudioAICommandRequest(BaseModel):
    instruction: str = Field(..., min_length=2, max_length=600)
    stems: List[str] = Field(default_factory=list)
    duration_sec: float = Field(default=30.0, ge=1.0)


class EditSectionRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    start_ms: int = Field(..., ge=0)
    end_ms: int = Field(..., ge=500)
    edit_action: str = Field(default="replace")
    mood: Optional[str] = None
    genre: Optional[str] = None
    tempo: Optional[int] = Field(default=None, ge=45, le=200)
    instruments: Optional[List[str]] = None
    prompt: Optional[str] = None
    save_as_track: bool = True
    title: Optional[str] = None


class SpeechRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=1500)
    voice_id: str = Field(default="aria")
    rate_pct: int = Field(default=0, ge=-40, le=50)
    pitch_hz: int = Field(default=0, ge=-25, le=25)
    save_as_track: bool = True
    title: Optional[str] = None


class RemixRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    remix_style: str = Field(default="lofi_chill")
    intensity: str = Field(default="balanced")
    mood: Optional[str] = None
    genre: Optional[str] = None
    tempo: Optional[int] = Field(default=None, ge=55, le=180)
    instruments: Optional[List[str]] = None
    save_as_track: bool = True
    title: Optional[str] = None


@router.get("/waveform/{track_id}")
def get_track_waveform(track_id: int) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    path = Path(track["audio_path"])
    if not path.exists():
        raise HTTPException(status_code=404, detail="Audio file missing")
    wf = extract_waveform_peaks(path, num_bins=120)
    return {"success": True, "message": "Waveform extracted", "data": wf}


@router.post("/separate/{track_id}")
def separate_track_stems(
    track_id: int,
    mode: str = Query(default="stems", pattern="^(stems|vocals_instrumental)$"),
    engine: str = Query(default="auto", pattern="^(auto|fast)$"),
) -> Dict[str, Any]:
    track = fetch_track_by_id(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    try:
        res = get_studio_service().separate_stems(track, mode=mode, engine=engine)
        return {
            "success": True,
            "message": "Instrument stems separated",
            "data": res,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Stem separation failed: {exc}")


@router.get("/stem/{track_id}/{stem_name}")
def stream_stem(track_id: int, stem_name: str) -> FileResponse:
    try:
        path = get_studio_service().get_stem_file(track_id, stem_name)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Stem not found")
    return FileResponse(
        path=str(path),
        media_type="audio/wav",
        filename=path.name,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
        },
    )


@router.post("/trim")
def trim_track_endpoint(
    payload: TrimRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(payload.track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    try:
        res = get_studio_service().trim_track(
            track=track,
            start_ms=payload.start_ms,
            end_ms=payload.end_ms,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else track.get("user_id"),
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else track.get("user_id"))
        return {"success": True, "message": "Audio trimmed", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Trim failed: {exc}")


@router.post("/merge")
def merge_tracks_endpoint(
    payload: MergeRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    loaded = []
    for tid in payload.track_ids:
        t = fetch_track_by_id(tid)
        if t is None:
            raise HTTPException(status_code=404, detail=f"Track {tid} not found")
        loaded.append(t)
    try:
        res = get_studio_service().merge_tracks(
            tracks=loaded,
            crossfade_ms=payload.crossfade_ms,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else loaded[0].get("user_id"),
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else loaded[0].get("user_id"))
        return {"success": True, "message": "Tracks merged", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Merge failed: {exc}")


@router.post("/extend")
def extend_track_endpoint(
    payload: ExtendRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(payload.track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    try:
        res = get_studio_service().extend_track(
            track=track,
            extra_seconds=payload.extra_seconds,
            extend_mode=payload.extend_mode,
            fade_out_sec=payload.fade_out_sec,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else track.get("user_id"),
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else track.get("user_id"))
        return {"success": True, "message": "Music extended", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Extension failed: {exc}")


@router.post("/mix")
def render_mix_endpoint(
    payload: MultitrackMixRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    try:
        res = get_studio_service().render_multitrack_mix(
            clips=[c.model_dump() for c in payload.clips],
            export_format=payload.export_format,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else None,
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else None)
        return {"success": True, "message": "Studio mix rendered", "data": res}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Mix failed: {exc}")


@router.post("/cut-range")
def cut_range_endpoint(payload: CutRangeRequest) -> Dict[str, Any]:
    try:
        res = get_studio_service().cut_clip_range(
            track_id=payload.track_id,
            start_ms=payload.start_ms,
            end_ms=payload.end_ms,
            mode=payload.mode,
            stem_name=payload.stem_name,
            source_filename=payload.source_filename,
        )
        return {"success": True, "message": "Clip range updated", "data": res}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Cut range failed: {exc}")


@router.post("/split-clip")
def split_clip_endpoint(payload: SplitClipRequest) -> Dict[str, Any]:
    try:
        res = get_studio_service().split_clip_at_point(
            track_id=payload.track_id,
            split_ms=payload.split_ms,
            stem_name=payload.stem_name,
            source_filename=payload.source_filename,
        )
        return {"success": True, "message": "Clip split at playhead", "data": res}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Split clip failed: {exc}")


@router.get("/export/{filename}")
def download_studio_export(filename: str) -> FileResponse:
    settings = get_settings()
    safe_name = Path(filename).name
    path = settings.generated_music_dir / safe_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Exported audio file not found")
    return FileResponse(
        path=str(path),
        media_type=get_audio_media_type(path),
        filename=safe_name,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Content-Disposition": f'attachment; filename="{safe_name}"',
        },
    )


@router.post("/ai-command")
def interpret_studio_command(payload: StudioAICommandRequest) -> Dict[str, Any]:
    result = _planner.interpret_editing_command(
        instruction=payload.instruction,
        stems=payload.stems,
        duration_sec=payload.duration_sec,
    )
    return {
        "success": True,
        "message": result.get("summary", "Parsed studio command"),
        "data": result,
    }


@router.post("/edit-section")
def edit_section_endpoint(
    payload: EditSectionRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(payload.track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    try:
        res = get_studio_service().edit_section(
            track=track,
            start_ms=payload.start_ms,
            end_ms=payload.end_ms,
            edit_action=payload.edit_action,
            mood=payload.mood,
            genre=payload.genre,
            tempo=payload.tempo,
            instruments=payload.instruments,
            prompt=payload.prompt,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else track.get("user_id"),
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else track.get("user_id"))
        return {"success": True, "message": "Track section modified", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Section edit failed: {exc}")


@router.post("/speech")
async def generate_speech_endpoint(
    payload: SpeechRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    try:
        res = await get_studio_service().generate_speech(
            text=payload.text,
            voice_id=payload.voice_id,
            rate_pct=payload.rate_pct,
            pitch_hz=payload.pitch_hz,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else None,
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else None)
        return {"success": True, "message": "AI speech generated", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Speech generation failed: {exc}")


@router.post("/remix")
def remix_track_endpoint(
    payload: RemixRequest,
    current_user: Optional[Dict[str, Any]] = Depends(get_optional_user),
) -> Dict[str, Any]:
    track = fetch_track_by_id(payload.track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found")
    try:
        res = get_studio_service().remix_track(
            track=track,
            remix_style=payload.remix_style,
            intensity=payload.intensity,
            mood=payload.mood,
            genre=payload.genre,
            tempo=payload.tempo,
            instruments=payload.instruments,
            save_as_track=payload.save_as_track,
            title=payload.title,
            user_id=current_user["id"] if current_user else track.get("user_id"),
        )
        get_cache_service().invalidate_user(current_user["id"] if current_user else track.get("user_id"))
        return {"success": True, "message": "Track remix created", "data": res}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Remix failed: {exc}")
