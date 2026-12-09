import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  MousePointer2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Snowflake,
  Sparkles,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { CaptionItem, formatHMS } from "../types";
import {
  ALL_TRACKS,
  TRACK_META,
  clipTimelineDuration,
  type ClipKeyframe,
  type ClipTransition,
  type CursorTool,
  type InOutRange,
  type TimelineClip,
  type TimelineMarker,
  type TrackIndex,
  type TrackState,
} from "../types/editorTypes";

interface Props {
  clips: TimelineClip[];
  transitions: ClipTransition[];
  markers: TimelineMarker[];
  inOut: InOutRange;
  tracks: Record<TrackIndex, TrackState>;
  captions: CaptionItem[];
  waveform: number[];
  currentTime: number;
  playing: boolean;
  cursorTool: CursorTool;
  activeTrack: TrackIndex;
  selectedClipId: string | null;
  selectedClipIds: string[];
  selectedTransitionId: string | null;
  masterVolume: number;
  masterMuted: boolean;
  snapEnabled: boolean;
  zoom: number;
  onSelectTrack: (t: TrackIndex) => void;
  onSelectRoom: (t: TrackIndex, additive: boolean) => void;
  onToggleSelectClip: (id: string, additive: boolean) => void;
  onClearSelection: () => void;
  onMoveClips: (updates: Array<{ id: string; timelineStart: number; track?: TrackIndex }>) => void;
  onCursorToolChange: (t: CursorTool) => void;
  onZoomChange: (z: number) => void;
  onFitTimeline: () => void;
  onToggleSnap: () => void;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onSelectClip: (id: string | null) => void;
  onSelectTransition: (afterClipId: string) => void;
  onRemoveTransition: (afterClipId: string) => void;
  onUpdateTrack: (idx: TrackIndex, patch: Partial<TrackState>) => void;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onSplitClip: (id?: string, atTime?: number) => void;
  onSplitAllTracks: () => void;
  onDeleteLeft: () => void;
  onDeleteRight: () => void;
  onDeleteClip: (id: string) => void;
  onRippleDeleteClip: (id: string) => void;
  onMergeWithNext: (id: string) => void;
  onCloseGaps: () => void;
  onFreezeFrame: () => void;
  onAddMarker: () => void;
  onDeleteMarker: (id: string) => void;
  onSetInPoint: () => void;
  onSetOutPoint: () => void;
  onClearInOut: () => void;
  onCopyClip: (id: string) => void;
  onPasteClip: () => void;
  onDuplicateClip: (id: string) => void;
  onDetachAudio: (id: string) => void;
  onOpenSpeedForClip: (id: string) => void;
  onReplaceClip: (id: string) => void;
  onUpdateKeyframe: (clipId: string, kfId: string, time: number) => void;
  onDeleteKeyframe: (clipId: string, kfId: string) => void;
  onMasterVolumeChange: (v: number) => void;
  onToggleMasterMute: () => void;
}

const TRACK_H = 46;

const ClipWaveCanvas: React.FC<{ peaks: number[]; widthPx: number; isAudio?: boolean }> = ({
  peaks,
  widthPx,
  isAudio,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || peaks.length === 0) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);
    const step = w / peaks.length;
    ctx.fillStyle = isAudio ? "rgba(56, 189, 248, 0.48)" : "rgba(148, 163, 184, 0.45)";
    peaks.forEach((p, i) => {
      const bh = Math.max(3, p * (h - 10));
      ctx.fillRect(i * step + 0.5, (h - bh) / 2, Math.max(1.5, step - 1), bh);
    });
  }, [peaks, widthPx, isAudio]);

  return (
    <canvas
      ref={ref}
      width={Math.max(80, Math.min(1600, Math.round(widthPx)))}
      height={46}
      className="absolute inset-0 h-full w-full pointer-events-none rounded-lg opacity-85"
    />
  );
};

export const CapCutTimeline: React.FC<Props> = ({
  clips,
  transitions,
  markers,
  inOut,
  tracks,
  captions,
  waveform,
  currentTime,
  playing,
  cursorTool,
  activeTrack,
  selectedClipId,
  selectedClipIds,
  selectedTransitionId,
  masterVolume,
  masterMuted,
  snapEnabled,
  zoom,
  onSelectTrack,
  onSelectRoom,
  onToggleSelectClip,
  onClearSelection,
  onMoveClips,
  onCursorToolChange,
  onZoomChange,
  onFitTimeline,
  onToggleSnap,
  onTogglePlay,
  onSeek,
  onSelectClip,
  onSelectTransition,
  onRemoveTransition,
  onUpdateTrack,
  onUpdateClip,
  onSplitClip,
  onSplitAllTracks,
  onDeleteLeft,
  onDeleteRight,
  onDeleteClip,
  onRippleDeleteClip,
  onMergeWithNext,
  onCloseGaps,
  onFreezeFrame,
  onAddMarker,
  onDeleteMarker,
  onSetInPoint,
  onSetOutPoint,
  onClearInOut,
  onCopyClip,
  onPasteClip,
  onDuplicateClip,
  onDetachAudio,
  onOpenSpeedForClip,
  onReplaceClip,
  onUpdateKeyframe,
  onDeleteKeyframe,
  onMasterVolumeChange,
  onToggleMasterMute,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const tracksAreaRef = useRef<HTMLDivElement>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);

  useEffect(() => {
    const close = () => setCtxMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  // Non-passive native wheel listener so Ctrl+Scroll zooms ONLY the timeline and NEVER zooms the browser page!
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onNativeWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        ev.stopPropagation();
        const factor = ev.deltaY < 0 ? 1.18 : 0.85;
        onZoomChange(Math.max(4, Math.min(240, Math.round(zoom * factor))));
      }
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", onNativeWheel);
  }, [zoom, onZoomChange]);

  const totalDuration = useMemo(() => {
    let maxT = 30;
    for (const c of clips) {
      maxT = Math.max(maxT, c.timelineStart + clipTimelineDuration(c) + 10);
    }
    return maxT;
  }, [clips]);

  const timelineWidthPx = Math.max(900, Math.round(totalDuration * zoom));

  const snapTime = (raw: number, ignoreClipId?: string): number => {
    if (!snapEnabled) return Math.max(0, raw);
    const threshSec = 8 / Math.max(5, zoom);
    const targets: number[] = [0, currentTime, ...markers.map((m) => m.time)];
    for (const c of clips) {
      if (c.id === ignoreClipId) continue;
      targets.push(c.timelineStart, c.timelineStart + clipTimelineDuration(c));
    }
    let best = raw;
    let bestDist = threshSec;
    for (const t of targets) {
      const d = Math.abs(raw - t);
      if (d < bestDist) {
        best = t;
        bestDist = d;
      }
    }
    return Math.max(0, Number(best.toFixed(2)));
  };

  const startPlayheadDrag = (ev: React.PointerEvent) => {
    if (!tracksAreaRef.current) return;
    ev.preventDefault();
    const updateFromClientX = (clientX: number) => {
      const rect = tracksAreaRef.current!.getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      onSeek(Number((x / zoom).toFixed(2)));
    };
    updateFromClientX(ev.clientX);
    const onMove = (m: PointerEvent) => updateFromClientX(m.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startClipPointerDown = (clip: TimelineClip) => (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();

    if (tracks[clip.track].locked) return;

    // Blade / Razor tool slices right where you click!
    if (cursorTool === "blade" && tracksAreaRef.current) {
      const rect = tracksAreaRef.current.getBoundingClientRect();
      const clickedT = Math.max(0, Number(((ev.clientX - rect.left) / zoom).toFixed(2)));
      onSplitClip(clip.id, clickedT);
      return;
    }

    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const isAlreadyInMulti = selectedClipIds.length > 1 && selectedClipIds.includes(clip.id);

    if (additive) {
      onToggleSelectClip(clip.id, true);
      onSelectTrack(clip.track);
      return;
    }

    if (!isAlreadyInMulti) {
      onSelectClip(clip.id);
    }
    onSelectTrack(clip.track);
    const startX = ev.clientX;
    const startY = ev.clientY;
    const origStart = clip.timelineStart;
    const origTrack = clip.track;

    // Snapshot all clips being moved (either the full multi-selection or just this clip)
    const movingClips = isAlreadyInMulti
      ? clips
          .filter((c) => selectedClipIds.includes(c.id) && !tracks[c.track].locked)
          .map((c) => ({ id: c.id, origStart: c.timelineStart, origTrack: c.track }))
      : [{ id: clip.id, origStart, origTrack }];

    const onMove = (m: PointerEvent) => {
      const rawDt = (m.clientX - startX) / zoom;
      const snappedLead = snapTime(origStart + rawDt, clip.id);
      const actualDt = snappedLead - origStart;

      if (movingClips.length > 1) {
        const minOrig = Math.min(...movingClips.map((mc) => mc.origStart));
        const clampedDt = Math.max(-minOrig, actualDt);
        onMoveClips(
          movingClips.map((mc) => ({
            id: mc.id,
            timelineStart: Math.max(0, Number((mc.origStart + clampedDt).toFixed(2))),
          }))
        );
      } else {
        const dy = m.clientY - startY;
        const trackDelta = Math.abs(dy) > 36 ? Math.round(dy / (TRACK_H + 6)) : 0;
        const candidateTrack = Math.max(0, Math.min(5, origTrack + trackDelta)) as TrackIndex;
        const finalTrack = tracks[candidateTrack].locked ? origTrack : candidateTrack;
        onUpdateClip(clip.id, { timelineStart: snappedLead, track: finalTrack }, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startTrimDrag = (clip: TimelineClip, edge: "left" | "right") => (ev: React.PointerEvent) => {
    if (tracks[clip.track].locked) return;
    ev.preventDefault();
    ev.stopPropagation();
    onSelectClip(clip.id);
    onSelectTrack(clip.track);
    const startX = ev.clientX;
    const origTimelineStart = clip.timelineStart;
    const origSourceStart = clip.sourceStart;
    const origSourceEnd = clip.sourceEnd;

    const onMove = (m: PointerEvent) => {
      const dtTimeline = (m.clientX - startX) / zoom;
      const dtSource = dtTimeline * Math.max(0.1, clip.speed);
      if (edge === "left") {
        const nextSrcStart = Math.max(0, Math.min(origSourceEnd - 0.25, origSourceStart + dtSource));
        const actualDtTimeline = (nextSrcStart - origSourceStart) / Math.max(0.1, clip.speed);
        onUpdateClip(
          clip.id,
          {
            sourceStart: Number(nextSrcStart.toFixed(2)),
            timelineStart: Math.max(0, Number((origTimelineStart + actualDtTimeline).toFixed(2))),
          },
          false
        );
      } else {
        const nextSrcEnd = Math.max(origSourceStart + 0.25, origSourceEnd + dtSource);
        onUpdateClip(clip.id, { sourceEnd: Number(nextSrcEnd.toFixed(2)) }, false);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startKeyframeDrag = (clip: TimelineClip, kf: ClipKeyframe) => (ev: React.PointerEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    const startX = ev.clientX;
    const origTime = kf.time;
    const maxDur = clipTimelineDuration(clip);
    const onMove = (m: PointerEvent) => {
      const dt = (m.clientX - startX) / zoom;
      const next = Math.max(0, Math.min(maxDur, Number((origTime + dt).toFixed(2))));
      onUpdateKeyframe(clip.id, kf.id, next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const tickStepSec = zoom >= 80 ? 1 : zoom >= 30 ? 5 : zoom >= 12 ? 10 : 30;
  const ticks: number[] = [];
  for (let t = 0; t <= totalDuration; t += tickStepSec) ticks.push(t);

  const mainTrackClips = clips
    .filter((c) => c.track === 3)
    .sort((a, b) => a.timelineStart - b.timelineStart);

  return (
    <div
      ref={rootRef}
      className="w-full rounded-lg border border-white/[0.08] bg-[#13151a] p-3 space-y-2.5 select-none"
    >
      {/* Clean Desktop NLE Timeline Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onTogglePlay}
            className="spring-btn flex h-7 w-7 items-center justify-center rounded-md bg-zinc-100 text-zinc-950 hover:bg-white cursor-pointer"
            title="Play / Pause (Space)"
          >
            {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current ml-0.5" />}
          </button>

          <div className="h-4 w-px bg-white/10 mx-1" />

          {/* Select vs Blade Tool */}
          <div className="flex items-center rounded-md border border-white/[0.08] bg-[#0a0b0e] p-0.5">
            <button
              type="button"
              onClick={() => onCursorToolChange("select")}
              title="Select Tool (V)"
              className={`rounded px-2 py-1 text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                cursorTool === "select" ? "bg-[#22252d] text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <MousePointer2 className="h-3 w-3" />
              Select
            </button>
            <button
              type="button"
              onClick={() => onCursorToolChange("blade")}
              title="Blade / Razor Tool (C) — click any clip to slice"
              className={`rounded px-2 py-1 text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                cursorTool === "blade" ? "bg-blue-600 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Scissors className="h-3 w-3" />
              Blade
            </button>
          </div>

          <div className="h-4 w-px bg-white/10 mx-1" />

          {/* Core Cut / Trim / Delete Actions — uniform quiet neutral controls */}
          <button
            type="button"
            onClick={() => onSplitClip(selectedClipId || undefined)}
            title="Split Selected Clip at Playhead (S / Ctrl+B)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
          >
            <Scissors className="h-3 w-3 text-zinc-400" />
            Split
          </button>

          <button
            type="button"
            onClick={onSplitAllTracks}
            title="Split All Unlocked Tracks at Playhead (Ctrl+Shift+B)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <Layers className="h-3 w-3 text-zinc-400" />
            Split All
          </button>

          <button
            type="button"
            onClick={onDeleteLeft}
            title="Delete Left of Playhead (Q — Top Trim)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <ArrowLeftToLine className="h-3 w-3 text-zinc-400" />
            Del Left
          </button>

          <button
            type="button"
            onClick={onDeleteRight}
            title="Delete Right of Playhead (W — Tail Trim)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <ArrowRightToLine className="h-3 w-3 text-zinc-400" />
            Del Right
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={() => selectedClipId && onDeleteClip(selectedClipId)}
            title="Delete Selected Clip (Delete)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            Delete
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={() => selectedClipId && onRippleDeleteClip(selectedClipId)}
            title="Ripple Delete — delete clip & close gap automatically (Shift+Delete)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] disabled:opacity-35 cursor-pointer"
          >
            Ripple Del
          </button>

          <button
            type="button"
            disabled={!selectedClipId}
            onClick={() => selectedClipId && onMergeWithNext(selectedClipId)}
            title="Merge selected clip with the next clip on the same track"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] disabled:opacity-35 cursor-pointer"
          >
            Merge
          </button>

          <button
            type="button"
            onClick={onCloseGaps}
            title="Close all empty gaps on unlocked tracks"
            className="spring-btn rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            Close Gaps
          </button>

          <div className="h-4 w-px bg-white/10 mx-1" />

          <button
            type="button"
            onClick={onFreezeFrame}
            title="Insert 3s Freeze Frame at Playhead"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <Snowflake className="h-3 w-3 text-zinc-400" />
            Freeze
          </button>

          <button
            type="button"
            onClick={onAddMarker}
            title="Add Timeline Marker (M)"
            className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <Flag className="h-3 w-3 text-zinc-400" />
            Mark
          </button>

          {/* In / Out Range Buttons (I / O) */}
          <div className="flex items-center rounded-md border border-white/[0.08] bg-[#0a0b0e] p-0.5 text-[10px] font-mono">
            <button type="button" onClick={onSetInPoint} title="Set In Point (I)" className="rounded px-2 py-0.5 text-zinc-300 hover:bg-[#22252d] hover:text-white cursor-pointer">
              I
            </button>
            <button type="button" onClick={onSetOutPoint} title="Set Out Point (O)" className="rounded px-2 py-0.5 text-zinc-300 hover:bg-[#22252d] hover:text-white cursor-pointer">
              O
            </button>
            {(inOut.inPoint !== null || inOut.outPoint !== null) && (
              <button type="button" onClick={onClearInOut} title="Clear In/Out (Alt+X)" className="rounded px-1.5 py-0.5 text-zinc-400 hover:text-rose-300 cursor-pointer">
                ×
              </button>
            )}
          </div>
        </div>

        {/* Right: Multi-Select Badge, Timestamp, Snap, Fit, Zoom, Volume */}
        <div className="flex flex-wrap items-center gap-2">
          {selectedClipIds.length > 1 && (
            <div className="inline-flex items-center gap-1.5 rounded-md border border-blue-500/40 bg-blue-500/15 px-2 py-1 text-[11px] font-medium text-blue-200">
              <span>{selectedClipIds.length} selected</span>
              <button
                type="button"
                onClick={onClearSelection}
                title="Clear Selection (Esc)"
                className="text-blue-300 hover:text-white cursor-pointer leading-none"
              >
                ×
              </button>
            </div>
          )}
          <div className="font-mono text-[11px] text-zinc-400 bg-[#0a0b0e] border border-white/[0.08] rounded-md px-2.5 py-1">
            <span className="text-zinc-100 font-medium">
              {formatHMS(currentTime)}:{String(Math.floor((currentTime % 1) * 30)).padStart(2, "0")}
            </span>
            <span className="text-zinc-600 mx-1">/</span>
            <span>{formatHMS(Math.max(0, totalDuration - 10))}</span>
          </div>

          <button
            type="button"
            onClick={onToggleSnap}
            title="Magnetic Snap (N)"
            className={`spring-btn rounded-md border p-1.5 cursor-pointer ${
              snapEnabled
                ? "border-blue-400/50 bg-blue-500/15 text-blue-200"
                : "border-white/[0.08] bg-[#1a1c22] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onFitTimeline}
            title="Fit Entire Timeline to Screen (Shift+Z)"
            className="spring-btn rounded-md border border-white/[0.08] bg-[#1a1c22] p-1.5 text-zinc-300 hover:bg-[#242730] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(4, Math.round(zoom * 0.8)))}
              title="Zoom Out Timeline"
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={4}
              max={200}
              value={zoom}
              onChange={(e) => onZoomChange(parseInt(e.target.value, 10))}
              title="Timeline Zoom (or Ctrl+Scroll)"
              className="studio-slider w-16"
            />
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(200, Math.round(zoom * 1.25)))}
              title="Zoom In Timeline"
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 border-l border-white/10 pl-2">
            <button
              type="button"
              onClick={onToggleMasterMute}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              {masterMuted || masterVolume === 0 ? (
                <VolumeX className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={masterMuted ? 0 : masterVolume}
              onChange={(e) => onMasterVolumeChange(parseInt(e.target.value, 10))}
              className="studio-slider w-14"
            />
          </div>
        </div>
      </div>

      {/* Scrollable Ruler + 6 CapCut Tracks with Pixel-Aligned Headers & Full-Width Lanes */}
      <div className="flex gap-2 max-h-[340px] overflow-y-auto pr-0.5">
        {/* Track Headers Column — exact h-7 ruler spacer + identical space-y-1.5 & TRACK_H so zero decalage */}
        <div className="w-24 shrink-0 flex flex-col">
          <div className="h-7 border-b border-white/10 mb-1.5 flex items-end pb-1 px-1.5">
            <span className="text-[9px] font-mono font-semibold uppercase tracking-widest text-zinc-500">
              Tracks
            </span>
          </div>
          <div className="space-y-1.5">
            {ALL_TRACKS.map((t) => {
              const st = tracks[t];
              const meta = TRACK_META[t];
              const isActiveRoom = activeTrack === t;
              return (
                <div
                  key={t}
                  onClick={(e) => onSelectRoom(t, e.shiftKey || e.ctrlKey || e.metaKey)}
                  style={{ height: `${TRACK_H}px` }}
                  title={`${meta.name} — click to select all clips in this room (Shift/Ctrl+click to add)`}
                  className={`box-border flex flex-col justify-between rounded-md px-2 py-1 border cursor-pointer transition-colors ${
                    isActiveRoom
                      ? "bg-[#1c2230] border-blue-500/50"
                      : st.locked
                      ? "bg-amber-500/[0.05] border-amber-500/25"
                      : "bg-[#171920] border-white/[0.06] hover:border-white/15"
                  }`}
                >
                  <div className="flex items-center justify-between leading-none">
                    <span className={`text-[10px] font-bold tracking-wider ${meta.color}`}>
                      {meta.short}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(t, { locked: !st.locked });
                      }}
                      title={st.locked ? "Unlock Track" : "Lock Track"}
                      className={`p-0.5 rounded cursor-pointer ${
                        st.locked ? "text-amber-400" : "text-zinc-500 hover:text-zinc-200"
                      }`}
                    >
                      {st.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    </button>
                  </div>
                  <div className="flex items-center gap-1 leading-none">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(t, { hidden: !st.hidden });
                      }}
                      title={st.hidden ? "Show Track" : "Hide Track"}
                      className={`p-0.5 rounded cursor-pointer ${
                        st.hidden ? "text-rose-400" : "text-zinc-500 hover:text-zinc-200"
                      }`}
                    >
                      {st.hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(t, { muted: !st.muted });
                      }}
                      title={st.muted ? "Unmute Track" : "Mute Track"}
                      className={`p-0.5 rounded cursor-pointer ${
                        st.muted ? "text-rose-400" : "text-zinc-500 hover:text-zinc-200"
                      }`}
                    >
                      {st.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateTrack(t, { solo: !st.solo });
                      }}
                      title="Solo Track (hear only this track)"
                      className={`px-1 py-0.5 rounded text-[9px] font-bold leading-none cursor-pointer ${
                        st.solo
                          ? "bg-amber-400 text-black"
                          : "bg-white/[0.06] text-zinc-400 hover:text-white"
                      }`}
                    >
                      S
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Horizontal Scrollable Tracks Container — minWidth: 100% eliminates empty dead space */}
        <div ref={scrollRef} className="flex-1 min-w-0 overflow-x-auto pb-1">
          <div
            ref={tracksAreaRef}
            style={{ width: `${timelineWidthPx}px`, minWidth: "100%" }}
            className="relative"
          >
            {/* Top Timestamp Ruler + Markers (exact h-7 mb-1.5 matching left column!) */}
            <div
              onPointerDown={startPlayheadDrag}
              className="relative h-7 border-b border-white/10 mb-1.5 cursor-pointer"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute top-0 bottom-0 flex flex-col justify-end"
                >
                  <span className="text-[9px] font-mono text-zinc-500 pl-1 leading-none mb-1">
                    {formatHMS(t)}
                  </span>
                  <div className="h-2 w-px bg-white/20" />
                </div>
              ))}

              {/* In / Out Range Highlight on Ruler */}
              {inOut.inPoint !== null && inOut.outPoint !== null && inOut.outPoint > inOut.inPoint && (
                <div
                  style={{
                    left: `${inOut.inPoint * zoom}px`,
                    width: `${(inOut.outPoint - inOut.inPoint) * zoom}px`,
                  }}
                  className="pointer-events-none absolute top-0 bottom-0 bg-cyan-400/25 border-x-2 border-cyan-400"
                />
              )}

              {/* Timeline Markers (click to jump, right-click to delete) */}
              {markers.map((mk) => (
                <button
                  key={mk.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(mk.time);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteMarker(mk.id);
                  }}
                  style={{ left: `${mk.time * zoom}px`, backgroundColor: mk.color }}
                  title={`${mk.label} @ ${formatHMS(mk.time)} (click to jump, right-click to delete)`}
                  className="absolute bottom-0.5 -translate-x-1/2 z-30 h-3 w-2.5 rounded-t-sm border border-black/60 cursor-pointer hover:scale-125 transition-transform"
                />
              ))}
            </div>

            {/* White Vertical Playhead Line */}
            <div
              onPointerDown={startPlayheadDrag}
              style={{ left: `${currentTime * zoom}px` }}
              className="absolute top-0 bottom-0 z-40 w-0.5 bg-white shadow-[0_0_12px_rgba(255,255,255,0.9)] cursor-ew-resize"
            >
              <div className="h-3.5 w-3.5 -translate-x-[6px] rounded-full bg-white shadow-md" />
            </div>

            {/* 6 CapCut Tracks (TXT, V3, V2, V1, A1, A2) */}
            <div className="space-y-1.5">
              {ALL_TRACKS.map((trackIdx) => {
                const trackClips = clips.filter((c) => c.track === trackIdx);
                const locked = tracks[trackIdx].locked;
                const hidden = tracks[trackIdx].hidden;
                return (
                  <div
                    key={trackIdx}
                    style={{ height: `${TRACK_H}px` }}
                    onClick={(ev) => {
                      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
                      onSelectTrack(trackIdx);
                      if (!tracksAreaRef.current) return;
                      const rect = tracksAreaRef.current.getBoundingClientRect();
                      const clickT = Math.max(0, Number(((ev.clientX - rect.left) / zoom).toFixed(2)));
                      onSeek(clickT);
                      const hit = trackClips.find(
                        (c) => clickT >= c.timelineStart && clickT <= c.timelineStart + clipTimelineDuration(c)
                      );
                      if (hit) onSelectClip(hit.id);
                    }}
                    className={`box-border relative rounded-md border transition-colors cursor-pointer ${
                      activeTrack === trackIdx
                        ? "bg-[#141923] border-blue-500/35"
                        : locked
                        ? "bg-[#111216] border-amber-500/20 opacity-75"
                        : "bg-[#0e1015] border-white/[0.05] hover:border-white/12"
                    } ${hidden ? "opacity-40" : ""}`}
                  >
                    {trackClips.map((clip) => {
                      const dur = clipTimelineDuration(clip);
                      const leftPx = clip.timelineStart * zoom;
                      const widthPx = Math.max(28, dur * zoom);
                      const isSel = selectedClipIds.includes(clip.id) || selectedClipId === clip.id;
                      const isText = clip.kind === "text";
                      const isAudio = clip.kind === "audio";

                      return (
                        <div
                          key={clip.id}
                          onPointerDown={startClipPointerDown(clip)}
                          onClick={(ev) => ev.stopPropagation()}
                          onContextMenu={(ev) => {
                            ev.preventDefault();
                            ev.stopPropagation();
                            onSelectClip(clip.id);
                            setCtxMenu({ x: ev.clientX, y: ev.clientY, clipId: clip.id });
                          }}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          className={`absolute top-1 bottom-1 rounded-md border overflow-visible ${
                            cursorTool === "blade"
                              ? "cursor-crosshair"
                              : locked
                              ? "cursor-not-allowed"
                              : "cursor-grab active:cursor-grabbing"
                          } ${
                            isText
                              ? isSel
                                ? "bg-sky-600/30 border-white/80 z-20"
                                : "bg-sky-600/15 border-sky-400/40"
                              : isAudio
                              ? isSel
                                ? "bg-teal-600/30 border-white/80 z-20"
                                : "bg-teal-600/15 border-teal-400/40"
                              : isSel
                              ? "bg-[#243452] border-white/85 z-20"
                              : "bg-[#1b2436] border-slate-500/40 hover:border-slate-400/60"
                          }`}
                        >
                          {!isText && (
                            <ClipWaveCanvas peaks={waveform} widthPx={widthPx} isAudio={isAudio} />
                          )}

                          <div className="relative z-10 px-2.5 pt-1 flex items-center gap-1.5 pointer-events-none">
                            <span className="text-[10px] font-mono font-semibold text-white/95 truncate drop-shadow">
                              {clip.label} ({dur.toFixed(1)}s)
                              {clip.speed !== 1 ? ` • ${clip.speed}x` : ""}
                              {clip.reverse ? " • REV" : ""}
                            </span>
                          </div>

                          {/* Keyframe Diamonds */}
                          {clip.keyframes.map((kf) => (
                            <div
                              key={kf.id}
                              onPointerDown={startKeyframeDrag(clip, kf)}
                              onContextMenu={(ev) => {
                                ev.preventDefault();
                                ev.stopPropagation();
                                onDeleteKeyframe(clip.id, kf.id);
                              }}
                              style={{ left: `${Math.max(4, Math.min(widthPx - 8, kf.time * zoom))}px` }}
                              title={`Keyframe: ${kf.property}=${kf.value} @ ${kf.time.toFixed(1)}s`}
                              className="absolute bottom-1.5 z-30 h-2.5 w-2.5 rotate-45 bg-amber-400 border border-black cursor-ew-resize hover:scale-125"
                            />
                          ))}

                          {/* Left & Right Trim Handles */}
                          {!locked && cursorTool === "select" && (
                            <>
                              <div
                                onPointerDown={startTrimDrag(clip, "left")}
                                onClick={(e) => e.stopPropagation()}
                                title="Drag left edge to trim In"
                                className="absolute -left-1 top-1/2 -translate-y-1/2 z-30 h-7 w-2 rounded-sm bg-zinc-100 border border-zinc-900 cursor-ew-resize"
                              />
                              <div
                                onPointerDown={startTrimDrag(clip, "right")}
                                onClick={(e) => e.stopPropagation()}
                                title="Drag right edge to trim Out"
                                className="absolute -right-1 top-1/2 -translate-y-1/2 z-30 h-7 w-2 rounded-sm bg-zinc-100 border border-zinc-900 cursor-ew-resize"
                              />
                            </>
                          )}
                        </div>
                      );
                    })}

                    {/* Only show Transition Badge if user explicitly added one (right-click to remove) */}
                    {trackIdx === 3 &&
                      mainTrackClips.slice(0, -1).map((c, idx) => {
                        const next = mainTrackClips[idx + 1];
                        const endT = c.timelineStart + clipTimelineDuration(c);
                        if (Math.abs(next.timelineStart - endT) > 1.5) return null;
                        const existing = transitions.find((tr) => tr.afterClipId === c.id && tr.type !== "cut");
                        if (!existing) return null;
                        return (
                          <button
                            key={`tr-${c.id}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTransition(c.id);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              onRemoveTransition(c.id);
                            }}
                            style={{ left: `${endT * zoom}px` }}
                            title={`Transition: ${existing.type} (${existing.duration}s) — click to edit, right-click to remove`}
                            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex h-5 w-5 items-center justify-center rounded-md border bg-fuchsia-500 border-white text-white shadow-lg cursor-pointer hover:scale-110 transition-transform"
                          >
                            <Sparkles className="h-3 w-3" />
                          </button>
                        );
                      })}
                  </div>
                );
              })}

              {captions.length > 0 && (
                <div className="relative h-5 rounded-md bg-black/50 border border-white/5 overflow-hidden">
                  {captions.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => onSeek(c.start)}
                      style={{ left: `${c.start * zoom}px`, width: `${Math.max(20, (c.end - c.start) * zoom)}px` }}
                      className="absolute top-0.5 bottom-0.5 rounded bg-amber-400/25 border border-amber-400/50 px-1 text-[9px] text-amber-100 truncate cursor-pointer"
                    >
                      {c.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right-Click Clip Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: Math.min(ctxMenu.y, window.innerHeight - 310) }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 rounded-2xl border border-white/15 bg-[#16161d]/95 backdrop-blur-xl p-1.5 shadow-2xl text-xs text-zinc-200 space-y-0.5"
        >
          {[
            { label: "Split at Playhead (S)", icon: Scissors, fn: () => onSplitClip(ctxMenu.clipId) },
            { label: "Merge with Next Clip", icon: Layers, fn: () => onMergeWithNext(ctxMenu.clipId) },
            { label: "Delete Left (Q)", icon: ArrowLeftToLine, fn: () => onDeleteLeft() },
            { label: "Delete Right (W)", icon: ArrowRightToLine, fn: () => onDeleteRight() },
            { label: "Copy (Ctrl+C)", icon: Copy, fn: () => onCopyClip(ctxMenu.clipId) },
            { label: "Paste (Ctrl+V)", icon: Layers, fn: () => onPasteClip() },
            { label: "Duplicate (Ctrl+D)", icon: Copy, fn: () => onDuplicateClip(ctxMenu.clipId) },
            { label: "Detach Audio", icon: Music, fn: () => onDetachAudio(ctxMenu.clipId) },
            { label: "Speed Change", icon: Sparkles, fn: () => onOpenSpeedForClip(ctxMenu.clipId) },
            { label: "Add / Edit Transition", icon: Sparkles, fn: () => onSelectTransition(ctxMenu.clipId) },
            { label: "Replace Clip...", icon: RefreshCw, fn: () => onReplaceClip(ctxMenu.clipId) },
            { label: "Ripple Delete (Shift+Del)", icon: Trash2, warn: true, fn: () => onRippleDeleteClip(ctxMenu.clipId) },
            { label: "Delete (Del)", icon: Trash2, danger: true, fn: () => onDeleteClip(ctxMenu.clipId) },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  item.fn();
                  setCtxMenu(null);
                }}
                className={`w-full flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition cursor-pointer ${
                  item.danger
                    ? "text-rose-400 hover:bg-rose-500/15"
                    : item.warn
                    ? "text-amber-300 hover:bg-amber-500/15"
                    : "hover:bg-white/10"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
