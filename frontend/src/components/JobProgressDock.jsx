import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Loader2, Play, Sparkles, X } from 'lucide-react';

export default function JobProgressDock({
  jobs = [],
  hasFloatingPlayer = false,
  onPlayResultTrack,
  onDismissJob,
}) {
  if (!jobs || jobs.length === 0) return null;

  return (
    <div
      className={`fixed right-4 z-40 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 pointer-events-none ${
        hasFloatingPlayer ? 'bottom-24 lg:bottom-24' : 'bottom-6'
      }`}
    >
      <AnimatePresence>
        {jobs.map((job) => {
          const isDone = job.status === 'completed';
          const isFailed = job.status === 'failed';
          const resultTrack = job.result?.track || null;
          const pct = Math.max(4, Math.min(100, Number(job.progress || 0)));

          return (
            <motion.div
              key={job.job_id}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="c-card pointer-events-auto rounded-2xl p-3.5 shadow-2xl backdrop-blur-xl"
            >
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 shrink-0">
                  {isDone ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : isFailed ? (
                    <AlertCircle className="h-4 w-4 text-rose-500" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin c-text-accent" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="c-text flex items-center gap-1.5 text-xs font-semibold truncate">
                      <Sparkles className="h-3 w-3 c-text-accent shrink-0" />
                      {resultTrack?.title || job.label || 'Generating AI Music'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissJob?.(job.job_id)}
                      className="c-text-muted hover:c-text rounded-full p-0.5 transition"
                      aria-label="Dismiss notification"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="c-text-muted text-[11px] leading-snug">
                    {isFailed
                      ? job.error_message || 'Generation failed'
                      : isDone
                      ? 'Ready in your library'
                      : `${job.stage || 'Processing...'} (${pct}%)`}
                  </p>

                  {!isDone && !isFailed && (
                    <div className="c-progress-track h-1.5 w-full overflow-hidden rounded-full">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#059669] via-[#10B981] to-[#84CC16] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}

                  {isDone && resultTrack && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => onPlayResultTrack?.(resultTrack, job.job_id)}
                        className="ns-btn-yellow px-3 py-1 text-[11px]"
                      >
                        <Play className="h-3 w-3" />
                        Play Track
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
