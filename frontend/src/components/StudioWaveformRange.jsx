import React, { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';

/**
 * Interactive visual waveform range selector with 0.1s precision and Web Audio slice preview.
 */
export default function StudioWaveformRange({
  peaks = [],
  durationSec = 30,
  startSec = 0,
  endSec = 10,
  audioUrl = '',
  onChangeRange,
  onBeforePreview,
  stopToken = 0,
  label = 'Select Time Range on Waveform',
}) {
  const trackRef = useRef(null);
  const canvasRef = useRef(null);
  const audioCtxRef = useRef(null);
  const sourceRef = useRef(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const safeDur = Math.max(1, Number(durationSec) || 1);
  const clampedStart = Math.max(0, Math.min(Number(startSec) || 0, safeDur - 0.5));
  const clampedEnd = Math.max(clampedStart + 0.5, Math.min(Number(endSec) || safeDur, safeDur));

  const startPct = (clampedStart / safeDur) * 100;
  const endPct = (clampedEnd / safeDur) * 100;

  // Draw waveform peaks with highlighted selected window
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 500;
    const h = canvas.clientHeight || 64;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const bins = Array.isArray(peaks) && peaks.length > 0 ? peaks : Array(120).fill(0.35);
    const step = w / bins.length;
    const barW = Math.max(1.5, step * 0.65);
    const midY = h / 2;

    for (let i = 0; i < bins.length; i++) {
      const pct = (i / bins.length) * 100;
      const inRange = pct >= startPct && pct <= endPct;
      const barH = Math.max(4, Math.min(1, bins[i]) * (h - 10));
      ctx.fillStyle = inRange ? '#FACC15' : 'rgba(139, 92, 246, 0.35)';
      ctx.beginPath();
      ctx.roundRect(i * step, midY - barH / 2, barW, barH, Math.min(2, barW / 2));
      ctx.fill();
    }
  }, [peaks, startPct, endPct]);

  const stopPreview = () => {
    if (sourceRef.current) {
      try {
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    setPreviewPlaying(false);
  };

  useEffect(() => {
    if (stopToken > 0) stopPreview();
  }, [stopToken]);

  useEffect(() => {
    return () => {
      stopPreview();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const togglePreviewSlice = async () => {
    if (previewPlaying) {
      stopPreview();
      return;
    }
    if (!audioUrl) return;
    onBeforePreview?.();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      const resp = await fetch(audioUrl);
      const buf = await ctx.decodeAudioData(await resp.arrayBuffer());
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      const sliceLen = Math.max(0.4, Math.min(buf.duration - clampedStart, clampedEnd - clampedStart));
      src.onended = () => setPreviewPlaying(false);
      src.start(0, clampedStart, sliceLen);
      sourceRef.current = src;
      setPreviewPlaying(true);
    } catch {
      setPreviewPlaying(false);
    }
  };

  const clientXToSec = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * safeDur * 10) / 10;
  };

  const startHandleDrag = (mode) => (e) => {
    e.stopPropagation();
    e.preventDefault();
    const anchorSec = clientXToSec(e.clientX);

    const onMove = (me) => {
      const curSec = clientXToSec(me.clientX);
      if (mode === 'start') {
        const nextS = Math.max(0, Math.min(curSec, clampedEnd - 0.5));
        onChangeRange(Number(nextS.toFixed(1)), clampedEnd);
      } else if (mode === 'end') {
        const nextE = Math.min(safeDur, Math.max(curSec, clampedStart + 0.5));
        onChangeRange(clampedStart, Number(nextE.toFixed(1)));
      } else {
        const s = Math.min(anchorSec, curSec);
        const en = Math.max(s + 0.5, Math.min(safeDur, Math.max(anchorSec, curSec)));
        onChangeRange(Number(s.toFixed(1)), Number(en.toFixed(1)));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="rounded-2xl bg-[#0B0917] border border-white/[0.1] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[#DDD6FE] font-medium">{label}</span>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[#FACC15]">
            {clampedStart.toFixed(1)}s – {clampedEnd.toFixed(1)}s (
            {(clampedEnd - clampedStart).toFixed(1)}s)
          </span>
          {audioUrl && (
            <button
              type="button"
              onClick={togglePreviewSlice}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#7C3AED]/25 border border-[#8B5CF6]/45 px-3 py-1 text-[11px] font-semibold text-[#F5F3FF] hover:border-[#FACC15]/60"
            >
              {previewPlaying ? (
                <>
                  <Square className="w-3 h-3 text-[#FACC15]" /> Stop Preview
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 text-[#FACC15]" /> Preview Slice
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Interactive Waveform Scrubber */}
      <div
        ref={trackRef}
        onPointerDown={startHandleDrag('brush')}
        title="Drag across waveform or drag gold handles to pick exact start/end seconds"
        className="relative h-16 rounded-xl bg-[#121022] border border-white/[0.08] overflow-hidden cursor-crosshair select-none"
      >
        <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />

        {/* Selected Region Overlay */}
        <div
          style={{ left: `${startPct}%`, width: `${Math.max(1, endPct - startPct)}%` }}
          className="absolute top-0 bottom-0 bg-[#FACC15]/10 border-x-2 border-[#FACC15] pointer-events-none"
        />

        {/* Start Handle */}
        <div
          onPointerDown={startHandleDrag('start')}
          style={{ left: `calc(${startPct}% - 6px)` }}
          className="absolute top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center z-10"
          title={`Start: ${clampedStart.toFixed(1)}s`}
        >
          <div className="w-1.5 h-8 rounded-full bg-[#FACC15] shadow-[0_0_8px_rgba(250,204,21,0.9)]" />
        </div>

        {/* End Handle */}
        <div
          onPointerDown={startHandleDrag('end')}
          style={{ left: `calc(${endPct}% - 6px)` }}
          className="absolute top-0 bottom-0 w-3 cursor-ew-resize flex items-center justify-center z-10"
          title={`End: ${clampedEnd.toFixed(1)}s`}
        >
          <div className="w-1.5 h-8 rounded-full bg-[#FACC15] shadow-[0_0_8px_rgba(250,204,21,0.9)]" />
        </div>
      </div>
    </div>
  );
}
