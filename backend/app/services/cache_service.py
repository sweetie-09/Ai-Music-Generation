from __future__ import annotations

import hashlib
import json
import threading
import time
from collections import OrderedDict
from typing import Any, Callable, Dict, Optional, Tuple


class ScopedTTLCache:
    """
    Thread-safe bounded LRU+TTL cache with explicit key namespaces so user-scoped
    data (libraries, dashboards, preferences, jobs) can NEVER leak across users.
    """

    def __init__(self, max_entries: int = 1024, default_ttl: float = 30.0) -> None:
        self._max_entries = max(32, max_entries)
        self._default_ttl = max(1.0, default_ttl)
        self._lock = threading.RLock()
        self._store: OrderedDict[str, Tuple[float, Any]] = OrderedDict()
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._invalidations = 0

    @staticmethod
    def user_scope(user_id: Optional[int]) -> str:
        return f"user:{int(user_id)}" if user_id is not None else "user:anon"

    @staticmethod
    def build_key(scope: str, namespace: str, params: Optional[Dict[str, Any]] = None) -> str:
        if params:
            raw = json.dumps(params, sort_keys=True, separators=(",", ":"), default=str)
            digest = hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]
            return f"{scope}:{namespace}:{digest}"
        return f"{scope}:{namespace}"

    def get(self, key: str) -> Optional[Any]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self._misses += 1
                return None
            expires_at, value = entry
            if expires_at <= now:
                del self._store[key]
                self._misses += 1
                return None
            self._store.move_to_end(key)
            self._hits += 1
            return value

    def set(self, key: str, value: Any, ttl: Optional[float] = None) -> None:
        expires_at = time.monotonic() + (ttl if ttl is not None else self._default_ttl)
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = (expires_at, value)
            while len(self._store) > self._max_entries:
                self._store.popitem(last=False)
                self._evictions += 1

    def get_or_set(
        self,
        key: str,
        loader: Callable[[], Any],
        ttl: Optional[float] = None,
    ) -> Any:
        cached = self.get(key)
        if cached is not None:
            return cached
        value = loader()
        if value is not None:
            self.set(key, value, ttl=ttl)
        return value

    def invalidate_prefix(self, prefix: str) -> int:
        removed = 0
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for k in keys:
                del self._store[k]
                removed += 1
            self._invalidations += removed
        return removed

    def invalidate_user(self, user_id: Optional[int]) -> int:
        return self.invalidate_prefix(f"{self.user_scope(user_id)}:")

    def clear(self) -> int:
        with self._lock:
            count = len(self._store)
            self._store.clear()
            self._invalidations += count
            return count

    def stats(self) -> Dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            expired = [k for k, (exp, _) in self._store.items() if exp <= now]
            for k in expired:
                del self._store[k]
            total = self._hits + self._misses
            hit_rate = round((self._hits / total) * 100.0, 2) if total > 0 else 0.0
            return {
                "entries": len(self._store),
                "max_entries": self._max_entries,
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "invalidations": self._invalidations,
                "hit_rate_pct": hit_rate,
            }


_CACHE: Optional[ScopedTTLCache] = None
_CACHE_LOCK = threading.Lock()


def get_cache_service() -> ScopedTTLCache:
    global _CACHE
    if _CACHE is None:
        with _CACHE_LOCK:
            if _CACHE is None:
                _CACHE = ScopedTTLCache(max_entries=1024, default_ttl=30.0)
    return _CACHE
