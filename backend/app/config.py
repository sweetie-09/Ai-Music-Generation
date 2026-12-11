from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import List

from dotenv import load_dotenv

# Base directory is backend/
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _resolve_path(env_key: str, default_rel: str) -> Path:
    raw = os.getenv(env_key, default_rel).strip()
    p = Path(raw)
    return p if p.is_absolute() else (BASE_DIR / p).resolve()


class Settings:
    """Application configuration loaded from environment variables."""

    def __init__(self) -> None:
        self.app_env: str = os.getenv("APP_ENV", "development")
        self.host: str = os.getenv("HOST", "0.0.0.0")
        self.port: int = int(os.getenv("PORT", "8000"))

        raw_origins = os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,https://ai-music-generator-zeta-three.vercel.app",
        )
        self.cors_origins: List[str] = [
            o.strip() for o in raw_origins.split(",") if o.strip()
        ]

        # AI Services (never hardcode keys)
        self.groq_api_key: str = os.getenv("GROQ_API_KEY", "").strip()
        self.groq_model: str = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()

        self.hf_api_token: str = (
            os.getenv("HF_API_TOKEN", "").strip()
            or os.getenv("HUGGINGFACE_API_KEY", "").strip()
        )
        self.hf_music_model: str = os.getenv(
            "HF_MUSIC_MODEL", "facebook/musicgen-small"
        ).strip()
        self.hf_image_model: str = os.getenv(
            "HF_IMAGE_MODEL", "black-forest-labs/FLUX.1-schnell"
        ).strip()

        self.openai_api_key: str = os.getenv("OPENAI_API_KEY", "").strip()
        self.openai_image_model: str = os.getenv(
            "OPENAI_IMAGE_MODEL", "dall-e-3"
        ).strip()
        self.pollinations_api_key: str = os.getenv("POLLINATIONS_API_KEY", "").strip()

        self.embedding_model: str = os.getenv(
            "EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"
        ).strip()
        self.allow_local_embedding_fallback: bool = (
            os.getenv("ALLOW_LOCAL_EMBEDDING_FALLBACK", "true").lower() == "true"
        )
        raw_low_mem = os.getenv("LOW_MEMORY_MODE", "").strip().lower()
        if raw_low_mem in ("true", "1", "yes"):
            self.low_memory_mode: bool = True
        elif raw_low_mem in ("false", "0", "no"):
            self.low_memory_mode = False
        else:
            self.low_memory_mode = (
                os.getenv("RENDER", "").strip().lower() == "true"
                or bool(os.getenv("RENDER_SERVICE_ID", "").strip())
            )

        self.firebase_project_id: str = os.getenv(
            "FIREBASE_PROJECT_ID", "ai-music-generator-4361a"
        ).strip()
        self.firebase_web_api_key: str = os.getenv(
            "FIREBASE_WEB_API_KEY", "AIzaSyAKjMj78K5NLWwwXJLumJmZiWgoQKvZty8"
        ).strip()

        # Persistent storage paths
        self.database_path: Path = _resolve_path(
            "DATABASE_PATH", "database/music_generator.db"
        )
        self.generated_music_dir: Path = _resolve_path(
            "GENERATED_MUSIC_DIR", "generated_music"
        )
        self.cover_art_dir: Path = _resolve_path(
            "COVER_ART_DIR", "cover_art"
        )
        self.chroma_persist_dir: Path = _resolve_path(
            "CHROMA_PERSIST_DIR", "chroma_db"
        )
        self.faiss_index_dir: Path = _resolve_path(
            "FAISS_INDEX_DIR", "faiss_index"
        )
        self.avatars_dir: Path = _resolve_path(
            "AVATARS_DIR", "avatars"
        )
        self.studio_stems_dir: Path = _resolve_path(
            "STUDIO_STEMS_DIR", "studio_stems"
        )

        # Infrastructure: Scaling, Pooling, Queues, Rate Limits & Load Balancing
        self.instance_id: str = os.getenv(
            "INSTANCE_ID", f"cadence-api-{os.getpid()}"
        ).strip()
        self.db_pool_min: int = max(1, int(os.getenv("DB_POOL_MIN", "2")))
        self.db_pool_max: int = max(self.db_pool_min, int(os.getenv("DB_POOL_MAX", "16")))
        default_workers = "2" if self.low_memory_mode else "4"
        default_stem_conc = "1" if self.low_memory_mode else "2"
        self.ai_queue_workers: int = max(1, int(os.getenv("AI_QUEUE_WORKERS", default_workers)))
        self.max_concurrent_stem_jobs: int = max(
            1, int(os.getenv("MAX_CONCURRENT_STEM_JOBS", default_stem_conc))
        )
        self.job_max_attempts: int = max(1, int(os.getenv("JOB_MAX_ATTEMPTS", "3")))
        self.job_queue_max_size: int = max(10, int(os.getenv("JOB_QUEUE_MAX_SIZE", "120")))

        self.rate_limit_rpm: int = max(20, int(os.getenv("RATE_LIMIT_RPM", "240")))
        self.max_concurrent_requests: int = max(
            10, int(os.getenv("MAX_CONCURRENT_REQUESTS", "120"))
        )
        self.request_timeout_sec: float = max(
            10.0, float(os.getenv("API_REQUEST_TIMEOUT_SEC", "120.0"))
        )
        self.lb_strategy: str = os.getenv("LB_STRATEGY", "workload_aware").strip()
        raw_upstreams = os.getenv("UPSTREAM_BACKENDS", "").strip()
        self.upstream_backends: List[str] = [
            u.strip().rstrip("/") for u in raw_upstreams.split(",") if u.strip()
        ]
        self.admin_usernames: List[str] = [
            u.strip().lower()
            for u in os.getenv("ADMIN_USERNAMES", "").split(",")
            if u.strip()
        ]
        self.admin_emails: List[str] = [
            e.strip().lower()
            for e in os.getenv("ADMIN_EMAILS", "").split(",")
            if e.strip()
        ]

        self.ensure_directories()

    def ensure_directories(self) -> None:
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        self.generated_music_dir.mkdir(parents=True, exist_ok=True)
        self.cover_art_dir.mkdir(parents=True, exist_ok=True)
        self.chroma_persist_dir.mkdir(parents=True, exist_ok=True)
        self.faiss_index_dir.mkdir(parents=True, exist_ok=True)
        self.avatars_dir.mkdir(parents=True, exist_ok=True)
        self.studio_stems_dir.mkdir(parents=True, exist_ok=True)

    @property
    def groq_configured(self) -> bool:
        return bool(
            self.groq_api_key
            and not self.groq_api_key.startswith("your_")
        )

    @property
    def hf_configured(self) -> bool:
        return bool(
            self.hf_api_token
            and not self.hf_api_token.startswith("your_")
        )

    @property
    def openai_configured(self) -> bool:
        return bool(
            self.openai_api_key
            and not self.openai_api_key.startswith("your_")
        )

    @property
    def pollinations_configured(self) -> bool:
        return bool(
            self.pollinations_api_key
            and not self.pollinations_api_key.startswith("your_")
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
