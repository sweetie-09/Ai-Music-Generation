from __future__ import annotations

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from app.config import get_settings
from app.database.db import get_pool
from app.services.auth_service import require_admin
from app.services.cache_service import get_cache_service
from app.services.job_queue import get_job_queue
from app.services.load_balancer import VALID_STRATEGIES, get_load_balancer_pool
from app.services.telemetry import get_telemetry_service

router = APIRouter(tags=["monitoring"])


class StrategyUpdateRequest(BaseModel):
    strategy: str = Field(..., pattern="^(workload_aware|least_connections|round_robin)$")


class UpstreamNodeRequest(BaseModel):
    url: str = Field(..., min_length=7, max_length=300)


@router.get("/api/health/node")
def node_health_metrics() -> Dict[str, Any]:
    """
    Lightweight live node telemetry consumed by NGINX / ASGI Load Balancer
    health checks for workload-aware & least-connections routing decisions.
    """
    tel = get_telemetry_service().snapshot()
    q_stats = get_job_queue().stats()
    return {
        "success": True,
        "data": {
            "status": "ok",
            "instance_id": tel["instance_id"],
            "uptime_sec": tel["uptime_sec"],
            "concurrent_requests": tel["concurrent_requests"],
            "avg_response_ms": tel["avg_response_ms"],
            "system": tel["system"],
            "queue": {
                "queue_depth": q_stats["queue_depth"],
                "active_jobs": q_stats["active_jobs"],
                "total_in_flight": q_stats["total_in_flight"],
            },
        },
    }


@router.get("/api/admin/metrics")
def get_admin_metrics(
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Admin-only real-time system telemetry, load balancer, DB pool, cache, and alert snapshot."""
    telemetry_svc = get_telemetry_service()
    telemetry_data = telemetry_svc.snapshot()
    queue_stats = get_job_queue().stats()
    lb_stats = get_load_balancer_pool().snapshot(queue_stats=queue_stats)
    db_pool = get_pool().stats()
    cache_stats = get_cache_service().stats()
    alerts = telemetry_svc.evaluate_alerts(telemetry_data, queue_stats, lb_stats)

    sys_m = telemetry_data.get("system", {})
    cpu_pct = float(sys_m.get("cpu_percent", 0.0))
    mem_pct = float(sys_m.get("memory_percent", 0.0))
    q_inflight = int(queue_stats.get("total_in_flight", 0))
    conc = int(telemetry_data.get("concurrent_requests", 0))

    if any(a["severity"] == "critical" for a in alerts):
        workload_level = "critical"
    elif alerts or cpu_pct >= 65.0 or mem_pct >= 75.0 or q_inflight >= 5 or conc >= 20:
        workload_level = "elevated"
    else:
        workload_level = "healthy"

    return {
        "success": True,
        "message": "System monitoring telemetry loaded",
        "data": {
            "workload_level": workload_level,
            "telemetry": telemetry_data,
            "queue": queue_stats,
            "load_balancer": lb_stats,
            "database_pool": db_pool,
            "cache": cache_stats,
            "alerts": alerts,
            "config": {
                "rate_limit_rpm": get_settings().rate_limit_rpm,
                "max_concurrent_requests": get_settings().max_concurrent_requests,
                "ai_queue_workers": get_settings().ai_queue_workers,
                "db_pool_max": get_settings().db_pool_max,
                "supported_strategies": list(VALID_STRATEGIES),
            },
        },
    }


@router.get("/api/admin/jobs")
def get_admin_jobs(
    limit: int = Query(default=30, ge=1, le=100),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    jobs = get_job_queue().list_jobs(limit=limit)
    return {"success": True, "data": {"jobs": jobs, "total": len(jobs)}}


@router.post("/api/admin/load-balancer/strategy")
def update_lb_strategy(
    payload: StrategyUpdateRequest,
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    try:
        strategy = get_load_balancer_pool().set_strategy(payload.strategy)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {
        "success": True,
        "message": f"Load balancing strategy switched to {strategy}",
        "data": {"strategy": strategy},
    }


@router.post("/api/admin/load-balancer/nodes")
def register_upstream_node(
    payload: UpstreamNodeRequest,
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    pool = get_load_balancer_pool()
    node = pool.register_node(payload.url)
    pool.probe_all_once()
    return {
        "success": True,
        "message": f"Registered upstream backend {node.url}",
        "data": {"load_balancer": pool.snapshot(queue_stats=get_job_queue().stats())},
    }


@router.delete("/api/admin/load-balancer/nodes")
def remove_upstream_node(
    url: str = Query(..., min_length=7),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    pool = get_load_balancer_pool()
    removed = pool.remove_node(url)
    if not removed:
        raise HTTPException(status_code=404, detail="Upstream node not found")
    return {
        "success": True,
        "message": f"Removed upstream backend {url}",
        "data": {"load_balancer": pool.snapshot(queue_stats=get_job_queue().stats())},
    }


@router.post("/api/admin/cache/clear")
def clear_system_cache(
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    cleared = get_cache_service().clear()
    return {
        "success": True,
        "message": f"Cleared {cleared} cached entries",
        "data": {"cleared": cleared},
    }
