from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any, Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database.db import get_pool, init_db, reset_pool
from app.database.models import ALLOWED_GENRES, ALLOWED_INSTRUMENTS, ALLOWED_MOODS
from app.middleware.traffic_guard import TrafficGuardMiddleware
from app.routes import auth, history, jobs, monitoring, music, recommendations, studio
from app.services.job_queue import get_job_queue
from app.services.load_balancer import get_load_balancer_pool
from app.services.recommendation_service import get_recommendation_service
from app.services.telemetry import get_telemetry_service

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    settings.ensure_directories()
    init_db()
    get_pool()
    get_job_queue().start()
    lb_pool = get_load_balancer_pool()
    if settings.upstream_backends:
        lb_pool.start_probing(interval_sec=5.0)
    try:
        rec_service = get_recommendation_service()
        synced = rec_service.sync_from_sqlite()
        rec_service.warmup_async()
        logger.info("Vector store ready (synced %d tracks; embedder warmup scheduled).", synced)
    except Exception as exc:
        logger.warning("Vector store startup sync warning: %s", exc)
    yield
    lb_pool.stop_probing()
    get_job_queue().stop(timeout=3.0)
    reset_pool()


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="AetherSound AI — Instrumental Music Generator API",
        version="1.0.0",
        description="AI-powered instrumental composition, Groq prompt intelligence, MusicGen/MIDI audio synthesis, and FAISS+ChromaDB semantic recommendations.",
        lifespan=lifespan,
    )

    app.add_middleware(TrafficGuardMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=r"^https://ai-music-generator.*\.vercel\.app$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(music.router)
    app.include_router(recommendations.router)
    app.include_router(history.router)
    app.include_router(studio.router)
    app.include_router(jobs.router)
    app.include_router(monitoring.router)

    @app.get("/api/health")
    def health_check() -> Dict[str, Any]:
        rec_status = {}
        try:
            rec_status = get_recommendation_service().status()
        except Exception as exc:
            rec_status = {"error": str(exc)}

        tel = get_telemetry_service().snapshot()
        q_stats = get_job_queue().stats()

        return {
            "success": True,
            "message": "Backend is healthy",
            "data": {
                "status": "ok",
                "instance_id": settings.instance_id,
                "environment": settings.app_env,
                "runtime": {
                    "uptime_sec": tel["uptime_sec"],
                    "concurrent_requests": tel["concurrent_requests"],
                    "cpu_percent": tel["system"]["cpu_percent"],
                    "memory_percent": tel["system"]["memory_percent"],
                    "queue_depth": q_stats["queue_depth"],
                    "active_jobs": q_stats["active_jobs"],
                    "db_pool_in_use": get_pool().stats()["in_use"],
                },
                "groq": {
                    "configured": settings.groq_configured,
                    "model": settings.groq_model,
                    "mode": "groq_cloud" if settings.groq_configured else "nlp_fallback",
                },
                "audio_engine": {
                    "huggingface_configured": settings.hf_configured,
                    "hf_model": settings.hf_music_model,
                    "primary_mode": (
                        "huggingface_musicgen"
                        if settings.hf_configured
                        else "algorithmic_midi_synth"
                    ),
                    "fallback_available": True,
                },
                "vector_store": rec_status,
                "options": {
                    "moods": ALLOWED_MOODS,
                    "genres": ALLOWED_GENRES,
                    "instruments": ALLOWED_INSTRUMENTS,
                },
            },
        }

    return app


app = create_app()
