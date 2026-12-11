"""
Launch a multi-instance CADENCE backend cluster with the intelligent reverse-proxy
load balancer on Windows or Linux using the shared SQLite WAL database and media dirs.

Usage:
    python scale_cluster.py --workers 3 --port 8000 --strategy workload_aware
"""
from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import time
from typing import List


def main() -> None:
    parser = argparse.ArgumentParser(description="Run scaled CADENCE multi-instance cluster")
    parser.add_argument("--workers", type=int, default=2, help="Number of backend worker instances")
    parser.add_argument("--port", type=int, default=8000, help="Load balancer public gateway port")
    parser.add_argument("--base-worker-port", type=int, default=8001, help="Starting port for backend workers")
    parser.add_argument(
        "--strategy",
        default="workload_aware",
        choices=["workload_aware", "least_connections", "round_robin"],
        help="Load balancing routing policy",
    )
    args = parser.parse_args()

    procs: List[subprocess.Popen] = []
    upstream_urls: List[str] = []

    try:
        for i in range(args.workers):
            w_port = args.base_worker_port + i
            w_url = f"http://127.0.0.1:{w_port}"
            upstream_urls.append(w_url)
            env = os.environ.copy()
            env["PORT"] = str(w_port)
            env["INSTANCE_ID"] = f"cadence-worker-{i + 1}"
            cmd = [
                sys.executable,
                "-u",
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(w_port),
            ]
            print(f"[CLUSTER] Starting {env['INSTANCE_ID']} on {w_url}")
            procs.append(subprocess.Popen(cmd, env=env))

        time.sleep(1.5)

        lb_env = os.environ.copy()
        lb_env["PORT"] = str(args.port)
        lb_env["LB_STRATEGY"] = args.strategy
        lb_env["UPSTREAM_BACKENDS"] = ",".join(upstream_urls)
        lb_cmd = [
            sys.executable,
            "-u",
            "-m",
            "uvicorn",
            "app.load_balancer_app:gateway_app",
            "--host",
            "0.0.0.0",
            "--port",
            str(args.port),
        ]
        print(
            f"[CLUSTER] Starting Load Balancer Gateway on http://0.0.0.0:{args.port} "
            f"(strategy={args.strategy}, upstreams={len(upstream_urls)})"
        )
        procs.append(subprocess.Popen(lb_env and lb_cmd, env=lb_env))

        while all(p.poll() is None for p in procs):
            time.sleep(1.0)
    except KeyboardInterrupt:
        print("\n[CLUSTER] Shutting down cluster...")
    finally:
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    main()
