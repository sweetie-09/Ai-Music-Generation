import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Layers,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { api } from '../services/api';

const STRATEGIES = [
  { id: 'workload_aware', label: 'Workload Aware (CPU + RAM + Queue + Active)' },
  { id: 'least_connections', label: 'Least Connections' },
  { id: 'round_robin', label: 'Round Robin' },
];

export default function AdminMonitoringPage() {
  const [metrics, setMetrics] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [actionMsg, setActionMsg] = useState('');
  const [newNodeUrl, setNewNodeUrl] = useState('');
  const [updatingStrategy, setUpdatingStrategy] = useState(false);

  const loadSnapshot = useCallback(async () => {
    try {
      const [mRes, jRes] = await Promise.all([
        api.getAdminMetrics(),
        api.getAdminJobs(25),
      ]);
      if (mRes?.data) setMetrics(mRes.data);
      if (jRes?.data?.jobs) setJobs(jRes.data.jobs);
      setError('');
      setForbidden(false);
    } catch (err) {
      if (err?.status === 403 || err?.status === 401) {
        setForbidden(true);
      }
      setError(err.message || 'Unable to load system monitoring telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
    if (forbidden) return undefined;
    const timer = setInterval(() => {
      void loadSnapshot();
    }, 3000);
    return () => clearInterval(timer);
  }, [loadSnapshot, forbidden]);

  const handleStrategyChange = async (strategy) => {
    setUpdatingStrategy(true);
    try {
      await api.updateLoadBalancerStrategy(strategy);
      setActionMsg(`Load balancer strategy updated to ${strategy}.`);
      await loadSnapshot();
    } catch (err) {
      setError(err.message);
    } finally {
      setUpdatingStrategy(false);
    }
  };

  const handleAddNode = async (e) => {
    e.preventDefault();
    const cleaned = newNodeUrl.trim();
    if (!cleaned) return;
    try {
      await api.registerUpstreamNode(cleaned);
      setNewNodeUrl('');
      setActionMsg(`Registered upstream instance ${cleaned}.`);
      await loadSnapshot();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemoveNode = async (url) => {
    try {
      await api.removeUpstreamNode(url);
      setActionMsg(`Removed upstream instance ${url}.`);
      await loadSnapshot();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearCache = async () => {
    try {
      const res = await api.clearAdminCache();
      setActionMsg(res?.message || 'Cache cleared.');
      await loadSnapshot();
    } catch (err) {
      setError(err.message);
    }
  };

  const tel = metrics?.telemetry || {};
  const sys = tel.system || {};
  const queue = metrics?.queue || {};
  const lb = metrics?.load_balancer || {};
  const dbPool = metrics?.database_pool || {};
  const cache = metrics?.cache || {};
  const alerts = metrics?.alerts || [];
  const workload = metrics?.workload_level || 'healthy';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="c-text-accent text-xs font-semibold uppercase tracking-[0.22em]">
            Admin Infrastructure Telemetry
          </span>
          <h2 className="c-text mt-1 flex items-center gap-2.5 font-display text-2xl font-bold sm:text-4xl">
            <ShieldCheck className="c-text-accent h-7 w-7" />
            System Health & Load Balancing
          </h2>
          <p className="c-text-muted mt-1 text-xs sm:text-sm">
            Live OS telemetry, backend node routing, AI compute queues, database pooling, and automatic alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider ${
              workload === 'critical'
                ? 'c-danger-box'
                : workload === 'elevated'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'c-chip'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Workload: {workload}
          </span>

          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="ns-btn-ghost text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5 c-text-accent" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="c-danger-box rounded-2xl px-4 py-3 text-xs font-medium">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="c-chip rounded-2xl px-4 py-2.5 text-xs font-medium flex items-center justify-between">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg('')} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Alerts Section */}
      {alerts.length > 0 ? (
        <div className="space-y-2">
          {alerts.map((al) => (
            <div
              key={al.id}
              className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-xs ${
                al.severity === 'critical'
                  ? 'c-danger-box'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <div className="flex-1">
                <span className="font-bold">{al.title}:</span> {al.message}
              </div>
            </div>
          ))}
        </div>
      ) : (
        !loading && (
          <div className="c-surface-soft flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-xs">
            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
            <span className="c-text-secondary">
              All cluster health checks passing. Zero overload or error alerts.
            </span>
          </div>
        )
      )}

      {/* Core Live Metrics Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ns-glass p-5 space-y-2">
          <div className="c-text-muted flex items-center justify-between text-xs">
            <span>Active Users / Requests</span>
            <Users className="c-text-accent h-4 w-4" />
          </div>
          <p className="c-text font-display text-2xl font-bold">
            {tel.active_users ?? 0} users · {tel.concurrent_requests ?? 0} live
          </p>
          <p className="c-text-muted text-[11px]">
            {tel.requests_per_min ?? 0} req/min · Peak concurrency: {tel.peak_concurrent_requests ?? 0}
          </p>
        </div>

        <div className="ns-glass p-5 space-y-2">
          <div className="c-text-muted flex items-center justify-between text-xs">
            <span>CPU & Memory</span>
            <Cpu className="c-text-accent h-4 w-4" />
          </div>
          <p className="c-text font-display text-2xl font-bold">
            {sys.cpu_percent ?? 0}% CPU · {sys.memory_percent ?? 0}% RAM
          </p>
          <p className="c-text-muted text-[11px]">
            Process RSS: {sys.process_rss_mb ?? 0} MB ({sys.cpu_cores ?? 1} cores)
          </p>
        </div>

        <div className="ns-glass p-5 space-y-2">
          <div className="c-text-muted flex items-center justify-between text-xs">
            <span>API Latency & Reliability</span>
            <Zap className="c-text-accent h-4 w-4" />
          </div>
          <p className="c-text font-display text-2xl font-bold">
            {tel.avg_response_ms ?? 0} ms avg
          </p>
          <p className="c-text-muted text-[11px]">
            P95: {tel.p95_response_ms ?? 0} ms · 5xx rate: {tel.error_rate_5xx_pct ?? 0}%
          </p>
        </div>

        <div className="ns-glass p-5 space-y-2">
          <div className="c-text-muted flex items-center justify-between text-xs">
            <span>AI Job Queue</span>
            <Layers className="c-text-accent h-4 w-4" />
          </div>
          <p className="c-text font-display text-2xl font-bold">
            {queue.queue_depth ?? 0} queued · {queue.active_jobs ?? 0} running
          </p>
          <p className="c-text-muted text-[11px]">
            Done: {queue.completed_jobs_total ?? 0} · Failed: {queue.failed_jobs_total ?? 0} · Retries: {queue.retries_total ?? 0}
          </p>
        </div>
      </div>

      {/* DB Pool & Cache Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="ns-glass p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="c-text-muted flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Database className="c-text-accent h-4 w-4" />
              Database Connection Pool (WAL)
            </div>
            <p className="c-text text-sm font-semibold">
              In Use: {dbPool.in_use ?? 0} / {dbPool.max_size ?? 16} · Idle: {dbPool.idle ?? 0}
            </p>
            <p className="c-text-muted text-xs">
              Checkouts: {dbPool.total_checkouts ?? 0} · Lock Retries: {dbPool.lock_retries ?? 0} · Avg Wait: {dbPool.avg_wait_ms ?? 0} ms
            </p>
          </div>
        </div>

        <div className="ns-glass p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="c-text-muted flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <HardDrive className="c-text-accent h-4 w-4" />
              User-Isolated Scoped Cache
            </div>
            <p className="c-text text-sm font-semibold">
              Hit Rate: {cache.hit_rate_pct ?? 0}% ({cache.entries ?? 0}/{cache.max_entries ?? 1024} keys)
            </p>
            <p className="c-text-muted text-xs">
              Hits: {cache.hits ?? 0} · Misses: {cache.misses ?? 0} · Deduplicated Jobs: {queue.deduplicated_total ?? 0}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClearCache}
            className="ns-btn-ghost shrink-0 text-xs"
          >
            Clear Cache
          </button>
        </div>
      </div>

      {/* Load Balancer & Upstream Nodes */}
      <section className="ns-glass p-5 space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="c-text flex items-center gap-2 font-display text-lg font-bold">
              <Server className="c-text-accent h-5 w-5" />
              Backend Nodes & Load Balancing ({lb.healthy_count ?? 1}/{lb.total_nodes ?? 1} Healthy)
            </h3>
            <p className="c-text-muted text-xs">
              Mode: {lb.mode || 'single_node_worker'} · Traffic automatically avoids unhealthy nodes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="lb-strategy-select" className="c-text-muted text-xs font-medium">
              Routing:
            </label>
            <select
              id="lb-strategy-select"
              value={lb.strategy || 'workload_aware'}
              disabled={updatingStrategy}
              onChange={(e) => handleStrategyChange(e.target.value)}
              className="c-input rounded-xl px-3 py-1.5 text-xs"
            >
              {STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="c-text-muted border-b border-[var(--cadence-border)]">
                <th className="py-2 pr-4">Instance</th>
                <th className="py-2 pr-4">Health</th>
                <th className="py-2 pr-4">Active</th>
                <th className="py-2 pr-4">CPU</th>
                <th className="py-2 pr-4">RAM</th>
                <th className="py-2 pr-4">Queue</th>
                <th className="py-2 pr-4">Latency</th>
                <th className="py-2 pr-4">Score</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cadence-border)]">
              {(lb.nodes || []).map((n) => (
                <tr key={n.url} className="c-text">
                  <td className="py-2.5 pr-4 font-mono text-[11px]">
                    <div className="font-semibold">{n.instance_id}</div>
                    <div className="c-text-muted">{n.url}</div>
                  </td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        n.healthy
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      {n.healthy ? 'Healthy' : 'Unhealthy'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 font-mono">{n.active_connections}</td>
                  <td className="py-2.5 pr-4 font-mono">{n.cpu_percent}%</td>
                  <td className="py-2.5 pr-4 font-mono">{n.memory_percent}%</td>
                  <td className="py-2.5 pr-4 font-mono">{n.queue_depth}</td>
                  <td className="py-2.5 pr-4 font-mono">{n.ema_response_ms} ms</td>
                  <td className="py-2.5 pr-4 font-mono">{n.workload_score}</td>
                  <td className="py-2.5 text-right">
                    {!n.is_local && (
                      <button
                        type="button"
                        onClick={() => handleRemoveNode(n.url)}
                        className="c-text-muted hover:text-rose-500 p-1"
                        title="Remove upstream node"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddNode} className="flex flex-wrap items-center gap-2 pt-2">
          <input
            type="url"
            value={newNodeUrl}
            onChange={(e) => setNewNodeUrl(e.target.value)}
            placeholder="Register upstream backend URL (e.g. http://127.0.0.1:8002)"
            className="c-input flex-1 min-w-[240px] rounded-xl px-3 py-2 text-xs"
          />
          <button type="submit" className="ns-btn-ghost text-xs">
            <Plus className="h-3.5 w-3.5 c-text-accent" />
            Add Node
          </button>
        </form>
      </section>

      {/* Recent Background Jobs */}
      <section className="ns-glass p-5 space-y-3">
        <h3 className="c-text font-display text-lg font-bold">
          Recent Background AI Jobs
        </h3>
        {jobs.length === 0 ? (
          <p className="c-text-muted text-xs">No background AI jobs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="c-text-muted border-b border-[var(--cadence-border)]">
                  <th className="py-2 pr-4">Job ID</th>
                  <th className="py-2 pr-4">Task</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Progress</th>
                  <th className="py-2 pr-4">Attempts</th>
                  <th className="py-2 pr-4">Worker</th>
                  <th className="py-2">Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cadence-border)]">
                {jobs.map((job) => (
                  <tr key={job.job_id} className="c-text">
                    <td className="py-2 pr-4 font-mono text-[11px]">{job.job_id}</td>
                    <td className="py-2 pr-4">{job.task_type}</td>
                    <td className="py-2 pr-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          job.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : job.status === 'failed'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-sky-500/15 text-sky-600 dark:text-sky-300'
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="py-2 pr-4 font-mono">{job.progress}%</td>
                    <td className="py-2 pr-4 font-mono">
                      {job.attempts}/{job.max_attempts}
                    </td>
                    <td className="py-2 pr-4 font-mono text-[11px]">{job.worker_id || '—'}</td>
                    <td className="py-2 c-text-muted max-w-xs truncate">{job.error_message || job.stage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
