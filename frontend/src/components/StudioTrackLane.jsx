import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  GripVertical,
  Volume2,
  VolumeX,
  Headphones,
  Trash2,
  Music,
  Drum,
  Guitar,
  Piano,
  Waves,
  MoveHorizontal,
} from 'lucide-react';

const STEM_STYLES = {
  full: {
    label: 'Full Mix',
    badge: 'bg-[#7C3AED]/25 text-[#DDD6FE] border-[#8B5CF6]/45',
    bar: '#A78BFA',
    barMuted: 'rgba(167, 139, 250, 0.25)',
    Icon: Music,
  },
  piano: {
    label: 'Piano',
    badge: 'bg-[#FACC15]/15 text-[#FDE047] border-[#FACC15]/40',
    bar: '#FACC15',
    barMuted: 'rgba(250, 204, 21, 0.22)',
    Icon: Piano,
  },
  drums: {
    label: 'Drums',
    badge: 'bg-[#F59E0B]/18 text-[#FCD34D] border-[#F59E0B]/40',
    bar: '#FBBF24',
    barMuted: 'rgba(251, 191, 36, 0.22)',
    Icon: Drum,
  },
  bass: {
    label: 'Bass',
    badge: 'bg-[#9333EA]/22 text-[#E9D5FF] border-[#A855F7]/40',
    bar: '#C084FC',
    barMuted: 'rgba(192, 132, 252, 0.22)',
    Icon: Waves,
  },
  guitar: {
    label: 'Guitar',
    badge: 'bg-[#EAB308]/16 text-[#FEF08A] border-[#EAB308]/40',
    bar: '#FDE047',
    barMuted: 'rgba(253, 224, 71, 0.22)',
    Icon: Guitar,
  },
  other: {
    label: 'Synth / Other',
    badge: 'bg-[#8B5CF6]/22 text-[#DDD6FE] border-[#8B5CF6]/40',
    bar: '#8B5CF6',
    barMuted: 'rgba(139, 92, 246, 0.22)',
    Icon: Music,
  },
  vocals: {
    label: 'Vocals',
    badge: 'bg-[#FACC15]/20 text-[#FEF08A] border-[#FACC15]/45',
    bar: '#FACC15',
    barMuted: 'rgba(250, 204, 21, 0.22)',
    Icon: Waves,
  },
  voice: {
    label: 'AI Voice',
    badge: 'bg-[#FACC15]/20 text-[#FEF08A] border-[#FACC15]/45',
    bar: '#FACC15',
    barMuted: 'rgba(250, 204, 21, 0.22)',
    Icon: Waves,
  },
  instrumental: {
    label: 'Instrumental',
    badge: 'bg-[#7C3AED]/25 text-[#DDD6FE] border-[#8B5CF6]/45',
    bar: '#A78BFA',
    barMuted: 'rgba(167, 139, 250, 0.22)',
    Icon: Music,
  },
};

function formatSec(ms) {
  const sec = Math.max(0, (ms || 0) / 1000);
  return `${sec.toFixed(1)}s`;
}

export default function StudioTrackLane({
  clip,
  index,
  timelineDurationMs,
  playheadMs,
  isEffectivelyMuted,
  isSelected,
  onSelect,
  onToggleMute,
  onToggleSolo,
  onVolumeChange,
  onVolumeCommit,
  onOffsetChange,
  onOffsetCommit,
  onRemove,
  onLaneDragStart,
  onLaneDragOver,
  onLaneDrop,
}) {
  const stemKey = (clip.stemName || 'full').toLowerCase();
  const style = STEM_STYLES[stemKey] || STEM_STYLES.other;
  const StemIcon = style.Icon;

  const laneRef = useRef(null);
  const canvasRef = useRef(null);
  const [isDraggingClip, setIsDraggingClip] = useState(false);

  const trimStart = Math.max(0, clip.trimStartMs || 0);
  const trimEnd = clip.trimEndMs != null ? Math.min(clip.durationMs, clip.trimEndMs) : clip.durationMs;
  const activeClipDurationMs = Math.max(250, trimEnd - trimStart);

  // Proportional positioning on timeline
  const safeTimelineMs = Math.max(timelineDurationMs || 10000, 1000);
  const leftPct = Math.min(95, Math.max(0, ((clip.startMs || 0) / safeTimelineMs) * 100));
  const widthPct = Math.min(100 - leftPct, Math.max(4, (activeClipDurationMs / safeTimelineMs) * 100));

  // Slice waveform peaks corresponding to [trimStartMs, trimEndMs]
  const visiblePeaks = useMemo(() => {
    const peaks = Array.isArray(clip.peaks) && clip.peaks.length > 0 ? clip.peaks : Array(80).fill(0.35);
    const total = Math.max(1, clip.durationMs || 1);
    const startIdx = Math.max(0, Math.floor((trimStart / total) * peaks.length));
    const endIdx = Math.max(startIdx + 1, Math.ceil((trimEnd / total) * peaks.length));
    return peaks.slice(startIdx, endIdx);
  }, [clip.peaks, clip.durationMs, trimStart, trimEnd]);

  // Draw real waveform peaks inside clip box (no continuous rAF overhead)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 56;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const count = visiblePeaks.length;
    if (count === 0) return;

    const step = w / count;
    const barW = Math.max(1.5, step * 0.65);
    const midY = h / 2;
    const gainScale = Math.min(1.3, Math.max(0.12, clip.volume ?? 1));

    // Calculate progress within this clip for dual-tone fill
    const clipStart = clip.startMs || 0;
    const clipProgress =
      playheadMs <= clipStart
        ? 0
        : playheadMs >= clipStart + activeClipDurationMs
        ? 1
        : (playheadMs - clipStart) / activeClipDurationMs;

    for (let i = 0; i < count; i++) {
      const amp = Math.max(0.06, Math.min(1, visiblePeaks[i] * gainScale));
      const barH = Math.max(3, amp * (h - 10));
      const x = i * step;
      const barPct = i / count;

      if (isEffectivelyMuted) {
        ctx.fillStyle = style.barMuted;
      } else if (barPct <= clipProgress && playheadMs > clipStart) {
        ctx.fillStyle = '#FACC15';
      } else {
        ctx.fillStyle = style.bar;
      }

      const radius = Math.min(2, barW / 2);
      ctx.beginPath();
      ctx.roundRect(x, midY - barH / 2, barW, barH, radius);
      ctx.fill();
    }
  }, [visiblePeaks, clip.volume, clip.startMs, activeClipDurationMs, playheadMs, isEffectivelyMuted, style]);

  // Horizontal clip drag handler on timeline track
  const handleClipPointerDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect?.(clip.id);

    const laneEl = laneRef.current;
    if (!laneEl) return;

    const laneRect = laneEl.getBoundingClientRect();
    const startX = e.clientX;
    const initialStartMs = clip.startMs || 0;
    let moved = false;

    setIsDraggingClip(true);

    const onPointerMove = (moveEvt) => {
      const deltaPx = moveEvt.clientX - startX;
      if (Math.abs(deltaPx) > 2) moved = true;
      const deltaMs = (deltaPx / Math.max(120, laneRect.width)) * safeTimelineMs;
      const nextMs = Math.max(0, Math.round((initialStartMs + deltaMs) / 100) * 100);
      onOffsetChange(clip.id, nextMs);
    };

    const onPointerUp = () => {
      setIsDraggingClip(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (moved) {
        onOffsetCommit?.();
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  // Global playhead line relative to lane
  const playheadPct = Math.min(100, Math.max(0, ((playheadMs || 0) / safeTimelineMs) * 100));

  return (
    <div
      draggable
      onDragStart={(e) => onLaneDragStart?.(e, index)}
      onDragOver={(e) => onLaneDragOver?.(e, index)}
      onDrop={(e) => onLaneDrop?.(e, index)}
      onClick={() => onSelect?.(clip.id)}
      className={`group rounded-2xl border transition-colors ${
        isSelected
          ? 'bg-[#191433] border-[#FACC15]/50 shadow-[0_0_20px_rgba(250,204,21,0.12)]'
          : 'bg-[#121022]/90 border-white/[0.08] hover:border-[#8B5CF6]/40'
      }`}
    >
      <div className="flex flex-col lg:flex-row">
        {/* Left Mixer Controls */}
        <div className="w-full lg:w-[310px] shrink-0 p-3.5 border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                title="Drag lane vertically to reorder"
                className="cursor-grab active:cursor-grabbing text-[#9B96B0] hover:text-[#FACC15] p-1 rounded"
              >
                <GripVertical className="w-4 h-4" />
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${style.badge}`}
              >
                <StemIcon className="w-3 h-3" />
                {style.label}
              </span>
              <span className="text-xs text-[#F5F3FF] font-medium truncate" title={clip.title}>
                {clip.title}
              </span>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(clip.id);
              }}
              title="Remove stem from timeline"
              className="p-1.5 rounded-lg text-[#9B96B0] hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Mute / Solo / Volume row */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute(clip.id);
              }}
              title="Mute stem"
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                clip.muted
                  ? 'bg-rose-500/20 text-rose-300 border-rose-400/50'
                  : 'bg-white/[0.05] text-[#9B96B0] border-white/[0.08] hover:text-[#F5F3FF]'
              }`}
            >
              M
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSolo(clip.id);
              }}
              title="Solo stem"
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors inline-flex items-center gap-1 ${
                clip.solo
                  ? 'bg-[#FACC15] text-[#121022] border-[#FACC15]'
                  : 'bg-white/[0.05] text-[#9B96B0] border-white/[0.08] hover:text-[#F5F3FF]'
              }`}
            >
              <Headphones className="w-3 h-3" />S
            </button>

            <div className="flex items-center gap-2 flex-1 min-w-0 pl-1">
              {isEffectivelyMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
              )}
              <input
                type="range"
                min={0}
                max={150}
                step={5}
                value={Math.round((clip.volume ?? 1) * 100)}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onVolumeChange(clip.id, Number(e.target.value) / 100)}
                onMouseUp={() => onVolumeCommit?.()}
                onTouchEnd={() => onVolumeCommit?.()}
                className="ns-range flex-1 min-w-0"
              />
              <span className="text-[11px] font-mono text-[#DDD6FE] w-9 text-right shrink-0">
                {Math.round((clip.volume ?? 1) * 100)}%
              </span>
            </div>
          </div>
        </div>

        {/* Right Timeline Region & Draggable Clip */}
        <div
          ref={laneRef}
          className="relative flex-1 min-h-[82px] bg-[#0B0917] rounded-b-2xl lg:rounded-b-none lg:rounded-r-2xl overflow-hidden px-1 py-2 select-none"
        >
          {/* Subtle grid lines */}
          <div
            className="absolute inset-0 pointer-events-none opacity-20"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px)',
              backgroundSize: '10% 100%',
            }}
          />

          {/* Draggable Clip Container */}
          <div
            onPointerDown={handleClipPointerDown}
            style={{
              left: `${leftPct}%`,
              width: `${widthPct}%`,
            }}
            title="Drag horizontally to reposition clip timing on timeline"
            className={`absolute top-2 bottom-2 rounded-xl border px-2 py-1 flex flex-col justify-between cursor-grab active:cursor-grabbing transition-shadow ${
              isDraggingClip
                ? 'border-[#FACC15] bg-[#241B47] shadow-[0_0_16px_rgba(250,204,21,0.28)]'
                : isEffectivelyMuted
                ? 'border-white/10 bg-[#161229]/70 opacity-60'
                : 'border-[#8B5CF6]/45 bg-[#1C1638]/90 hover:border-[#FACC15]/60'
            }`}
          >
            <div className="flex items-center justify-between text-[10px] text-[#DDD6FE]/80 pointer-events-none">
              <span className="inline-flex items-center gap-1 truncate font-medium">
                <MoveHorizontal className="w-2.5 h-2.5 text-[#FACC15]" />
                +{formatSec(clip.startMs)}
              </span>
              <span className="font-mono text-[#9B96B0] shrink-0">
                {formatSec(trimStart)}–{formatSec(trimEnd)}
              </span>
            </div>

            <canvas ref={canvasRef} className="w-full h-11 block pointer-events-none" />
          </div>

          {/* Global Playhead Marker */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="absolute top-0 bottom-0 w-[2px] bg-[#FACC15] shadow-[0_0_8px_rgba(250,204,21,0.8)] pointer-events-none z-10"
          />
        </div>
      </div>
    </div>
  );
}
