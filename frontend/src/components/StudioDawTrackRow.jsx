import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Music,
  Piano,
  Drum,
  Guitar,
  Waves,
  Trash2,
  GripVertical,
  Sparkles,
} from 'lucide-react';

export const DAW_TRACK_COLORS = [
  {
    name: 'lime',
    accent: '#84CC16',
    clipBg: '#749F22',
    clipBorder: '#9CE034',
    waveColor: '#1E2D08',
    wavePlayed: '#F7FEE7',
  },
  {
    name: 'emerald',
    accent: '#10B981',
    clipBg: '#238361',
    clipBorder: '#34D399',
    waveColor: '#0A291E',
    wavePlayed: '#ECFDF5',
  },
  {
    name: 'cyan',
    accent: '#06B6D4',
    clipBg: '#19909C',
    clipBorder: '#22D3EE',
    waveColor: '#092B30',
    wavePlayed: '#ECFEFF',
  },
  {
    name: 'blue',
    accent: '#3B82F6',
    clipBg: '#2A5B96',
    clipBorder: '#60A5FA',
    waveColor: '#0E1F38',
    wavePlayed: '#EFF6FF',
  },
  {
    name: 'indigo',
    accent: '#6366F1',
    clipBg: '#3D3B94',
    clipBorder: '#818CF8',
    waveColor: '#16143D',
    wavePlayed: '#EEF2FF',
  },
  {
    name: 'purple',
    accent: '#C026D3',
    clipBg: '#9B278B',
    clipBorder: '#E879F9',
    waveColor: '#360931',
    wavePlayed: '#FDF4FF',
  },
];

function getStemIcon(stemName = '') {
  const s = stemName.toLowerCase();
  if (s.includes('piano')) return Piano;
  if (s.includes('drum')) return Drum;
  if (s.includes('guitar')) return Guitar;
  if (s.includes('bass')) return Waves;
  if (s.includes('vocal') || s.includes('voice')) return Mic;
  return Music;
}

export default function StudioDawTrackRow({
  clip,
  index,
  timelineWidthPx,
  pxPerSecond,
  playheadMs,
  isSelected,
  isEffectivelyMuted,
  rangeToolActive,
  clipRange, // { startMs, endMs } relative to clip audio [0..durationMs] when selected
  onSelect,
  onToggleMute,
  onToggleSolo,
  onVolumeChange,
  onVolumeCommit,
  onPanChange,
  onPanCommit,
  onOffsetChange,
  onOffsetCommit,
  onRangeChange,
  onRemove,
  onSeparateStems,
  onLaneDragStart,
  onLaneDrop,
}) {
  const color = DAW_TRACK_COLORS[(clip.colorIndex ?? index) % DAW_TRACK_COLORS.length];
  const Icon = getStemIcon(clip.stemName);
  const canvasRef = useRef(null);
  const clipBoxRef = useRef(null);
  const [draggingMode, setDraggingMode] = useState('');

  const durationMs = Math.max(500, clip.durationMs || 1000);
  const speed = Math.max(0.5, Math.min(1.5, clip.speed ?? 1.0));
  const visualDurMs = durationMs / speed;

  const leftPx = Math.max(0, ((clip.startMs || 0) / 1000) * pxPerSecond);
  const widthPx = Math.max(36, (visualDurMs / 1000) * pxPerSecond);
  const playheadPx = Math.max(0, ((playheadMs || 0) / 1000) * pxPerSecond);

  const peaks = useMemo(
    () => (Array.isArray(clip.peaks) && clip.peaks.length > 0 ? clip.peaks : Array(120).fill(0.35)),
    [clip.peaks]
  );

  // Render crisp colored DAW waveform silhouette inside clip block
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(40, Math.round(widthPx));
    const h = 54;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const barCount = Math.min(peaks.length, Math.max(24, Math.floor(w / 3)));
    const step = w / barCount;
    const barW = Math.max(1.4, step * 0.72);
    const midY = h / 2;
    const gainScale = Math.min(1.25, Math.max(0.15, clip.volume ?? 1.0));

    for (let i = 0; i < barCount; i++) {
      const srcIdx = Math.min(peaks.length - 1, Math.floor((i / barCount) * peaks.length));
      const amp = Math.max(0.06, Math.min(1.0, peaks[srcIdx] * gainScale));
      const barH = Math.max(3, amp * (h - 6));
      const x = i * step;
      const absPx = leftPx + x;
      const isPlayed = !isEffectivelyMuted && playheadPx > absPx && playheadMs > (clip.startMs || 0);

      ctx.fillStyle = isPlayed ? color.wavePlayed : color.waveColor;
      ctx.fillRect(x, midY - barH / 2, barW, barH);
    }
  }, [peaks, widthPx, leftPx, playheadPx, playheadMs, clip.startMs, clip.volume, isEffectivelyMuted, color]);

  // Drag clip horizontally (Move) OR Drag range handles/selection (Range Tool)
  const handleClipPointerDown = (e, forceMode = null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect?.(clip.id);

    const mode = forceMode || (rangeToolActive ? 'range-brush' : 'move-clip');
    const startClientX = e.clientX;
    const initialStartMs = clip.startMs || 0;
    const boxRect = clipBoxRef.current?.getBoundingClientRect();
    let moved = false;

    const clientXToClipMs = (cx) => {
      if (!boxRect || boxRect.width <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, (cx - boxRect.left) / boxRect.width));
      return Math.round((ratio * durationMs) / 50) * 50;
    };

    const anchorClipMs = clientXToClipMs(startClientX);
    const curRange = clipRange || { startMs: 0, endMs: Math.min(durationMs, 4000) };

    setDraggingMode(mode);

    const onMove = (me) => {
      const dx = me.clientX - startClientX;
      if (Math.abs(dx) > 2) moved = true;

      if (mode === 'move-clip') {
        const deltaMs = (dx / Math.max(10, pxPerSecond)) * 1000;
        const nextMs = Math.max(0, Math.round((initialStartMs + deltaMs) / 100) * 100);
        onOffsetChange(clip.id, nextMs);
      } else if (mode === 'range-start') {
        const nextS = Math.max(0, Math.min(clientXToClipMs(me.clientX), curRange.endMs - 250));
        onRangeChange(clip.id, { startMs: nextS, endMs: curRange.endMs });
      } else if (mode === 'range-end') {
        const nextE = Math.min(durationMs, Math.max(clientXToClipMs(me.clientX), curRange.startMs + 250));
        onRangeChange(clip.id, { startMs: curRange.startMs, endMs: nextE });
      } else if (mode === 'range-brush') {
        const nowMs = clientXToClipMs(me.clientX);
        const s = Math.min(anchorClipMs, nowMs);
        const en = Math.max(s + 250, Math.min(durationMs, Math.max(anchorClipMs, nowMs)));
        onRangeChange(clip.id, { startMs: s, endMs: en });
      }
    };

    const onUp = () => {
      setDraggingMode('');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (mode === 'move-clip' && moved) {
        onOffsetCommit?.();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Range overlay coordinates inside this clip
  const showRangeOverlay = isSelected && clipRange && clipRange.endMs > clipRange.startMs;
  const rangeLeftPct = showRangeOverlay ? (clipRange.startMs / durationMs) * 100 : 0;
  const rangeWidthPct = showRangeOverlay
    ? Math.max(1, ((clipRange.endMs - clipRange.startMs) / durationMs) * 100)
    : 0;

  return (
    <div
      onClick={() => onSelect?.(clip.id)}
      className={`flex border-b border-[#1E2230] transition-colors ${
        isSelected ? 'bg-[#171A24]' : 'bg-[#11131A] hover:bg-[#141720]'
      }`}
    >
      {/* Left Track Control Header (pinned left column matching reference image) */}
      <div
        draggable
        onDragStart={(e) => onLaneDragStart?.(e, index)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => onLaneDrop?.(e, index)}
        style={{ borderLeft: `4px solid ${color.accent}` }}
        className="sticky left-0 z-20 w-[248px] shrink-0 bg-[#14161F] border-r border-[#232736] px-3 py-2.5 flex flex-col justify-between gap-2 select-none"
      >
        {/* Row 1: Drag, Icon, Track Name, AI Split & Delete */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              title="Drag to reorder track lane"
              className="cursor-grab text-[#6B7280] hover:text-white"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>
            <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: color.accent }} />
            <span className="text-xs font-semibold text-[#F3F4F6] truncate" title={clip.title}>
              {clip.stemName && clip.stemName !== 'full' ? `${clip.stemName}` : clip.title}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!clip.isStem && onSeparateStems && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSeparateStems(clip.trackId);
                }}
                title="AI Split this track into instrument stems"
                className="p-1 rounded bg-[#1E2230] text-[#22D3EE] hover:bg-[#22D3EE]/20 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(clip.id);
              }}
              title="Remove track from timeline"
              className="p-1 rounded text-[#6B7280] hover:text-rose-400 hover:bg-rose-500/10"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Row 2: Volume Fader + M / S buttons */}
        <div className="flex items-center gap-2">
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
            title={`Volume: ${Math.round((clip.volume ?? 1) * 100)}%`}
            className="flex-1 h-1.5 rounded-full accent-[#E5E7EB] bg-[#262B3A] cursor-pointer"
          />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute(clip.id);
              }}
              className={`w-6 h-5 rounded text-[10px] font-bold transition-colors ${
                clip.muted
                  ? 'bg-rose-500 text-white'
                  : 'bg-[#222634] text-[#9CA3AF] hover:text-white'
              }`}
              title="Mute Track"
            >
              M
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSolo(clip.id);
              }}
              className={`w-6 h-5 rounded text-[10px] font-bold transition-colors ${
                clip.solo
                  ? 'bg-[#F3F4F6] text-[#0F1117]'
                  : 'bg-[#222634] text-[#9CA3AF] hover:text-white'
              }`}
              title="Solo Track"
            >
              S
            </button>
          </div>
        </div>

        {/* Row 3: Source/Stem tag + L/R Pan control */}
        <div className="flex items-center justify-between gap-2 text-[10px] text-[#9CA3AF]">
          <span className="px-2 py-0.5 rounded bg-[#1D202C] border border-[#2B3042] truncate max-w-[125px]">
            {clip.stemName && clip.stemName !== 'full' ? `${clip.title}` : clip.filename || 'Audio Track'}
          </span>

          <div className="flex items-center gap-1 shrink-0" title={`Pan: ${Math.round((clip.pan ?? 0) * 100)}`}>
            <span>L</span>
            <input
              type="range"
              min={-100}
              max={100}
              step={10}
              value={Math.round((clip.pan ?? 0) * 100)}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onPanChange(clip.id, Number(e.target.value) / 100)}
              onMouseUp={() => onPanCommit?.()}
              onTouchEnd={() => onPanCommit?.()}
              className="w-12 h-1 accent-[#22D3EE] bg-[#262B3A] rounded-full cursor-pointer"
            />
            <span>R</span>
          </div>
        </div>
      </div>

      {/* Right Timeline Lane Canvas */}
      <div
        style={{ width: `${timelineWidthPx}px` }}
        className="relative shrink-0 h-[92px] py-2 select-none"
      >
        {/* Colored Audio Clip Block */}
        <div
          ref={clipBoxRef}
          onPointerDown={(e) => handleClipPointerDown(e)}
          style={{
            left: `${leftPx}px`,
            width: `${widthPx}px`,
            backgroundColor: color.clipBg,
            borderColor: isSelected ? '#F9FAFB' : color.clipBorder,
            opacity: isEffectivelyMuted ? 0.45 : 1,
          }}
          className={`absolute top-2 bottom-2 rounded-lg border overflow-hidden transition-opacity ${
            rangeToolActive ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          } ${isSelected ? 'ring-1 ring-white/80 shadow-[0_0_16px_rgba(255,255,255,0.12)]' : ''}`}
        >
          {/* Clip Header Label Strip (always draggable horizontally to move clip!) */}
          <div
            onPointerDown={(e) => handleClipPointerDown(e, 'move-clip')}
            title="Drag top header bar to reposition clip along timeline"
            className="h-5 px-2 bg-black/25 flex items-center justify-between text-[10px] font-medium text-white/95 cursor-grab active:cursor-grabbing"
          >
            <span className="truncate">
              {clip.filename || `${clip.title}${clip.stemName && clip.stemName !== 'full' ? ` (${clip.stemName})` : ''}.wav`}
            </span>
            <span className="font-mono text-white/75 shrink-0 ml-2">
              +{(clip.startMs / 1000).toFixed(1)}s
            </span>
          </div>

          {/* Crisp Colored Waveform Canvas */}
          <canvas ref={canvasRef} className="w-full h-[54px] block pointer-events-none" />

          {/* Range Selection Overlay & Draggable Handles */}
          {showRangeOverlay && (
            <div
              style={{ left: `${rangeLeftPct}%`, width: `${rangeWidthPct}%` }}
              className="absolute top-5 bottom-0 bg-white/25 border-x-2 border-[#FACC15] pointer-events-none z-10"
            >
              {/* Left Handle */}
              <div
                onPointerDown={(e) => handleClipPointerDown(e, 'range-start')}
                title={`Selection Start: ${(clipRange.startMs / 1000).toFixed(2)}s`}
                className="pointer-events-auto absolute -left-2 top-0 bottom-0 w-4 cursor-ew-resize flex items-start justify-center"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-[#FACC15] border border-black -mt-1 shadow" />
              </div>

              {/* Right Handle */}
              <div
                onPointerDown={(e) => handleClipPointerDown(e, 'range-end')}
                title={`Selection End: ${(clipRange.endMs / 1000).toFixed(2)}s`}
                className="pointer-events-auto absolute -right-2 top-0 bottom-0 w-4 cursor-ew-resize flex items-start justify-center"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-[#FACC15] border border-black -mt-1 shadow" />
              </div>
            </div>
          )}
        </div>

        {/* Continuous Vertical White Playhead Line */}
        <div
          style={{ left: `${playheadPx}px` }}
          className="absolute top-0 bottom-0 w-[1.5px] bg-white/90 pointer-events-none z-20"
        />
      </div>
    </div>
  );
}
