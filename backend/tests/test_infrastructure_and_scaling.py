from __future__ import annotations

import asyncio
import concurrent.futures
import os
import sys
import tempfile
from pathlib import Path

_TMP_DIR = Path(tempfile.mkdtemp(prefix="cadence_infra_test_"))
os.environ["DATABASE_PATH"] = str(_TMP_DIR / "infra_test.db")
os.environ["GENERATED_MUSIC_DIR"] = str(_TMP_DIR / "generated_music")
os.environ["COVER_ART_DIR"] = str(_TMP_DIR / "cover_art")
os.environ["CHROMA_PERSIST_DIR"] = str(_TMP_DIR / "chroma_db")
os.environ["FAISS_INDEX_DIR"] = str(_TMP_DIR / "faiss_index")
os.environ["AVATARS_DIR"] = str(_TMP_DIR / "avatars")
os.environ["STUDIO_STEMS_DIR"] = str(_TMP_DIR / "studio_stems")
os.environ["ALLOW_LOCAL_EMBEDDING_FALLBACK"] = "true"
os.environ.setdefault("EMBEDDING_OFFLINE_ONLY", "true")
os.environ["AI_QUEUE_WORKERS"] = "3"
os.environ["DB_POOL_MIN"] = "2"
os.environ["DB_POOL_MAX"] = "12"

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import httpx
from fastapi import FastAPI
from app.database.db import get_connection, get_pool, init_db
from app.load_balancer_app import create_gateway_app
from app.main import app, lifespan
from app.services.cache_service import get_cache_service
from app.services.job_queue import TransientJobError, get_job_queue
from app.services.load_balancer import LoadBalancerPool


async def test_gateway_routing_and_failover() -> None:
    # Two real lightweight ASGI apps acting as distinct backend nodes
    node_a = FastAPI()
    node_b = FastAPI()
    node_b_state = {"healthy": True}

    @node_a.get("/api/ping")
    def ping_a():
        return {"node": "a"}

    @node_a.get("/api/health/node")
    def health_a():
        return {
            "success": True,
            "data": {
                "instance_id": "node-a",
                "system": {"cpu_percent": 15.0, "memory_percent": 30.0},
                "queue": {"total_in_flight": 0},
            },
        }

    @node_b.get("/api/ping")
    def ping_b():
        if not node_b_state["healthy"]:
            return httpx.Response(502)
        return {"node": "b"}

    @node_b.get("/api/health/node")
    def health_b():
        if not node_b_state["healthy"]:
            from fastapi import HTTPException
            raise HTTPException(status_code=503, detail="down")
        return {
            "success": True,
            "data": {
                "instance_id": "node-b",
                "system": {"cpu_percent": 20.0, "memory_percent": 35.0},
                "queue": {"total_in_flight": 0},
            },
        }

    # Test pool selection strategies directly
    pool = LoadBalancerPool(
        upstreams=["http://node-a", "http://node-b"],
        strategy="round_robin",
        failure_threshold=2,
        recovery_cooldown_sec=30.0,
    )
    n1 = pool.select_node()
    pool.release_node(n1.url, success=True, duration_ms=12.0)
    n2 = pool.select_node()
    pool.release_node(n2.url, success=True, duration_ms=14.0)
    assert {n1.url, n2.url} == {"http://node-a", "http://node-b"}

    # Test workload_aware routes to lower-load node
    pool.set_strategy("workload_aware")
    pool._nodes["http://node-a"].cpu_percent = 12.0
    pool._nodes["http://node-a"].active_connections = 0
    pool._nodes["http://node-b"].cpu_percent = 85.0
    pool._nodes["http://node-b"].active_connections = 4
    chosen = pool.select_node()
    assert chosen.url == "http://node-a"
    pool.release_node(chosen.url, success=True, duration_ms=10.0)

    # Test automatic ejection of unhealthy node
    pool.release_node("http://node-b", success=False, error="connection refused")
    pool.release_node("http://node-b", success=False, error="connection refused")
    snap = pool.snapshot()
    assert snap["healthy_count"] == 1
    assert snap["unhealthy_count"] == 1
    for _ in range(5):
        sel = pool.select_node()
        assert sel.url == "http://node-a"
        pool.release_node(sel.url, success=True, duration_ms=8.0)

    # Verify gateway proxy fails over cleanly when mock transport routes node-a & node-b
    gateway = create_gateway_app(pool_override=LoadBalancerPool(
        upstreams=["http://node-a", "http://node-b"],
        strategy="round_robin",
        failure_threshold=1,
    ))
    transport_a = httpx.ASGITransport(app=node_a)
    transport_b = httpx.ASGITransport(app=node_b)

    async def route_handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "node-a":
            return await transport_a.handle_async_request(request)
        if not node_b_state["healthy"]:
            raise httpx.ConnectError("node-b unreachable", request=request)
        return await transport_b.handle_async_request(request)

    async with httpx.ASGITransport(app=gateway):
        gateway.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(route_handler))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=gateway), base_url="http://gw") as gw_client:
            r1 = await gw_client.get("/api/ping")
            r2 = await gw_client.get("/api/ping")
            assert r1.status_code == 200 and r2.status_code == 200
            assert r1.headers.get("X-Load-Balanced-By") == "cadence-gateway"
            assert {r1.json()["node"], r2.json()["node"]} == {"a", "b"}

            # Take node-b down -> gateway automatically fails over and stops routing to node-b
            node_b_state["healthy"] = False
            for _ in range(4):
                ok_res = await gw_client.get("/api/ping")
                assert ok_res.status_code == 200
                assert ok_res.json()["node"] == "a"
        await gateway.state.http_client.aclose()

    print("[PASS] Load balancer strategies, health ejection & gateway failover")


async def run_infra_tests() -> None:
    await test_gateway_routing_and_failover()

    async with lifespan(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://testserver", timeout=30.0
        ) as client:
            # 1. Register first user (automatically promoted to admin) and second standard user
            r_admin = await client.post(
                "/api/auth/register",
                json={"username": "admin_tester", "password": "Password123!"},
            )
            assert r_admin.status_code == 200, r_admin.text
            admin_data = r_admin.json()["data"]
            admin_token = admin_data["token"]
            assert admin_data["user"]["role"] == "admin"

            r_user = await client.post(
                "/api/auth/register",
                json={"username": "regular_creator", "password": "Password123!"},
            )
            assert r_user.status_code == 200, r_user.text
            user_data = r_user.json()["data"]
            user_token = user_data["token"]
            assert user_data["user"]["role"] == "user"
            print("[PASS] Role-based auth initialization (admin vs standard user)")

            # 2. Verify non-admin is strictly blocked (403) from monitoring endpoints
            r_forbid = await client.get(
                "/api/admin/metrics",
                headers={"Authorization": f"Bearer {user_token}"},
            )
            assert r_forbid.status_code == 403
            r_unauth = await client.get("/api/admin/metrics")
            assert r_unauth.status_code == 401
            print("[PASS] Admin-only monitoring endpoints enforce 401/403 RBAC")

            # 3. DB Connection Pool concurrent stress test
            def _db_worker(idx: int) -> int:
                with get_connection() as conn:
                    return int(conn.execute("SELECT ?", (idx,)).fetchone()[0])

            with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
                results = list(ex.map(_db_worker, range(40)))
            assert results == list(range(40))
            pool_stats = get_pool().stats()
            assert pool_stats["in_use"] == 0
            assert pool_stats["total_checkouts"] >= 40
            print(f"[PASS] SQLite WAL Connection Pool ({pool_stats['created_connections']} conns, {pool_stats['total_checkouts']} checkouts)")

            # 4. Idempotent & Concurrent AI Music Generation Jobs + Cross-User Isolation
            idem = "test-idem-key-001"
            j_res1 = await client.post(
                "/api/jobs/music/generate",
                headers={
                    "Authorization": f"Bearer {admin_token}",
                    "X-Idempotency-Key": idem,
                },
                json={
                    "mood": "Relaxed",
                    "genre": "Lo-Fi",
                    "tempo": 88,
                    "instruments": ["Piano", "Soft Drums"],
                    "duration": 10,
                    "prompt": "Warm rainy window lofi piano",
                },
            )
            assert j_res1.status_code == 202, j_res1.text
            job1 = j_res1.json()["data"]["job"]
            assert j_res1.json()["data"]["deduplicated"] is False

            # Duplicate request with same X-Idempotency-Key returns same job_id cleanly
            j_res_dup = await client.post(
                "/api/jobs/music/generate",
                headers={
                    "Authorization": f"Bearer {admin_token}",
                    "X-Idempotency-Key": idem,
                },
                json={
                    "mood": "Relaxed",
                    "genre": "Lo-Fi",
                    "tempo": 88,
                    "instruments": ["Piano", "Soft Drums"],
                    "duration": 10,
                    "prompt": "Warm rainy window lofi piano",
                },
            )
            assert j_res_dup.status_code == 202
            assert j_res_dup.json()["data"]["deduplicated"] is True
            assert j_res_dup.json()["data"]["job"]["job_id"] == job1["job_id"]

            # Second independent user submits concurrent music generation job
            j_res_user = await client.post(
                "/api/jobs/music/generate",
                headers={"Authorization": f"Bearer {user_token}"},
                json={
                    "mood": "Cinematic",
                    "genre": "Orchestral",
                    "tempo": 100,
                    "instruments": ["Violin", "Cello"],
                    "duration": 10,
                    "prompt": "Epic mountain sunrise strings",
                },
            )
            assert j_res_user.status_code == 202
            job2 = j_res_user.json()["data"]["job"]
            assert job2["job_id"] != job1["job_id"]

            # Cross-user job isolation check
            r_cross = await client.get(
                f"/api/jobs/{job1['job_id']}",
                headers={"Authorization": f"Bearer {user_token}"},
            )
            assert r_cross.status_code == 403

            # Wait for both concurrent user jobs to complete
            done_jobs = {}
            for _ in range(45):
                for tok, jid in ((admin_token, job1["job_id"]), (user_token, job2["job_id"])):
                    if jid in done_jobs:
                        continue
                    jr = await client.get(
                        f"/api/jobs/{jid}",
                        headers={"Authorization": f"Bearer {tok}"},
                    )
                    assert jr.status_code == 200
                    st = jr.json()["data"]["job"]
                    if st["status"] == "completed":
                        done_jobs[jid] = st
                    elif st["status"] == "failed":
                        raise AssertionError(f"Job {jid} failed: {st['error_message']}")
                if len(done_jobs) == 2:
                    break
                await asyncio.sleep(0.25)

            assert len(done_jobs) == 2, f"Concurrent jobs did not finish in time: {done_jobs}"
            assert done_jobs[job1["job_id"]]["result"]["track"]["id"] is not None
            assert done_jobs[job2["job_id"]]["result"]["track"]["id"] is not None
            print("[PASS] Concurrent multi-user AI jobs, idempotency deduplication & job isolation")

            # 5. User-isolated Cache verification (dashboards strictly separated per user)
            d_admin_1 = await client.get(
                "/api/dashboard",
                headers={"Authorization": f"Bearer {admin_token}"},
            )
            d_user_1 = await client.get(
                "/api/dashboard",
                headers={"Authorization": f"Bearer {user_token}"},
            )
            assert d_admin_1.json()["data"]["recent_tracks"][0]["user_id"] == admin_data["user"]["id"]
            assert d_user_1.json()["data"]["recent_tracks"][0]["user_id"] == user_data["user"]["id"]
            # Second hit served cleanly from isolated cache
            d_admin_2 = await client.get(
                "/api/dashboard",
                headers={"Authorization": f"Bearer {admin_token}"},
            )
            assert d_admin_2.status_code == 200
            assert get_cache_service().stats()["hits"] >= 1
            print("[PASS] Scoped TTL Cache isolation & hit verification")

            # 6. Admin Monitoring Telemetry & Strategy Switching
            r_metrics = await client.get(
                "/api/admin/metrics",
                headers={"Authorization": f"Bearer {admin_token}"},
            )
            assert r_metrics.status_code == 200, r_metrics.text
            m_data = r_metrics.json()["data"]
            assert m_data["telemetry"]["requests_total"] > 0
            assert m_data["telemetry"]["system"]["cpu_cores"] >= 1
            assert m_data["queue"]["completed_jobs_total"] >= 2
            assert m_data["database_pool"]["max_size"] == 12
            assert m_data["load_balancer"]["healthy_count"] >= 1

            r_strat = await client.post(
                "/api/admin/load-balancer/strategy",
                headers={"Authorization": f"Bearer {admin_token}"},
                json={"strategy": "least_connections"},
            )
            assert r_strat.status_code == 200
            assert r_strat.json()["data"]["strategy"] == "least_connections"
            print("[PASS] Admin monitoring metrics & live LB strategy switching")

            # 7. Rate-limit & Traffic Guard header check
            assert r_metrics.headers.get("X-Cadence-Instance")
            assert r_metrics.headers.get("X-Response-Time-Ms")
            print("[PASS] TrafficGuard telemetry headers & rate limiter initialized")


if __name__ == "__main__":
    asyncio.run(run_infra_tests())
    print("\nALL INFRASTRUCTURE, LOAD BALANCING & SCALING TESTS PASSED.")
