from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from typing import Any, Dict, Optional

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse

from app.config import get_settings
from app.services.load_balancer import LoadBalancerPool, get_load_balancer_pool

logger = logging.getLogger(__name__)

_HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
}


def create_gateway_app(pool_override: Optional[LoadBalancerPool] = None) -> FastAPI:
    """
    Create the CADENCE Reverse-Proxy Load Balancer ASGI app.
    Routes API/stream/SSE traffic across healthy backend instances using
    workload_aware / least_connections / round_robin strategies with passive
    failover and active background health checks.
    """

    @asynccontextmanager
    async def gateway_lifespan(_app: FastAPI):
        pool = pool_override or get_load_balancer_pool()
        if pool_override is None:
            pool.start_probing(interval_sec=5.0)
        _app.state.http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=180.0, write=60.0, pool=10.0),
            limits=httpx.Limits(max_connections=400, max_keepalive_connections=120),
        )
        yield
        await _app.state.http_client.aclose()
        if pool_override is None:
            pool.stop_probing()

    gateway = FastAPI(
        title="CADENCE Intelligent Load Balancer Gateway",
        version="1.0.0",
        lifespan=gateway_lifespan,
    )

    @gateway.get("/lb/status")
    def lb_status() -> Dict[str, Any]:
        pool = pool_override or get_load_balancer_pool()
        return {"success": True, "data": pool.snapshot()}

    @gateway.api_route(
        "/{full_path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    )
    async def proxy_request(full_path: str, request: Request) -> Response:
        pool = pool_override or get_load_balancer_pool()
        client: httpx.AsyncClient = gateway.state.http_client
        body = await request.body()
        req_headers = {
            k: v for k, v in request.headers.items() if k.lower() not in _HOP_BY_HOP
        }
        fwd_for = request.headers.get("x-forwarded-for")
        client_host = request.client.host if request.client else "127.0.0.1"
        req_headers["x-forwarded-for"] = f"{fwd_for}, {client_host}" if fwd_for else client_host

        query = f"?{request.url.query}" if request.url.query else ""
        rel_path = f"/{full_path}{query}"
        tried: set[str] = set()

        # Retry idempotent/pre-response upstream connection errors on next healthy node
        for _attempt in range(3):
            node = pool.select_node(exclude_urls=tried)
            if node is None:
                return JSONResponse(
                    status_code=503,
                    content={
                        "success": False,
                        "detail": "No healthy backend instances available in CADENCE cluster.",
                    },
                )

            tried.add(node.url)
            target_url = f"{node.url}{rel_path}"
            t0 = time.perf_counter()
            is_sse = "text/event-stream" in (request.headers.get("accept") or "").lower() or rel_path.endswith("/stream")

            try:
                if is_sse and request.method.upper() == "GET":
                    req = client.build_request(
                        method="GET",
                        url=target_url,
                        headers=req_headers,
                    )
                    upstream_resp = await client.send(req, stream=True)
                    if upstream_resp.status_code >= 502:
                        await upstream_resp.aclose()
                        pool.release_node(
                            node.url,
                            success=False,
                            duration_ms=(time.perf_counter() - t0) * 1000.0,
                            error=f"HTTP {upstream_resp.status_code}",
                        )
                        continue

                    resp_headers = {
                        k: v
                        for k, v in upstream_resp.headers.items()
                        if k.lower() not in _HOP_BY_HOP
                    }
                    resp_headers["X-Load-Balanced-By"] = "cadence-gateway"
                    resp_headers["X-Upstream-Node"] = node.url

                    async def _stream_iter():
                        ok = True
                        try:
                            async for chunk in upstream_resp.aiter_bytes():
                                yield chunk
                        except Exception as stream_exc:
                            ok = False
                            logger.warning("Upstream stream interrupted (%s): %s", node.url, stream_exc)
                        finally:
                            await upstream_resp.aclose()
                            pool.release_node(
                                node.url,
                                success=ok,
                                duration_ms=(time.perf_counter() - t0) * 1000.0,
                            )

                    return StreamingResponse(
                        _stream_iter(),
                        status_code=upstream_resp.status_code,
                        headers=resp_headers,
                        media_type=upstream_resp.headers.get("content-type"),
                    )

                upstream_resp = await client.request(
                    method=request.method,
                    url=target_url,
                    headers=req_headers,
                    content=body,
                )
                elapsed_ms = (time.perf_counter() - t0) * 1000.0

                if upstream_resp.status_code >= 502 and request.method.upper() in ("GET", "HEAD", "OPTIONS"):
                    pool.release_node(
                        node.url,
                        success=False,
                        duration_ms=elapsed_ms,
                        error=f"HTTP {upstream_resp.status_code}",
                    )
                    continue

                pool.release_node(node.url, success=True, duration_ms=elapsed_ms)
                resp_headers = {
                    k: v
                    for k, v in upstream_resp.headers.items()
                    if k.lower() not in _HOP_BY_HOP and k.lower() != "content-length"
                }
                resp_headers["X-Load-Balanced-By"] = "cadence-gateway"
                resp_headers["X-Upstream-Node"] = node.url
                resp_headers["X-LB-Strategy"] = pool.strategy

                return Response(
                    content=upstream_resp.content,
                    status_code=upstream_resp.status_code,
                    headers=resp_headers,
                    media_type=upstream_resp.headers.get("content-type"),
                )
            except httpx.HTTPError as exc:
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                pool.release_node(
                    node.url,
                    success=False,
                    duration_ms=elapsed_ms,
                    error=str(exc),
                )
                logger.warning("Gateway failover from %s: %s", node.url, exc)
                continue

        return JSONResponse(
            status_code=503,
            content={
                "success": False,
                "detail": "All upstream backend instances failed to serve the request.",
            },
        )

    return gateway


gateway_app = create_gateway_app()
