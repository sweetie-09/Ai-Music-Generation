from __future__ import annotations

import json
import logging
import queue
import random
import sqlite3
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional

from app.config import get_settings

logger = logging.getLogger(__name__)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SQLiteConnectionPool:
    """
    Thread-safe bounded SQLite connection pool configured for WAL concurrency.
    Applies connection-level PRAGMAs once at creation instead of every request
    and handles transient write-lock retries cleanly.
    """

    def __init__(
        self,
        db_path: Path,
        min_size: int = 2,
        max_size: int = 16,
        acquire_timeout: float = 15.0,
    ) -> None:
        self.db_path = Path(db_path).resolve()
        self.min_size = max(1, min_size)
        self.max_size = max(self.min_size, max_size)
        self.acquire_timeout = acquire_timeout

        self._lock = threading.Lock()
        self._semaphore = threading.BoundedSemaphore(self.max_size)
        self._idle: queue.LifoQueue[sqlite3.Connection] = queue.LifoQueue()
        self._created = 0
        self._in_use = 0
        self._checkouts = 0
        self._wait_events = 0
        self._total_wait_ms = 0.0
        self._lock_retries = 0
        self._wal_initialized = False

        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(self.min_size):
            conn = self._create_connection()
            self._idle.put(conn)

    def _create_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(
            str(self.db_path),
            timeout=30.0,
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA busy_timeout = 10000;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.execute("PRAGMA temp_store = MEMORY;")
        conn.execute("PRAGMA cache_size = -16000;")
        if not self._wal_initialized:
            conn.execute("PRAGMA journal_mode = WAL;")
            self._wal_initialized = True
        with self._lock:
            self._created += 1
        return conn

    def acquire(self) -> sqlite3.Connection:
        start = time.perf_counter()
        if not self._semaphore.acquire(timeout=self.acquire_timeout):
            raise TimeoutError("Database connection pool exhausted")

        wait_ms = (time.perf_counter() - start) * 1000.0
        if wait_ms > 2.0:
            with self._lock:
                self._wait_events += 1
                self._total_wait_ms += wait_ms

        conn: Optional[sqlite3.Connection] = None
        try:
            while not self._idle.empty():
                candidate = self._idle.get_nowait()
                try:
                    candidate.execute("SELECT 1")
                    conn = candidate
                    break
                except sqlite3.Error:
                    try:
                        candidate.close()
                    except sqlite3.Error:
                        pass
                    with self._lock:
                        self._created = max(0, self._created - 1)

            if conn is None:
                conn = self._create_connection()

            with self._lock:
                self._in_use += 1
                self._checkouts += 1
            return conn
        except Exception:
            self._semaphore.release()
            raise

    def release(self, conn: Optional[sqlite3.Connection], broken: bool = False) -> None:
        try:
            if conn is not None:
                if broken:
                    try:
                        conn.close()
                    except sqlite3.Error:
                        pass
                    with self._lock:
                        self._created = max(0, self._created - 1)
                else:
                    self._idle.put(conn)
        finally:
            with self._lock:
                self._in_use = max(0, self._in_use - 1)
            self._semaphore.release()

    def record_retry(self) -> None:
        with self._lock:
            self._lock_retries += 1

    def close_all(self) -> None:
        while not self._idle.empty():
            try:
                conn = self._idle.get_nowait()
                conn.close()
            except Exception:
                pass
        with self._lock:
            self._created = 0

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            avg_wait = (
                round(self._total_wait_ms / self._wait_events, 2)
                if self._wait_events > 0
                else 0.0
            )
            return {
                "db_path": str(self.db_path),
                "min_size": self.min_size,
                "max_size": self.max_size,
                "created_connections": self._created,
                "in_use": self._in_use,
                "idle": self._idle.qsize(),
                "total_checkouts": self._checkouts,
                "wait_events": self._wait_events,
                "avg_wait_ms": avg_wait,
                "lock_retries": self._lock_retries,
            }


_POOL_LOCK = threading.Lock()
_POOL: Optional[SQLiteConnectionPool] = None


def get_pool() -> SQLiteConnectionPool:
    global _POOL
    settings = get_settings()
    resolved = Path(settings.database_path).resolve()
    if _POOL is not None and _POOL.db_path == resolved:
        return _POOL

    with _POOL_LOCK:
        if _POOL is None or _POOL.db_path != resolved:
            if _POOL is not None:
                _POOL.close_all()
            _POOL = SQLiteConnectionPool(
                db_path=resolved,
                min_size=settings.db_pool_min,
                max_size=settings.db_pool_max,
            )
    return _POOL


def reset_pool() -> None:
    global _POOL
    with _POOL_LOCK:
        if _POOL is not None:
            _POOL.close_all()
            _POOL = None


@contextmanager
def get_connection(retries: int = 3) -> Generator[sqlite3.Connection, None, None]:
    """
    Borrow a pooled WAL connection with automatic transaction commit/rollback
    and exponential backoff if SQLite reports transient busy/locked status.
    """
    pool = get_pool()
    last_exc: Optional[Exception] = None

    for attempt in range(retries):
        conn = pool.acquire()
        broken = False
        try:
            yield conn
            conn.commit()
            return
        except sqlite3.OperationalError as exc:
            broken = True
            try:
                conn.rollback()
            except sqlite3.Error:
                pass
            if "locked" in str(exc).lower() or "busy" in str(exc).lower():
                last_exc = exc
                pool.record_retry()
                if attempt < retries - 1:
                    time.sleep(0.05 * (2**attempt) + random.uniform(0.0, 0.04))
                    continue
            raise
        except Exception:
            try:
                conn.rollback()
            except sqlite3.Error:
                broken = True
            raise
        finally:
            pool.release(conn, broken=broken)

    if last_exc is not None:
        raise last_exc


def init_db() -> None:
    """Create SQLite3 schema, composite performance indexes, and default settings."""
    settings = get_settings()
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS tracks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                mood TEXT NOT NULL,
                genre TEXT NOT NULL,
                tempo INTEGER NOT NULL,
                instruments TEXT NOT NULL,
                duration INTEGER NOT NULL,
                prompt TEXT NOT NULL DEFAULT '',
                structured_prompt TEXT NOT NULL DEFAULT '{}',
                audio_path TEXT NOT NULL,
                generation_engine TEXT NOT NULL DEFAULT 'algorithmic_midi_synth',
                is_ai_audio INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                is_favorite INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS generation_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                track_id INTEGER,
                generation_parameters TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'completed',
                error_message TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_preferences (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                preferred_moods TEXT NOT NULL DEFAULT '[]',
                preferred_genres TEXT NOT NULL DEFAULT '[]',
                preferred_instruments TEXT NOT NULL DEFAULT '[]',
                preferred_tempo INTEGER NOT NULL DEFAULT 95,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                avatar_url TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS user_account_preferences (
                user_id INTEGER PRIMARY KEY,
                preferred_moods TEXT NOT NULL DEFAULT '[]',
                preferred_genres TEXT NOT NULL DEFAULT '[]',
                preferred_instruments TEXT NOT NULL DEFAULT '[]',
                preferred_tempo INTEGER NOT NULL DEFAULT 95,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS background_jobs (
                job_id TEXT PRIMARY KEY,
                idempotency_key TEXT UNIQUE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                task_type TEXT NOT NULL,
                priority INTEGER NOT NULL DEFAULT 3,
                status TEXT NOT NULL DEFAULT 'queued',
                progress INTEGER NOT NULL DEFAULT 0,
                stage TEXT NOT NULL DEFAULT 'Queued',
                payload_json TEXT NOT NULL DEFAULT '{}',
                result_json TEXT,
                error_message TEXT,
                attempts INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 3,
                worker_id TEXT,
                created_at TEXT NOT NULL,
                started_at TEXT,
                completed_at TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_tracks_mood ON tracks(mood);
            CREATE INDEX IF NOT EXISTS idx_tracks_genre ON tracks(genre);
            CREATE INDEX IF NOT EXISTS idx_tracks_created_at ON tracks(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_tracks_favorite ON tracks(is_favorite);
            CREATE INDEX IF NOT EXISTS idx_history_track_id ON generation_history(track_id);
            CREATE INDEX IF NOT EXISTS idx_history_created_at ON generation_history(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
            CREATE INDEX IF NOT EXISTS idx_jobs_status_priority ON background_jobs(status, priority ASC, created_at ASC);
            CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON background_jobs(user_id, created_at DESC);
            """
        )

        # Safe migration for existing tracks table: add user_id & cover artwork columns if missing
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(tracks)").fetchall()]
        if "user_id" not in cols:
            conn.execute(
                "ALTER TABLE tracks ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL"
            )
        if "cover_path" not in cols:
            conn.execute("ALTER TABLE tracks ADD COLUMN cover_path TEXT NOT NULL DEFAULT ''")
        if "cover_status" not in cols:
            conn.execute("ALTER TABLE tracks ADD COLUMN cover_status TEXT NOT NULL DEFAULT ''")
        if "cover_source" not in cols:
            conn.execute("ALTER TABLE tracks ADD COLUMN cover_source TEXT NOT NULL DEFAULT ''")
        if "cover_updated_at" not in cols:
            conn.execute("ALTER TABLE tracks ADD COLUMN cover_updated_at TEXT NOT NULL DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_tracks_user_id ON tracks(user_id);")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tracks_user_created ON tracks(user_id, created_at DESC);"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tracks_user_fav_created ON tracks(user_id, is_favorite, created_at DESC);"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tracks_user_mood_genre ON tracks(user_id, mood, genre);"
        )

        # Safe migration for Firebase Auth + RBAC role field on users table
        user_cols = [r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()]
        if "firebase_uid" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN firebase_uid TEXT")
        if "email" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''")
        if "auth_provider" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local'")
        if "role" not in user_cols:
            conn.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid IS NOT NULL;"
        )

        # Ensure at least the earliest user (or configured admin usernames/emails) holds admin privileges
        admin_exists = conn.execute(
            "SELECT 1 FROM users WHERE role = 'admin' LIMIT 1"
        ).fetchone()
        if admin_exists is None:
            conn.execute(
                "UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users)"
            )
        for uname in settings.admin_usernames:
            conn.execute(
                "UPDATE users SET role = 'admin' WHERE LOWER(username) = ?",
                (uname,),
            )
        for email in settings.admin_emails:
            conn.execute(
                "UPDATE users SET role = 'admin' WHERE LOWER(email) = ?",
                (email,),
            )

        # Clean expired sessions on startup to keep session index tight
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (utc_now_iso(),))

        # Ensure singleton row in user_preferences exists
        cur = conn.execute("SELECT id FROM user_preferences WHERE id = 1")
        if cur.fetchone() is None:
            conn.execute(
                """
                INSERT INTO user_preferences (
                    id, preferred_moods, preferred_genres,
                    preferred_instruments, preferred_tempo, updated_at
                ) VALUES (1, ?, ?, ?, ?, ?)
                """,
                (
                    json.dumps(["Relaxed", "Cinematic"]),
                    json.dumps(["Lo-Fi", "Ambient"]),
                    json.dumps(["Piano", "Synthesizer", "Soft Drums"]),
                    95,
                    utc_now_iso(),
                ),
            )


def row_to_track_dict(row: sqlite3.Row) -> Dict[str, Any]:
    """Serialize a sqlite3.Row from `tracks` into an API-ready dictionary."""
    instruments_raw = row["instruments"]
    try:
        instruments = json.loads(instruments_raw) if instruments_raw else []
    except json.JSONDecodeError:
        instruments = [i.strip() for i in str(instruments_raw).split(",") if i.strip()]

    structured_raw = row["structured_prompt"]
    try:
        structured_prompt = json.loads(structured_raw) if structured_raw else {}
    except json.JSONDecodeError:
        structured_prompt = {"raw": str(structured_raw)}

    track_id = row["id"]
    keys = set(row.keys())
    cover_path = str(row["cover_path"]) if "cover_path" in keys and row["cover_path"] else ""
    cover_status = str(row["cover_status"]) if "cover_status" in keys and row["cover_status"] else ""
    cover_source = str(row["cover_source"]) if "cover_source" in keys and row["cover_source"] else ""
    cover_updated_at = str(row["cover_updated_at"]) if "cover_updated_at" in keys and row["cover_updated_at"] else ""
    version_tag = "".join(c for c in cover_updated_at if c.isalnum())[-14:]
    cover_url = (
        f"/api/music/{track_id}/cover?v={version_tag}"
        if cover_path and version_tag
        else (f"/api/music/{track_id}/cover" if cover_path else "")
    )
    return {
        "id": track_id,
        "user_id": row["user_id"] if "user_id" in keys else None,
        "title": row["title"],
        "mood": row["mood"],
        "genre": row["genre"],
        "tempo": row["tempo"],
        "instruments": instruments,
        "duration": row["duration"],
        "prompt": row["prompt"],
        "structured_prompt": structured_prompt,
        "audio_path": row["audio_path"],
        "audio_url": f"/api/music/{track_id}/stream",
        "download_url": f"/api/music/{track_id}/download",
        "cover_path": cover_path,
        "cover_url": cover_url,
        "cover_status": cover_status,
        "cover_source": cover_source,
        "generation_engine": row["generation_engine"],
        "is_ai_audio": bool(row["is_ai_audio"]),
        "created_at": row["created_at"],
        "is_favorite": bool(row["is_favorite"]),
    }


def row_to_history_dict(row: sqlite3.Row) -> Dict[str, Any]:
    params_raw = row["generation_parameters"]
    try:
        params = json.loads(params_raw) if params_raw else {}
    except json.JSONDecodeError:
        params = {}

    return {
        "id": row["id"],
        "track_id": row["track_id"],
        "generation_parameters": params,
        "status": row["status"],
        "error_message": row["error_message"],
        "created_at": row["created_at"],
        "track_title": row["track_title"] if "track_title" in row.keys() else None,
        "mood": row["mood"] if "mood" in row.keys() else params.get("mood"),
        "genre": row["genre"] if "genre" in row.keys() else params.get("genre"),
        "tempo": row["tempo"] if "tempo" in row.keys() else params.get("tempo"),
        "instruments": (
            json.loads(row["instruments"])
            if "instruments" in row.keys() and row["instruments"]
            else params.get("instruments", [])
        ),
        "duration": (
            row["duration"] if "duration" in row.keys() else params.get("duration")
        ),
        "audio_url": f"/api/music/{row['track_id']}/stream"
        if row["track_id"]
        else None,
        "generation_engine": (
            row["generation_engine"]
            if "generation_engine" in row.keys()
            else None
        ),
        "is_ai_audio": (
            bool(row["is_ai_audio"])
            if "is_ai_audio" in row.keys() and row["is_ai_audio"] is not None
            else False
        ),
    }


def row_to_job_dict(row: sqlite3.Row) -> Dict[str, Any]:
    try:
        result = json.loads(row["result_json"]) if row["result_json"] else None
    except json.JSONDecodeError:
        result = None
    return {
        "job_id": row["job_id"],
        "idempotency_key": row["idempotency_key"],
        "user_id": row["user_id"],
        "task_type": row["task_type"],
        "priority": int(row["priority"]),
        "status": row["status"],
        "progress": int(row["progress"]),
        "stage": row["stage"],
        "result": result,
        "error_message": row["error_message"],
        "attempts": int(row["attempts"]),
        "max_attempts": int(row["max_attempts"]),
        "worker_id": row["worker_id"],
        "created_at": row["created_at"],
        "started_at": row["started_at"],
        "completed_at": row["completed_at"],
        "updated_at": row["updated_at"],
    }


def fetch_track_by_id(track_id: int) -> Optional[Dict[str, Any]]:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM tracks WHERE id = ?", (track_id,)
        ).fetchone()
        return row_to_track_dict(row) if row else None


def fetch_all_tracks() -> List[Dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM tracks ORDER BY created_at DESC"
        ).fetchall()
        return [row_to_track_dict(r) for r in rows]
