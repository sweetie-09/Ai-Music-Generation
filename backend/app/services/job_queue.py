from __future__ import annotations

import hashlib
import json
import logging
import queue
import random
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

import httpx

from app.config import get_settings
from app.database.db import fetch_track_by_id, get_connection, row_to_job_dict, utc_now_iso
from app.services.audio_generation import AudioGenerationService
from app.services.cache_service import get_cache_service
from app.services.cover_art_service import get_cover_art_service
from app.services.groq_service import GroqMusicPlanner
from app.services.recommendation_service import get_recommendation_service
from app.services.studio_service import get_studio_service

logger = logging.getLogger(__name__)

TASK_PRIORITY = {
    "audio_processing": 1,
    "music_generation": 2,
    "stem_separation": 3,
    "cover_art": 4,
}


class TransientJobError(RuntimeError):
    """Error class marking transient external/IO failures eligible for backoff retry."""


def _is_transient_error(exc: Exception) -> bool:
    if isinstance(exc, (TransientJobError, httpx.HTTPError, TimeoutError, ConnectionError)):
        return True
    msg = str(exc).lower()
    return any(
        token in msg
        for token in (
            "timeout",
            "timed out",
            "temporarily",
            "rate limit",
            "429",
            "502",
            "503",
            "504",
            "database is locked",
            "connection reset",
        )
    )


def _canonical_hash(data: Any) -> str:
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


@dataclass(order=True)
class _QueuedItem:
    priority: int
    seq: int
    job_id: str = field(compare=False)
    task_type: str = field(compare=False)
    payload: Dict[str, Any] = field(compare=False)
    user_id: Optional[int] = field(compare=False)


class AITaskQueueManager:
    """
    Priority-aware, idempotent background worker pool for heavy AI workloads:
    - music_generation (Groq + MusicGen/MIDI + vector indexing + async cover art)
    - stem_separation (Demucs/DSP guarded by concurrency semaphore)
    - cover_art (FLUX/Pollinations/AI Horde/procedural fallback)
    - audio_processing (trim, merge, extend, mix, edit_section, remix)
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.num_workers = settings.ai_queue_workers
        self.max_queue_size = settings.job_queue_max_size
        self.default_max_attempts = settings.job_max_attempts
        self._stem_semaphore = threading.BoundedSemaphore(settings.max_concurrent_stem_jobs)

        self._pq: queue.PriorityQueue[_QueuedItem] = queue.PriorityQueue()
        self._seq_counter = 0
        self._seq_lock = threading.Lock()
        self._state_lock = threading.RLock()
        self._workers: List[threading.Thread] = []
        self._started = False
        self._stop_event = threading.Event()

        self._active_jobs: Dict[str, Dict[str, Any]] = {}
        self._completed_count = 0
        self._failed_count = 0
        self._deduplicated_count = 0
        self._retry_count = 0
        self._total_duration_ms = 0.0
        self._events_cond = threading.Condition()
        self._recent_events: List[Dict[str, Any]] = []

        self._planner = GroqMusicPlanner()
        self._audio_service = AudioGenerationService()

    @property
    def is_running(self) -> bool:
        return self._started and not self._stop_event.is_set()

    def start(self) -> None:
        with self._state_lock:
            if self._started:
                return
            self._stop_event.clear()
            self._recover_interrupted_jobs()
            self._workers = []
            for idx in range(self.num_workers):
                t = threading.Thread(
                    target=self._worker_loop,
                    args=(f"{get_settings().instance_id}-w{idx + 1}",),
                    name=f"cadence-ai-worker-{idx + 1}",
                    daemon=True,
                )
                t.start()
                self._workers.append(t)
            self._started = True
            logger.info(
                "AI task queue started (%d workers, max_stem_concurrency=%d, queue_cap=%d).",
                self.num_workers,
                get_settings().max_concurrent_stem_jobs,
                self.max_queue_size,
            )

    def stop(self, timeout: float = 3.0) -> None:
        with self._state_lock:
            if not self._started:
                return
            self._stop_event.set()
            self._started = False
        with self._events_cond:
            self._events_cond.notify_all()
        for t in self._workers:
            t.join(timeout=timeout)
        self._workers.clear()

    def _recover_interrupted_jobs(self) -> None:
        now = utc_now_iso()
        with get_connection() as conn:
            conn.execute(
                """
                UPDATE background_jobs
                SET status = 'failed',
                    stage = 'Interrupted by server restart',
                    error_message = 'Job was interrupted during server shutdown or restart.',
                    completed_at = ?,
                    updated_at = ?
                WHERE status IN ('queued', 'running')
                """,
                (now, now),
            )

    def _next_seq(self) -> int:
        with self._seq_lock:
            self._seq_counter += 1
            return self._seq_counter

    def _emit_event(self, job: Dict[str, Any]) -> None:
        event = {
            "event_seq": self._next_seq(),
            "job_id": job["job_id"],
            "user_id": job.get("user_id"),
            "task_type": job.get("task_type"),
            "status": job.get("status"),
            "progress": job.get("progress", 0),
            "stage": job.get("stage", ""),
            "result": job.get("result"),
            "error_message": job.get("error_message"),
            "updated_at": job.get("updated_at"),
        }
        with self._events_cond:
            self._recent_events.append(event)
            if len(self._recent_events) > 500:
                self._recent_events = self._recent_events[-300:]
            self._events_cond.notify_all()

    def wait_for_events(
        self,
        since_seq: int = 0,
        user_id: Optional[int] = None,
        job_id: Optional[str] = None,
        timeout: float = 15.0,
    ) -> Tuple[List[Dict[str, Any]], int]:
        deadline = time.monotonic() + timeout
        with self._events_cond:
            while True:
                matched = [
                    ev
                    for ev in self._recent_events
                    if ev["event_seq"] > since_seq
                    and (job_id is None or ev["job_id"] == job_id)
                    and (user_id is None or ev["user_id"] == user_id)
                ]
                if matched:
                    return matched, matched[-1]["event_seq"]
                remaining = deadline - time.monotonic()
                if remaining <= 0 or self._stop_event.is_set():
                    latest_seq = (
                        self._recent_events[-1]["event_seq"]
                        if self._recent_events
                        else since_seq
                    )
                    return [], latest_seq
                self._events_cond.wait(timeout=min(remaining, 1.5))

    def _update_job(
        self,
        job_id: str,
        *,
        status: Optional[str] = None,
        progress: Optional[int] = None,
        stage: Optional[str] = None,
        result: Optional[Dict[str, Any]] = None,
        error_message: Optional[str] = None,
        attempts: Optional[int] = None,
        worker_id: Optional[str] = None,
        started_at: Optional[str] = None,
        completed_at: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        now = utc_now_iso()
        updates = ["updated_at = ?"]
        params: List[Any] = [now]

        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if progress is not None:
            updates.append("progress = ?")
            params.append(max(0, min(100, int(progress))))
        if stage is not None:
            updates.append("stage = ?")
            params.append(stage)
        if result is not None:
            updates.append("result_json = ?")
            params.append(json.dumps(result))
        if error_message is not None:
            updates.append("error_message = ?")
            params.append(error_message)
        if attempts is not None:
            updates.append("attempts = ?")
            params.append(int(attempts))
        if worker_id is not None:
            updates.append("worker_id = ?")
            params.append(worker_id)
        if started_at is not None:
            updates.append("started_at = ?")
            params.append(started_at)
        if completed_at is not None:
            updates.append("completed_at = ?")
            params.append(completed_at)

        params.append(job_id)
        with get_connection() as conn:
            conn.execute(
                f"UPDATE background_jobs SET {', '.join(updates)} WHERE job_id = ?",
                params,
            )
            row = conn.execute(
                "SELECT * FROM background_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            job = row_to_job_dict(row) if row else None

        if job is not None:
            with self._state_lock:
                if job["status"] in ("completed", "failed", "cancelled"):
                    self._active_jobs.pop(job_id, None)
                else:
                    self._active_jobs[job_id] = job
            self._emit_event(job)
        return job

    def submit(
        self,
        task_type: str,
        payload: Dict[str, Any],
        *,
        user_id: Optional[int] = None,
        idempotency_key: Optional[str] = None,
        priority: Optional[int] = None,
        max_attempts: Optional[int] = None,
    ) -> Tuple[Dict[str, Any], bool]:
        """
        Enqueue an AI/audio task idempotently.
        Returns `(job_dict, deduplicated)`.
        """
        if not self._started:
            self.start()

        base_priority = priority if priority is not None else TASK_PRIORITY.get(task_type, 3)
        qdepth = self._pq.qsize()
        if qdepth >= self.max_queue_size:
            raise RuntimeError("AI job queue is currently at capacity; please retry shortly.")

        # Dynamic priority adaptation: under heavy backlog, bump fast interactive audio tasks
        effective_priority = max(1, base_priority - (1 if qdepth > 20 and base_priority <= 2 else 0))

        explicit_key = bool(idempotency_key and idempotency_key.strip())
        if explicit_key:
            canon_key = f"{user_id if user_id is not None else 'anon'}:{task_type}:{idempotency_key.strip()}"
        else:
            canon_key = f"{user_id if user_id is not None else 'anon'}:{task_type}:{_canonical_hash(payload)}"

        now = utc_now_iso()
        attempts_limit = max_attempts if max_attempts is not None else self.default_max_attempts

        with get_connection() as conn:
            existing = conn.execute(
                "SELECT * FROM background_jobs WHERE idempotency_key = ?",
                (canon_key,),
            ).fetchone()
            if existing is not None:
                ex_job = row_to_job_dict(existing)
                if ex_job["status"] in ("queued", "running"):
                    with self._state_lock:
                        self._deduplicated_count += 1
                    return ex_job, True

                # If explicit client idempotency key matches a completed job, return cached result;
                # otherwise allow intentional fresh regeneration once prior job finished.
                if ex_job["status"] == "completed" and explicit_key:
                    with self._state_lock:
                        self._deduplicated_count += 1
                    return ex_job, True

                # Otherwise remove stale failed/old idempotency key so user can retry cleanly
                conn.execute("DELETE FROM background_jobs WHERE job_id = ?", (ex_job["job_id"],))

            job_id = f"job_{uuid.uuid4().hex[:14]}"
            conn.execute(
                """
                INSERT INTO background_jobs (
                    job_id, idempotency_key, user_id, task_type, priority,
                    status, progress, stage, payload_json, attempts, max_attempts,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'queued', 4, 'Queued in worker pipeline...', ?, 0, ?, ?, ?)
                """,
                (
                    job_id,
                    canon_key,
                    user_id,
                    task_type,
                    effective_priority,
                    json.dumps(payload),
                    attempts_limit,
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM background_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            job = row_to_job_dict(row)

        with self._state_lock:
            self._active_jobs[job_id] = job
        self._emit_event(job)

        self._pq.put(
            _QueuedItem(
                priority=effective_priority,
                seq=self._next_seq(),
                job_id=job_id,
                task_type=task_type,
                payload=payload,
                user_id=user_id,
            )
        )
        return job, False

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with get_connection() as conn:
            row = conn.execute(
                "SELECT * FROM background_jobs WHERE job_id = ?", (job_id,)
            ).fetchone()
            return row_to_job_dict(row) if row else None

    def list_jobs(
        self,
        *,
        user_id: Optional[int] = None,
        status: Optional[str] = None,
        limit: int = 40,
    ) -> List[Dict[str, Any]]:
        clauses: List[str] = []
        params: List[Any] = []
        if user_id is not None:
            clauses.append("user_id = ?")
            params.append(user_id)
        if status:
            clauses.append("status = ?")
            params.append(status)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with get_connection() as conn:
            rows = conn.execute(
                f"SELECT * FROM background_jobs {where_sql} ORDER BY created_at DESC LIMIT ?",
                params,
            ).fetchall()
            return [row_to_job_dict(r) for r in rows]

    def _worker_loop(self, worker_id: str) -> None:
        while not self._stop_event.is_set():
            try:
                item = self._pq.get(timeout=0.5)
            except queue.Empty:
                continue

            try:
                self._execute_item(item, worker_id)
            except Exception as exc:
                logger.exception("Unhandled AI worker exception for %s: %s", item.job_id, exc)
            finally:
                self._pq.task_done()

    def _execute_item(self, item: _QueuedItem, worker_id: str) -> None:
        job_id = item.job_id
        started_ts = time.perf_counter()
        self._update_job(
            job_id,
            status="running",
            progress=10,
            stage="Assigned to compute worker",
            worker_id=worker_id,
            started_at=utc_now_iso(),
        )

        last_exc: Optional[Exception] = None
        max_attempts = self.default_max_attempts
        job_row = self.get_job(job_id)
        if job_row:
            max_attempts = job_row.get("max_attempts", max_attempts)

        for attempt in range(1, max_attempts + 1):
            if self._stop_event.is_set():
                return
            try:
                self._update_job(job_id, attempts=attempt)
                result = self._dispatch_task(job_id, item.task_type, item.payload, item.user_id)
                elapsed_ms = (time.perf_counter() - started_ts) * 1000.0
                with self._state_lock:
                    self._completed_count += 1
                    self._total_duration_ms += elapsed_ms
                get_cache_service().invalidate_user(item.user_id)
                self._update_job(
                    job_id,
                    status="completed",
                    progress=100,
                    stage="Completed",
                    result=result,
                    completed_at=utc_now_iso(),
                )
                return
            except Exception as exc:
                last_exc = exc
                should_retry = _is_transient_error(exc) and attempt < max_attempts
                if should_retry:
                    with self._state_lock:
                        self._retry_count += 1
                    delay = min(12.0, 1.0 * (2 ** (attempt - 1)) + random.uniform(0.1, 0.5))
                    logger.warning(
                        "Job %s (%s) transient error on attempt %d/%d: %s (retrying in %.2fs)",
                        job_id,
                        item.task_type,
                        attempt,
                        max_attempts,
                        exc,
                        delay,
                    )
                    self._update_job(
                        job_id,
                        status="running",
                        stage=f"Transient issue; retrying ({attempt + 1}/{max_attempts})...",
                    )
                    time.sleep(delay)
                    continue
                break

        with self._state_lock:
            self._failed_count += 1
        err_msg = str(last_exc or "Unknown execution failure")
        logger.error("Job %s (%s) failed permanently: %s", job_id, item.task_type, err_msg)

        # Record failed generation in history cleanly without losing user session
        if item.task_type == "music_generation":
            try:
                with get_connection() as conn:
                    conn.execute(
                        """
                        INSERT INTO generation_history (
                            track_id, generation_parameters, status, error_message, created_at
                        ) VALUES (NULL, ?, 'failed', ?, ?)
                        """,
                        (json.dumps(item.payload), err_msg, utc_now_iso()),
                    )
            except Exception:
                pass

        self._update_job(
            job_id,
            status="failed",
            stage="Failed",
            error_message=err_msg,
            completed_at=utc_now_iso(),
        )

    def _dispatch_task(
        self,
        job_id: str,
        task_type: str,
        payload: Dict[str, Any],
        user_id: Optional[int],
    ) -> Dict[str, Any]:
        if task_type == "music_generation":
            return self._run_music_generation(job_id, payload, user_id)
        if task_type == "stem_separation":
            return self._run_stem_separation(job_id, payload)
        if task_type == "cover_art":
            return self._run_cover_art(job_id, payload, user_id)
        if task_type == "audio_processing":
            return self._run_audio_processing(job_id, payload, user_id)
        raise ValueError(f"Unsupported task_type: {task_type}")

    def _run_music_generation(
        self, job_id: str, payload: Dict[str, Any], user_id: Optional[int]
    ) -> Dict[str, Any]:
        now_iso = utc_now_iso()
        self._update_job(
            job_id, progress=20, stage="Composing musical structure & harmony via Groq AI..."
        )
        plan = self._planner.plan_composition(
            mood=payload.get("mood"),
            genre=payload.get("genre"),
            tempo=payload.get("tempo"),
            instruments=payload.get("instruments") or ["Piano", "Soft Drums", "Bass"],
            duration=int(payload.get("duration") or 30),
            prompt=str(payload.get("prompt") or ""),
            interpret_from_prompt=bool(payload.get("interpret_from_prompt", False)),
        )

        self._update_job(
            job_id, progress=55, stage="Synthesizing multi-instrument audio waveform..."
        )
        audio_info = self._audio_service.generate_audio(plan)

        self._update_job(
            job_id, progress=80, stage="Saving track & indexing semantic vectors..."
        )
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
                    str(payload.get("prompt") or "").strip(),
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
                (track_id, json.dumps(payload), now_iso),
            )

        track = fetch_track_by_id(track_id)
        if track is None:
            raise RuntimeError("Track persisted but could not be reloaded")

        rec_service = get_recommendation_service()
        try:
            if rec_service.is_embedder_ready:
                rec_service.index_track(track)
                similar = rec_service.recommend_similar_to_track(
                    track_id, limit=4, include_explanation=False
                )
            else:
                rec_service.warmup_async()
                rec_service.index_track(track)
                similar = rec_service.quick_similar_by_metadata(track, limit=4)
        except Exception as rec_exc:
            logger.warning("Vector indexing warning: %s", rec_exc)
            similar = []

        # Enqueue cover art generation cleanly as a separate prioritized task
        self.submit(
            "cover_art",
            {"track_id": track_id, "nonce": uuid.uuid4().hex[:8]},
            user_id=user_id,
        )

        return {
            "track": track,
            "composition_plan": plan,
            "engine_info": {
                "generation_engine": audio_info["generation_engine"],
                "is_ai_audio": audio_info["is_ai_audio"],
                "engine_label": audio_info["engine_label"],
                "fallback_reason": audio_info["fallback_reason"],
            },
            "recommendations": similar,
        }

    def _run_stem_separation(self, job_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        track_id = int(payload["track_id"])
        mode = str(payload.get("mode") or "stems")
        engine = str(payload.get("engine") or "auto")
        track = fetch_track_by_id(track_id)
        if track is None:
            raise ValueError(f"Track {track_id} not found")

        self._update_job(
            job_id, progress=18, stage="Waiting for heavy Demucs stem compute slot..."
        )
        with self._stem_semaphore:
            self._update_job(
                job_id, progress=45, stage="Separating audio into instrument stems..."
            )
            res = get_studio_service().separate_stems(track, mode=mode, engine=engine)
            self._update_job(job_id, progress=92, stage="Finalizing separated stem tracks...")
            return res

    def _run_cover_art(
        self, job_id: str, payload: Dict[str, Any], user_id: Optional[int]
    ) -> Dict[str, Any]:
        track_id = int(payload["track_id"])
        nonce = str(payload.get("nonce") or "")
        self._update_job(job_id, progress=35, stage="Rendering mood-matched cover artwork...")
        get_cover_art_service().generate_and_save_cover(track_id, variation_seed=nonce or None)
        updated = fetch_track_by_id(track_id)
        if updated:
            get_cache_service().invalidate_user(updated.get("user_id") or user_id)
        return {"track": updated}

    def _run_audio_processing(
        self, job_id: str, payload: Dict[str, Any], user_id: Optional[int]
    ) -> Dict[str, Any]:
        op = str(payload.get("operation") or "")
        studio = get_studio_service()
        self._update_job(job_id, progress=35, stage=f"Processing studio {op}...")

        if op == "trim":
            track = fetch_track_by_id(int(payload["track_id"]))
            if not track:
                raise ValueError("Track not found")
            return studio.trim_track(
                track=track,
                start_ms=int(payload["start_ms"]),
                end_ms=int(payload["end_ms"]),
                save_as_track=bool(payload.get("save_as_track", True)),
                title=payload.get("title"),
                user_id=user_id if user_id is not None else track.get("user_id"),
            )

        if op == "merge":
            loaded = []
            for tid in payload.get("track_ids") or []:
                t = fetch_track_by_id(int(tid))
                if not t:
                    raise ValueError(f"Track {tid} not found")
                loaded.append(t)
            return studio.merge_tracks(
                tracks=loaded,
                crossfade_ms=int(payload.get("crossfade_ms", 500)),
                save_as_track=bool(payload.get("save_as_track", True)),
                title=payload.get("title"),
                user_id=user_id if user_id is not None else loaded[0].get("user_id"),
            )

        if op == "extend":
            track = fetch_track_by_id(int(payload["track_id"]))
            if not track:
                raise ValueError("Track not found")
            return studio.extend_track(
                track=track,
                extra_seconds=int(payload.get("extra_seconds", 15)),
                extend_mode=str(payload.get("extend_mode", "ai_continuation")),
                fade_out_sec=float(payload.get("fade_out_sec", 1.5)),
                save_as_track=bool(payload.get("save_as_track", True)),
                title=payload.get("title"),
                user_id=user_id if user_id is not None else track.get("user_id"),
            )

        if op == "mix":
            return studio.render_multitrack_mix(
                clips=list(payload.get("clips") or []),
                export_format=str(payload.get("export_format", "wav")),
                save_as_track=bool(payload.get("save_as_track", True)),
                title=payload.get("title"),
                user_id=user_id,
            )

        if op == "remix":
            track = fetch_track_by_id(int(payload["track_id"]))
            if not track:
                raise ValueError("Track not found")
            return studio.remix_track(
                track=track,
                remix_style=str(payload.get("remix_style", "lofi_chill")),
                intensity=str(payload.get("intensity", "balanced")),
                mood=payload.get("mood"),
                genre=payload.get("genre"),
                tempo=payload.get("tempo"),
                instruments=payload.get("instruments"),
                save_as_track=bool(payload.get("save_as_track", True)),
                title=payload.get("title"),
                user_id=user_id if user_id is not None else track.get("user_id"),
            )

        raise ValueError(f"Unsupported audio processing operation: {op}")

    def stats(self) -> Dict[str, Any]:
        with self._state_lock:
            active_list = list(self._active_jobs.values())
            running = sum(1 for j in active_list if j["status"] == "running")
            queued = sum(1 for j in active_list if j["status"] == "queued")
            completed = self._completed_count
            failed = self._failed_count
            avg_ms = (
                round(self._total_duration_ms / completed, 2) if completed > 0 else 0.0
            )
            by_type: Dict[str, int] = {}
            for j in active_list:
                t = j.get("task_type", "unknown")
                by_type[t] = by_type.get(t, 0) + 1

        # Include persisted aggregate totals across restarts
        persisted_counts = {"completed": completed, "failed": failed}
        try:
            with get_connection() as conn:
                rows = conn.execute(
                    "SELECT status, COUNT(*) AS cnt FROM background_jobs GROUP BY status"
                ).fetchall()
                for r in rows:
                    if r["status"] == "completed":
                        persisted_counts["completed"] = int(r["cnt"])
                    elif r["status"] == "failed":
                        persisted_counts["failed"] = int(r["cnt"])
        except Exception:
            pass

        return {
            "running": self.is_running,
            "workers": self.num_workers,
            "queue_depth": queued,
            "active_jobs": running,
            "total_in_flight": len(active_list),
            "by_task_type": by_type,
            "completed_jobs_session": completed,
            "failed_jobs_session": failed,
            "completed_jobs_total": persisted_counts["completed"],
            "failed_jobs_total": persisted_counts["failed"],
            "retries_total": self._retry_count,
            "deduplicated_total": self._deduplicated_count,
            "avg_job_duration_ms": avg_ms,
        }


_JOB_QUEUE_LOCK = threading.Lock()
_JOB_QUEUE: Optional[AITaskQueueManager] = None


def get_job_queue() -> AITaskQueueManager:
    global _JOB_QUEUE
    if _JOB_QUEUE is None:
        with _JOB_QUEUE_LOCK:
            if _JOB_QUEUE is None:
                _JOB_QUEUE = AITaskQueueManager()
    return _JOB_QUEUE
