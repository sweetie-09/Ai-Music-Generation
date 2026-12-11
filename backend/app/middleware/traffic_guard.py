from __future__ import annotations

import asyncio
import hashlib
import logging
import time
from typing import Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import get_settings
from app.services.telemetry import get_telemetry_service

logger = logging.getLogger(__name__)

_RATE_EXEMPT_PREFIXES = (
    "/api/health",
    "/api/music/",
    "/api/jobs/",
)


def _is_rate_exempt(path: str) -> bool:
    if path.startswith("/api/health"):
        return True
    if path.endswith("/stream") or path.endswith("/cover") or path.endswith("/download"):
        return True
    if path.startswith("/api/studio/stem/") or path.startswith("/api/studio/export/"):
        return True
    if path.startswith("/api/auth/avatar/"):
        return True
    return False


def _is_heavy_ai_route(path: str, method: str) -> bool:
    if method != "POST":
        return False
    return (
        path.startswith("/api/music/generate")
        or path.startswith("/api/jobs/music/generate")
        or path.startswith("/api/studio/separate")
        or path.startswith("/api/jobs/studio/separate")
        or path.startswith("/api/studio/mix")
        or path.startswith("/api/studio/extend")
    )


def _derive_client_identity(request: Request) -> str:
    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1].strip()
        if token:
            digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:16]
            return f"uid:{digest}"
    forwarded = request.headers.get("x-forwarded-for")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
    return f"ip:{ip}"


class TrafficGuardMiddleware(BaseHTTPMiddleware):
    """
    Middleware enforcing spike protection (rate limits + max concurrency),
    timeout protection, and real-time latency/active-user telemetry without
    interrupting media streaming or SSE event channels.
    """

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        settings = get_settings()
        telemetry = get_telemetry_service()
        path = request.url.path
        method = request.method.upper()
        user_key = _derive_client_identity(request)
        is_stream_or_sse = (
            path.endswith("/stream")
            or path.endswith("/events")
            or path.startswith("/api/studio/stem/")
            or path.startswith("/api/music/") and ("/cover" in path or "/download" in path)
        )

        # 1. Rate limiting (never block media playback, artwork, health, or SSE updates)
        if not _is_rate_exempt(path):
            heavy = _is_heavy_ai_route(path, method)
            limit = max(15, settings.rate_limit_rpm // 4) if heavy else settings.rate_limit_rpm
            bucket_key = f"{user_key}:{'heavy' if heavy else 'std'}"
            allowed, retry_after = telemetry.check_rate_limit(bucket_key, limit_per_min=limit)
            if not allowed:
                return JSONResponse(
                    status_code=429,
                    content={
                        "success": False,
                        "detail": "Rate limit exceeded due to high traffic. Please retry shortly.",
                    },
                    headers={
                        "Retry-After": str(retry_after),
                        "X-Cadence-Instance": settings.instance_id,
                    },
                )

        # 2. Global concurrency shedding (exempt health probes & active media playback)
        bypass_concurrency = path.startswith("/api/health") or "/stream" in path
        entered = False
        if not bypass_concurrency:
            try:
                telemetry.enter_request()
                entered = True
            except RuntimeError:
                return JSONResponse(
                    status_code=503,
                    content={
                        "success": False,
                        "detail": "Server is currently handling peak load. Please retry in a few seconds.",
                    },
                    headers={
                        "Retry-After": "3",
                        "X-Cadence-Instance": settings.instance_id,
                    },
                )

        t0 = time.perf_counter()
        status_code = 500
        try:
            if is_stream_or_sse:
                response = await call_next(request)
            else:
                response = await asyncio.wait_for(
                    call_next(request),
                    timeout=settings.request_timeout_sec,
                )
            status_code = response.status_code
        except asyncio.TimeoutError:
            telemetry.record_timeout()
            status_code = 504
            response = JSONResponse(
                status_code=504,
                content={
                    "success": False,
                    "detail": "Request timed out while waiting on compute resources.",
                },
            )
        except Exception:
            status_code = 500
            raise
        finally:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            if entered:
                telemetry.leave_request(
                    status_code=status_code,
                    duration_ms=elapsed_ms,
                    path=path,
                    user_key=user_key,
                )

        response.headers["X-Cadence-Instance"] = settings.instance_id
        response.headers["X-Response-Time-Ms"] = f"{elapsed_ms:.2f}"
        return response
