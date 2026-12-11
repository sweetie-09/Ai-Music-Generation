from __future__ import annotations

import ctypes
import math
import os
import platform
import threading
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Tuple

from app.config import get_settings

# Windows Win32 structures for real zero-dependency CPU & RAM telemetry
if platform.system() == "Windows":
    class _FILETIME(ctypes.Structure):
        _fields_ = [("dwLowDateTime", ctypes.c_uint32), ("dwHighDateTime", ctypes.c_uint32)]

    class _MEMORYSTATUSEX(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_uint32),
            ("dwMemoryLoad", ctypes.c_uint32),
            ("ullTotalPhys", ctypes.c_uint64),
            ("ullAvailPhys", ctypes.c_uint64),
            ("ullTotalPageFile", ctypes.c_uint64),
            ("ullAvailPageFile", ctypes.c_uint64),
            ("ullTotalVirtual", ctypes.c_uint64),
            ("ullAvailVirtual", ctypes.c_uint64),
            ("ullAvailExtendedVirtual", ctypes.c_uint64),
        ]

    class _PROCESS_MEMORY_COUNTERS(ctypes.Structure):
        _fields_ = [
            ("cb", ctypes.c_uint32),
            ("PageFaultCount", ctypes.c_uint32),
            ("PeakWorkingSetSize", ctypes.c_size_t),
            ("WorkingSetSize", ctypes.c_size_t),
            ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPagedPoolUsage", ctypes.c_size_t),
            ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
            ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
            ("PagefileUsage", ctypes.c_size_t),
            ("PeakPagefileUsage", ctypes.c_size_t),
        ]


class _SystemSampler:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._last_idle = 0
        self._last_total = 0
        self._last_cpu_pct = 0.0
        # Prime initial CPU counter snapshot
        self._read_cpu_raw()

    def _read_cpu_raw(self) -> Optional[Tuple[int, int]]:
        sys_name = platform.system()
        if sys_name == "Windows":
            try:
                idle_ft, kernel_ft, user_ft = _FILETIME(), _FILETIME(), _FILETIME()
                ok = ctypes.windll.kernel32.GetSystemTimes(
                    ctypes.byref(idle_ft),
                    ctypes.byref(kernel_ft),
                    ctypes.byref(user_ft),
                )
                if not ok:
                    return None
                idle = (idle_ft.dwHighDateTime << 32) | idle_ft.dwLowDateTime
                kernel = (kernel_ft.dwHighDateTime << 32) | kernel_ft.dwLowDateTime
                user = (user_ft.dwHighDateTime << 32) | user_ft.dwLowDateTime
                return idle, kernel + user
            except Exception:
                return None

        # Linux /proc/stat
        try:
            with open("/proc/stat", "r", encoding="utf-8") as fh:
                parts = fh.readline().strip().split()
            if len(parts) >= 5 and parts[0] == "cpu":
                vals = [int(x) for x in parts[1:8]]
                idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
                total = sum(vals)
                return idle, total
        except Exception:
            return None
        return None

    def sample(self) -> Dict[str, Any]:
        cpu_pct = self._last_cpu_pct
        raw = self._read_cpu_raw()
        with self._lock:
            if raw is not None:
                idle, total = raw
                d_total = total - self._last_total
                d_idle = idle - self._last_idle
                if self._last_total > 0 and d_total > 0:
                    cpu_pct = max(0.0, min(100.0, (1.0 - (d_idle / d_total)) * 100.0))
                    self._last_cpu_pct = cpu_pct
                self._last_idle = idle
                self._last_total = total

        mem_total_mb = 0.0
        mem_used_mb = 0.0
        mem_pct = 0.0
        proc_rss_mb = 0.0

        sys_name = platform.system()
        if sys_name == "Windows":
            try:
                stat = _MEMORYSTATUSEX()
                stat.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
                if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                    mem_total_mb = stat.ullTotalPhys / (1024 * 1024)
                    avail_mb = stat.ullAvailPhys / (1024 * 1024)
                    mem_used_mb = max(0.0, mem_total_mb - avail_mb)
                    mem_pct = float(stat.dwMemoryLoad)
            except Exception:
                pass
            try:
                pmc = _PROCESS_MEMORY_COUNTERS()
                pmc.cb = ctypes.sizeof(_PROCESS_MEMORY_COUNTERS)
                handle = ctypes.windll.kernel32.GetCurrentProcess()
                if ctypes.windll.psapi.GetProcessMemoryInfo(
                    handle, ctypes.byref(pmc), pmc.cb
                ):
                    proc_rss_mb = pmc.WorkingSetSize / (1024 * 1024)
            except Exception:
                pass
        else:
            try:
                info: Dict[str, int] = {}
                with open("/proc/meminfo", "r", encoding="utf-8") as fh:
                    for line in fh:
                        k, v = line.split(":", 1)
                        info[k.strip()] = int(v.strip().split()[0])
                tot_kb = info.get("MemTotal", 0)
                avail_kb = info.get("MemAvailable", info.get("MemFree", 0))
                if tot_kb > 0:
                    mem_total_mb = tot_kb / 1024.0
                    mem_used_mb = max(0.0, (tot_kb - avail_kb) / 1024.0)
                    mem_pct = (mem_used_mb / mem_total_mb) * 100.0
            except Exception:
                pass
            try:
                with open("/proc/self/status", "r", encoding="utf-8") as fh:
                    for line in fh:
                        if line.startswith("VmRSS:"):
                            kb = int(line.split(":", 1)[1].strip().split()[0])
                            proc_rss_mb = kb / 1024.0
                            break
            except Exception:
                pass

        return {
            "cpu_percent": round(cpu_pct, 1),
            "memory_percent": round(mem_pct, 1),
            "memory_used_mb": round(mem_used_mb, 1),
            "memory_total_mb": round(mem_total_mb, 1),
            "process_rss_mb": round(proc_rss_mb, 1),
            "cpu_cores": os.cpu_count() or 1,
            "pid": os.getpid(),
            "platform": sys_name,
        }


class TelemetryService:
    """
    Collects real HTTP request concurrency, response latency percentiles, error
    rates, active user sessions, rate-limit events, and system resource metrics.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._started_at = time.monotonic()
        self._sampler = _SystemSampler()

        self._active_requests = 0
        self._peak_concurrent = 0
        self._total_requests = 0
        self._total_errors_5xx = 0
        self._rate_limited_count = 0
        self._shed_count = 0
        self._timeout_count = 0

        # Sliding 5-minute request samples: (ts, status_code, duration_ms, path, user_key)
        self._window_samples: Deque[Tuple[float, int, float, str, str]] = deque(maxlen=4000)
        # Active identities within last 5 minutes: identity -> last_seen_monotonic
        self._active_users: Dict[str, float] = {}
        # Sliding-window rate limiter buckets: client_key -> deque[monotonic_ts]
        self._rate_buckets: Dict[str, Deque[float]] = {}

    def enter_request(self) -> int:
        settings = get_settings()
        with self._lock:
            if self._active_requests >= settings.max_concurrent_requests:
                self._shed_count += 1
                raise RuntimeError("Server concurrency limit reached")
            self._active_requests += 1
            if self._active_requests > self._peak_concurrent:
                self._peak_concurrent = self._active_requests
            return self._active_requests

    def leave_request(
        self,
        *,
        status_code: int,
        duration_ms: float,
        path: str,
        user_key: str,
    ) -> None:
        now = time.monotonic()
        with self._lock:
            self._active_requests = max(0, self._active_requests - 1)
            self._total_requests += 1
            if status_code >= 500:
                self._total_errors_5xx += 1
            self._window_samples.append((now, status_code, duration_ms, path, user_key))
            if user_key:
                self._active_users[user_key] = now

    def record_timeout(self) -> None:
        with self._lock:
            self._timeout_count += 1

    def check_rate_limit(self, client_key: str, *, limit_per_min: Optional[int] = None) -> Tuple[bool, int]:
        settings = get_settings()
        limit = limit_per_min or settings.rate_limit_rpm
        now = time.monotonic()
        cutoff = now - 60.0

        with self._lock:
            bucket = self._rate_buckets.setdefault(client_key, deque())
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                self._rate_limited_count += 1
                retry_after = max(1, int(math.ceil(60.0 - (now - bucket[0]))))
                return False, retry_after
            bucket.append(now)

            # Prune inactive buckets opportunistically
            if len(self._rate_buckets) > 2000:
                stale = [k for k, dq in self._rate_buckets.items() if not dq or dq[-1] < cutoff]
                for k in stale:
                    del self._rate_buckets[k]
            return True, 0

    def snapshot(self) -> Dict[str, Any]:
        now = time.monotonic()
        window_cutoff = now - 300.0
        minute_cutoff = now - 60.0
        sys_metrics = self._sampler.sample()
        settings = get_settings()

        with self._lock:
            # Prune stale active users (> 5 minutes)
            stale_users = [k for k, ts in self._active_users.items() if ts < window_cutoff]
            for k in stale_users:
                del self._active_users[k]

            recent = [s for s in self._window_samples if s[0] >= window_cutoff]
            last_min = [s for s in recent if s[0] >= minute_cutoff]
            latencies = sorted(s[2] for s in recent)
            err_5xx_recent = sum(1 for s in recent if s[1] >= 500)

            active_auth_users = sum(
                1 for k in self._active_users if k.startswith("uid:")
            )
            active_total_clients = len(self._active_users)
            concurrent = self._active_requests
            peak_concurrent = self._peak_concurrent
            total_reqs = self._total_requests
            total_5xx = self._total_errors_5xx
            rate_limited = self._rate_limited_count
            shed_count = self._shed_count
            timeout_count = self._timeout_count

            # Top routes by count
            route_agg: Dict[str, List[float]] = {}
            for _, _, d_ms, path, _ in recent:
                route_agg.setdefault(path, []).append(d_ms)

        avg_ms = round(sum(latencies) / len(latencies), 2) if latencies else 0.0
        p95_idx = min(len(latencies) - 1, int(math.floor(len(latencies) * 0.95))) if latencies else 0
        p95_ms = round(latencies[p95_idx], 2) if latencies else 0.0
        err_rate_pct = round((err_5xx_recent / len(recent)) * 100.0, 2) if recent else 0.0

        top_routes = [
            {
                "path": path,
                "requests": len(vals),
                "avg_ms": round(sum(vals) / len(vals), 2),
            }
            for path, vals in sorted(
                route_agg.items(), key=lambda kv: len(kv[1]), reverse=True
            )[:8]
        ]

        return {
            "instance_id": settings.instance_id,
            "uptime_sec": round(now - self._started_at, 1),
            "concurrent_requests": concurrent,
            "peak_concurrent_requests": peak_concurrent,
            "active_users": active_auth_users,
            "active_clients": active_total_clients,
            "requests_total": total_reqs,
            "requests_per_min": len(last_min),
            "avg_response_ms": avg_ms,
            "p95_response_ms": p95_ms,
            "errors_5xx_total": total_5xx,
            "error_rate_5xx_pct": err_rate_pct,
            "rate_limited_total": rate_limited,
            "shed_requests_total": shed_count,
            "timeouts_total": timeout_count,
            "top_routes": top_routes,
            "system": sys_metrics,
        }

    def evaluate_alerts(
        self,
        telemetry_data: Dict[str, Any],
        queue_stats: Dict[str, Any],
        lb_stats: Dict[str, Any],
    ) -> List[Dict[str, Any]]:
        alerts: List[Dict[str, Any]] = []
        now_iso = datetime.now(timezone.utc).isoformat()
        settings = get_settings()
        sys_m = telemetry_data.get("system", {})

        cpu = float(sys_m.get("cpu_percent", 0.0))
        mem = float(sys_m.get("memory_percent", 0.0))
        q_depth = int(queue_stats.get("queue_depth", 0))
        avg_ms = float(telemetry_data.get("avg_response_ms", 0.0))
        err_pct = float(telemetry_data.get("error_rate_5xx_pct", 0.0))
        rpm = int(telemetry_data.get("requests_per_min", 0))
        rate_limited = int(telemetry_data.get("rate_limited_total", 0))
        shed = int(telemetry_data.get("shed_requests_total", 0))

        if cpu >= 92.0:
            alerts.append({
                "id": "cpu_critical",
                "severity": "critical",
                "title": "Critical CPU Saturation",
                "message": f"Host CPU utilization reached {cpu:.1f}%.",
                "timestamp": now_iso,
            })
        elif cpu >= 80.0:
            alerts.append({
                "id": "cpu_high",
                "severity": "warning",
                "title": "High CPU Load",
                "message": f"Host CPU utilization is elevated at {cpu:.1f}%.",
                "timestamp": now_iso,
            })

        if mem >= 88.0:
            alerts.append({
                "id": "memory_high",
                "severity": "critical" if mem >= 94.0 else "warning",
                "title": "High Memory Pressure",
                "message": f"System memory utilization is {mem:.1f}%.",
                "timestamp": now_iso,
            })

        if q_depth >= 15:
            alerts.append({
                "id": "queue_overloaded",
                "severity": "warning" if q_depth < 35 else "critical",
                "title": "AI Task Queue Backlog",
                "message": f"{q_depth} background AI jobs are queued waiting for compute.",
                "timestamp": now_iso,
            })

        if err_pct >= 5.0:
            alerts.append({
                "id": "error_rate_high",
                "severity": "critical",
                "title": "Elevated 5xx Error Rate",
                "message": f"5xx error rate over the last 5 minutes is {err_pct:.1f}%.",
                "timestamp": now_iso,
            })

        if avg_ms >= 1500.0:
            alerts.append({
                "id": "latency_high",
                "severity": "warning",
                "title": "Slow API Response Time",
                "message": f"Rolling average API latency is {avg_ms:.0f} ms.",
                "timestamp": now_iso,
            })

        unhealthy = lb_stats.get("unhealthy_count", 0)
        if unhealthy > 0:
            alerts.append({
                "id": "upstream_unhealthy",
                "severity": "critical",
                "title": "Unhealthy Backend Node Detected",
                "message": f"{unhealthy} backend upstream instance(s) removed from load balancer rotation.",
                "timestamp": now_iso,
            })

        if rpm >= int(settings.rate_limit_rpm * 0.75) or shed > 0 or rate_limited > 0:
            alerts.append({
                "id": "traffic_spike",
                "severity": "warning",
                "title": "Traffic Spike Protection Active",
                "message": (
                    f"{rpm} req/min observed "
                    f"({rate_limited} rate-limited, {shed} shed)."
                ),
                "timestamp": now_iso,
            })

        return alerts


_TELEMETRY_LOCK = threading.Lock()
_TELEMETRY: Optional[TelemetryService] = None


def get_telemetry_service() -> TelemetryService:
    global _TELEMETRY
    if _TELEMETRY is None:
        with _TELEMETRY_LOCK:
            if _TELEMETRY is None:
                _TELEMETRY = TelemetryService()
    return _TELEMETRY
