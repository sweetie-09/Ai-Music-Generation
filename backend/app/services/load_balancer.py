from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx

from app.config import get_settings
from app.services.telemetry import get_telemetry_service

logger = logging.getLogger(__name__)

VALID_STRATEGIES = ("workload_aware", "least_connections", "round_robin")


@dataclass
class UpstreamNode:
    url: str
    instance_id: str = ""
    healthy: bool = True
    is_local: bool = False
    active_connections: int = 0
    total_requests: int = 0
    total_failures: int = 0
    consecutive_failures: int = 0
    ema_response_ms: float = 0.0
    cpu_percent: float = 0.0
    memory_percent: float = 0.0
    queue_depth: int = 0
    circuit_open_until: float = 0.0
    last_checked_at: str = ""
    last_error: Optional[str] = None
    extra_meta: Dict[str, Any] = field(default_factory=dict)

    def workload_score(self) -> float:
        return (
            self.active_connections * 25.0
            + self.cpu_percent * 0.7
            + self.memory_percent * 0.4
            + self.queue_depth * 10.0
            + min(self.ema_response_ms, 4000.0) * 0.05
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "url": self.url,
            "instance_id": self.instance_id or self.url,
            "healthy": self.healthy,
            "is_local": self.is_local,
            "active_connections": self.active_connections,
            "total_requests": self.total_requests,
            "total_failures": self.total_failures,
            "consecutive_failures": self.consecutive_failures,
            "ema_response_ms": round(self.ema_response_ms, 2),
            "cpu_percent": round(self.cpu_percent, 1),
            "memory_percent": round(self.memory_percent, 1),
            "queue_depth": self.queue_depth,
            "workload_score": round(self.workload_score(), 2),
            "circuit_open": self.circuit_open_until > time.monotonic(),
            "last_checked_at": self.last_checked_at,
            "last_error": self.last_error,
        }


class LoadBalancerPool:
    """
    Intelligent multi-instance HTTP load balancer pool supporting:
    - workload_aware (CPU + memory + active connections + queue depth + latency)
    - least_connections
    - round_robin
    Includes active health probing, automatic unhealthy instance ejection,
    and circuit-breaker recovery.
    """

    def __init__(
        self,
        upstreams: Optional[List[str]] = None,
        strategy: Optional[str] = None,
        failure_threshold: int = 3,
        recovery_cooldown_sec: float = 15.0,
    ) -> None:
        settings = get_settings()
        self._lock = threading.RLock()
        self._strategy = (
            strategy if strategy in VALID_STRATEGIES else settings.lb_strategy
        )
        if self._strategy not in VALID_STRATEGIES:
            self._strategy = "workload_aware"

        self._failure_threshold = max(1, failure_threshold)
        self._recovery_cooldown_sec = max(3.0, recovery_cooldown_sec)
        self._rr_cursor = 0

        raw_urls = upstreams if upstreams is not None else settings.upstream_backends
        self._nodes: Dict[str, UpstreamNode] = {}
        for u in raw_urls:
            clean = u.strip().rstrip("/")
            if clean:
                self._nodes[clean] = UpstreamNode(url=clean)

        self._probe_stop = threading.Event()
        self._probe_thread: Optional[threading.Thread] = None

    @property
    def strategy(self) -> str:
        with self._lock:
            return self._strategy

    def set_strategy(self, strategy: str) -> str:
        if strategy not in VALID_STRATEGIES:
            raise ValueError(f"Unsupported strategy '{strategy}'. Choose from {VALID_STRATEGIES}.")
        with self._lock:
            self._strategy = strategy
            return self._strategy

    def register_node(self, url: str) -> UpstreamNode:
        clean = url.strip().rstrip("/")
        with self._lock:
            node = self._nodes.get(clean)
            if node is None:
                node = UpstreamNode(url=clean)
                self._nodes[clean] = node
            return node

    def remove_node(self, url: str) -> bool:
        clean = url.strip().rstrip("/")
        with self._lock:
            return self._nodes.pop(clean, None) is not None

    def set_nodes(self, urls: List[str]) -> None:
        with self._lock:
            new_map: Dict[str, UpstreamNode] = {}
            for u in urls:
                clean = u.strip().rstrip("/")
                if clean:
                    new_map[clean] = self._nodes.get(clean) or UpstreamNode(url=clean)
            self._nodes = new_map

    def select_node(self, exclude_urls: Optional[set] = None) -> Optional[UpstreamNode]:
        now = time.monotonic()
        excluded = exclude_urls or set()
        with self._lock:
            candidates = [
                n
                for n in self._nodes.values()
                if n.url not in excluded
                and (n.healthy or (n.circuit_open_until > 0 and now >= n.circuit_open_until))
            ]
            if not candidates:
                return None

            if self._strategy == "round_robin":
                chosen = candidates[self._rr_cursor % len(candidates)]
                self._rr_cursor += 1
            elif self._strategy == "least_connections":
                chosen = min(
                    candidates,
                    key=lambda n: (n.active_connections, n.ema_response_ms, n.url),
                )
            else:  # workload_aware
                chosen = min(
                    candidates,
                    key=lambda n: (n.workload_score(), n.active_connections, n.url),
                )

            chosen.active_connections += 1
            chosen.total_requests += 1
            return chosen

    def release_node(
        self,
        url: str,
        *,
        success: bool,
        duration_ms: float = 0.0,
        error: Optional[str] = None,
    ) -> None:
        now = time.monotonic()
        with self._lock:
            node = self._nodes.get(url)
            if node is None:
                return
            node.active_connections = max(0, node.active_connections - 1)
            if duration_ms > 0:
                node.ema_response_ms = (
                    duration_ms
                    if node.ema_response_ms == 0.0
                    else (0.75 * node.ema_response_ms + 0.25 * duration_ms)
                )
            if success:
                node.healthy = True
                node.consecutive_failures = 0
                node.circuit_open_until = 0.0
                node.last_error = None
            else:
                node.total_failures += 1
                node.consecutive_failures += 1
                node.last_error = error or "Upstream failure"
                if node.consecutive_failures >= self._failure_threshold:
                    if node.healthy:
                        logger.warning(
                            "Load balancer marking upstream %s UNHEALTHY after %d failures: %s",
                            url,
                            node.consecutive_failures,
                            node.last_error,
                        )
                    node.healthy = False
                    node.circuit_open_until = now + self._recovery_cooldown_sec

    def probe_all_once(self, timeout_sec: float = 2.5) -> None:
        with self._lock:
            urls = list(self._nodes.keys())
        if not urls:
            return

        now_iso = datetime.now(timezone.utc).isoformat()
        with httpx.Client(timeout=timeout_sec) as client:
            for url in urls:
                t0 = time.perf_counter()
                try:
                    resp = client.get(f"{url}/api/health/node")
                    elapsed_ms = (time.perf_counter() - t0) * 1000.0
                    if resp.status_code == 200:
                        data = resp.json().get("data") or {}
                        with self._lock:
                            node = self._nodes.get(url)
                            if node is None:
                                continue
                            node.healthy = True
                            node.consecutive_failures = 0
                            node.circuit_open_until = 0.0
                            node.last_error = None
                            node.last_checked_at = now_iso
                            node.instance_id = str(data.get("instance_id") or node.instance_id)
                            sys_m = data.get("system") or {}
                            node.cpu_percent = float(sys_m.get("cpu_percent", node.cpu_percent))
                            node.memory_percent = float(
                                sys_m.get("memory_percent", node.memory_percent)
                            )
                            q_m = data.get("queue") or {}
                            node.queue_depth = int(q_m.get("total_in_flight", node.queue_depth))
                            node.ema_response_ms = (
                                elapsed_ms
                                if node.ema_response_ms == 0.0
                                else (0.7 * node.ema_response_ms + 0.3 * elapsed_ms)
                            )
                    else:
                        self._mark_probe_failure(url, f"HTTP {resp.status_code}", now_iso)
                except Exception as exc:
                    self._mark_probe_failure(url, str(exc), now_iso)

    def _mark_probe_failure(self, url: str, err: str, now_iso: str) -> None:
        with self._lock:
            node = self._nodes.get(url)
            if node is None:
                return
            node.last_checked_at = now_iso
            node.total_failures += 1
            node.consecutive_failures += 1
            node.last_error = err
            if node.consecutive_failures >= self._failure_threshold:
                node.healthy = False
                node.circuit_open_until = time.monotonic() + self._recovery_cooldown_sec

    def start_probing(self, interval_sec: float = 5.0) -> None:
        if self._probe_thread and self._probe_thread.is_alive():
            return
        self._probe_stop.clear()

        def _loop() -> None:
            while not self._probe_stop.is_set():
                try:
                    self.probe_all_once()
                except Exception:
                    pass
                self._probe_stop.wait(interval_sec)

        self._probe_thread = threading.Thread(
            target=_loop, name="cadence-lb-health-prober", daemon=True
        )
        self._probe_thread.start()

    def stop_probing(self) -> None:
        self._probe_stop.set()
        if self._probe_thread:
            self._probe_thread.join(timeout=2.0)

    def snapshot(self, queue_stats: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        settings = get_settings()
        with self._lock:
            nodes_list = [n.to_dict() for n in self._nodes.values()]
            strategy = self._strategy

        # In single-node dev/standalone mode without UPSTREAM_BACKENDS, report this live node truthfully
        if not nodes_list:
            tel = get_telemetry_service().snapshot()
            sys_m = tel.get("system", {})
            q_inflight = int((queue_stats or {}).get("total_in_flight", 0))
            local_node = UpstreamNode(
                url=f"http://127.0.0.1:{settings.port}",
                instance_id=settings.instance_id,
                healthy=True,
                is_local=True,
                active_connections=int(tel.get("concurrent_requests", 0)),
                total_requests=int(tel.get("requests_total", 0)),
                total_failures=int(tel.get("errors_5xx_total", 0)),
                ema_response_ms=float(tel.get("avg_response_ms", 0.0)),
                cpu_percent=float(sys_m.get("cpu_percent", 0.0)),
                memory_percent=float(sys_m.get("memory_percent", 0.0)),
                queue_depth=q_inflight,
                last_checked_at=datetime.now(timezone.utc).isoformat(),
            )
            nodes_list = [local_node.to_dict()]

        healthy_cnt = sum(1 for n in nodes_list if n["healthy"])
        unhealthy_cnt = len(nodes_list) - healthy_cnt
        return {
            "strategy": strategy,
            "mode": "multi_node_upstream" if len(self._nodes) > 0 else "single_node_worker",
            "total_nodes": len(nodes_list),
            "healthy_count": healthy_cnt,
            "unhealthy_count": unhealthy_cnt,
            "nodes": nodes_list,
        }


_LB_LOCK = threading.Lock()
_LB_POOL: Optional[LoadBalancerPool] = None


def get_load_balancer_pool() -> LoadBalancerPool:
    global _LB_POOL
    if _LB_POOL is None:
        with _LB_LOCK:
            if _LB_POOL is None:
                _LB_POOL = LoadBalancerPool()
    return _LB_POOL
