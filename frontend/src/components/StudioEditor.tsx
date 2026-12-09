import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileVideo,
  FolderUp,
  Grid3X3,
  Keyboard,
  Loader2,
  PanelLeft,
  Redo2,
  Save,
  Sparkles,
  Undo2,
  Upload,
} from "lucide-react";
import { api, pollTask } from "../api";
import { CaptionItem, ClipMeta, ExportItem, LocalModels, formatBytes } from "../types";
import {
  ALL_TRACKS,
  clipTimelineDuration,
  createDefaultClip,
  createDefaultSplitConfig,
  createDefaultTextProps,
  createInitialTracks,
  type CanvasAspect,
  type ClipTransition,
  type CursorTool,
  type ExportConfig,
  type InOutRange,
  type KeyframeProperty,
  type LayoutTemplate,
  type MediaAsset,
  type SplitScreenConfig,
  type TimelineClip,
  type TimelineMarker,
  type TrackIndex,
  type TrackState,
  type TransitionType,
} from "../types/editorTypes";
import { exportTimelineWithFFmpegWasm } from "../utils/ffmpegWasm";
import { extractWaveformPeaks } from "../utils/waveform";
import { CapCutTimeline } from "./CapCutTimeline";
import { CropAndTextCanvas } from "./CropAndTextCanvas";
import { MediaBinPanel } from "./MediaBinPanel";
import { PropertiesPanel, type InspectorTab } from "./PropertiesPanel";

interface Props {
  clip: ClipMeta | null;
  initialCaptions: CaptionItem[];
  onExportComplete: (exp: ExportItem) => void;
}

export const StudioEditor: React.FC<Props> = ({
  clip,
  initialCaptions,
  onExportComplete,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const replaceClipIdRef = useRef<string | null>(null);

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [showMediaBin, setShowMediaBin] = useState(true);
  const [canvasAspect, setCanvasAspect] = useState<CanvasAspect>("16:9");
  const [layoutTemplate, setLayoutTemplate] = useState<LayoutTemplate>("full");
  const [splitConfig, setSplitConfig] = useState<SplitScreenConfig>(createDefaultSplitConfig);
  const [editingSplitBoxes, setEditingSplitBoxes] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [inOut, setInOut] = useState<InOutRange>({ inPoint: null, outPoint: null });

  const [clips, setClips] = useState<TimelineClip[]>(() =>
    clip
      ? [
          createDefaultClip({
            id: "clip-1",
            track: 3,
            kind: "video",
            label: "Clip 1",
            sourceUrl: `/api/clips/${clip.id}/video`,
            sourceEnd: clip.duration || 30,
          }),
        ]
      : []
  );
  const [draggingExternalFile, setDraggingExternalFile] = useState(false);
  const [transitions, setTransitions] = useState<ClipTransition[]>([]);
  const [past, setPast] = useState<TimelineClip[][]>([]);
  const [future, setFuture] = useState<TimelineClip[][]>([]);
  const [clipboard, setClipboard] = useState<TimelineClip | null>(null);

  const [selectedClipIds, setSelectedClipIds] = useState<string[]>(clip ? ["clip-1"] : []);
  const selectedClipId = selectedClipIds[selectedClipIds.length - 1] ?? null;
  const setSelectedClipId = useCallback((id: string | null) => {
    setSelectedClipIds(id ? [id] : []);
  }, []);
  const [activeTrack, setActiveTrack] = useState<TrackIndex>(2); // V2 default target room for pasted screenshots/overlays
  const [pasteToast, setPasteToast] = useState<string>("");
  const [selectedTransitionAfterId, setSelectedTransitionAfterId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("transform");

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [zoom, setZoom] = useState(24);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [cursorTool, setCursorTool] = useState<CursorTool>("select");
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [markers, setMarkers] = useState<TimelineMarker[]>([]);
  const [tracks, setTracks] = useState<Record<TrackIndex, TrackState>>(createInitialTracks);
  const [masterVolume, setMasterVolume] = useState(100);
  const [masterMuted, setMasterMuted] = useState(false);
  const [waveform, setWaveform] = useState<number[]>([]);

  // Captions
  const [captions, setCaptions] = useState<CaptionItem[]>(initialCaptions);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [models, setModels] = useState<LocalModels | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [genMsg, setGenMsg] = useState("");

  // Export Modal
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCfg, setExportCfg] = useState<ExportConfig>({
    resolution: "1080p",
    fps: 60,
    format: "MP4",
    quality: "medium",
  });
  const [exportBusy, setExportBusy] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportMsg, setExportMsg] = useState("");
  const [exportErr, setExportErr] = useState("");
  const [wasmResult, setWasmResult] = useState<{ url: string; sizeBytes: number } | null>(null);

  // Sync incoming VOD clip AND auto-restore any saved project for this clip!
  useEffect(() => {
    if (!clip) return;
    const url = `/api/clips/${clip.id}/video`;
    const defaultClips = [
      createDefaultClip({
        id: "clip-1",
        track: 3,
        kind: "video",
        label: "Clip 1",
        sourceUrl: url,
        sourceEnd: clip.duration || 30,
      }),
    ];

    const restoreSaved = async () => {
      let saved: Record<string, unknown> | null = null;
      try {
        const res = await api.getProject(clip.id);
        if (res.project) saved = res.project;
      } catch {
        /* ignore */
      }
      if (!saved) {
        try {
          const raw = localStorage.getItem(`clipstudio_proj_${clip.id}`);
          if (raw) saved = JSON.parse(raw);
        } catch {
          /* ignore */
        }
      }
      if (saved && Array.isArray(saved.clips) && (saved.clips as TimelineClip[]).length > 0) {
        setClips(saved.clips as TimelineClip[]);
        if (Array.isArray(saved.transitions)) setTransitions(saved.transitions as ClipTransition[]);
        if (Array.isArray(saved.markers)) setMarkers(saved.markers as TimelineMarker[]);
        if (Array.isArray(saved.captions)) setCaptions(saved.captions as CaptionItem[]);
        if (typeof saved.canvasAspect === "string") setCanvasAspect(saved.canvasAspect as CanvasAspect);
        if (typeof saved.layoutTemplate === "string") setLayoutTemplate(saved.layoutTemplate as LayoutTemplate);
        if (saved.splitConfig && typeof saved.splitConfig === "object") {
          setSplitConfig({ ...createDefaultSplitConfig(), ...(saved.splitConfig as Partial<SplitScreenConfig>) });
        }
        setSelectedClipId((saved.clips as TimelineClip[])[0].id);
        setPasteToast("Restored saved project!");
        window.setTimeout(() => setPasteToast(""), 2400);
      } else {
        setClips(defaultClips);
        setSelectedClipId("clip-1");
        setCaptions(initialCaptions);
      }
      setPast([]);
      setFuture([]);
      setCurrentTime(0);
      setPlaying(false);
      const dur = clip.duration || 30;
      setZoom(Math.max(4, Math.min(80, Math.round(900 / Math.max(10, dur)))));
      extractWaveformPeaks(url, 140).then(setWaveform);
    };
    restoreSaved();
  }, [clip?.id, initialCaptions]);

  // Auto-save project to localStorage + backend project.json (debounced) so you NEVER lose your edit!
  useEffect(() => {
    if (!clip || clips.length === 0) return;
    const t = window.setTimeout(() => {
      const data = { clips, transitions, markers, captions, canvasAspect, layoutTemplate, splitConfig, inOut };
      try {
        localStorage.setItem(`clipstudio_proj_${clip.id}`, JSON.stringify(data));
      } catch {
        /* ignore quota */
      }
      api.saveProject(clip.id, data).catch(() => {});
    }, 900);
    return () => window.clearTimeout(t);
  }, [clip, clips, transitions, markers, captions, canvasAspect, layoutTemplate, inOut]);

  useEffect(() => {
    api.getModels().then(setModels).catch(() => {});
  }, []);

  // History helpers
  const commitClips = useCallback((updater: (prev: TimelineClip[]) => TimelineClip[]) => {
    setClips((prev) => {
      setPast((p) => [...p.slice(-30), prev]);
      setFuture([]);
      return updater(prev);
    });
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setClips((curr) => {
        setFuture((f) => [curr, ...f.slice(0, 30)]);
        return previous;
      });
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setClips((curr) => {
        setPast((p) => [...p.slice(-30), curr]);
        return next;
      });
      return f.slice(1);
    });
  }, []);

  const updateClip = useCallback(
    (id: string, patch: Partial<TimelineClip>, recordHistory = true) => {
      const fn = (prev: TimelineClip[]) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
      if (recordHistory) commitClips(fn);
      else setClips(fn);
    },
    [commitClips]
  );

  const handleMoveClips = useCallback(
    (updates: Array<{ id: string; timelineStart: number; track?: TrackIndex }>) => {
      const byId = new Map(updates.map((u) => [u.id, u]));
      setClips((prev) =>
        prev.map((c) => {
          const u = byId.get(c.id);
          if (!u) return c;
          return {
            ...c,
            timelineStart: u.timelineStart,
            track: u.track !== undefined ? u.track : c.track,
          };
        })
      );
    },
    []
  );

  const handleToggleSelectClip = useCallback((id: string, additive: boolean) => {
    setSelectedClipIds((prev) => {
      if (!additive) return [id];
      return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
    });
  }, []);

  const handleSelectRoom = useCallback(
    (trackIdx: TrackIndex, additive: boolean) => {
      setActiveTrack(trackIdx);
      const roomIds = clips.filter((c) => c.track === trackIdx).map((c) => c.id);
      if (roomIds.length === 0) {
        if (!additive) setSelectedClipIds([]);
        return;
      }
      setSelectedClipIds((prev) => {
        if (!additive) return roomIds;
        const merged = new Set([...prev, ...roomIds]);
        return Array.from(merged);
      });
      setPasteToast(`Selected ${roomIds.length} clip${roomIds.length === 1 ? "" : "s"} in track`);
      window.setTimeout(() => setPasteToast(""), 1600);
    },
    [clips]
  );

  const allVideoClips = useMemo(
    () => clips.filter((c) => c.kind === "video" || c.kind === "freeze"),
    [clips]
  );

  // ALL active video/freeze clips at currentTime, deduplicated per track (no double-mount at cut edges,
  // and 0.04s micro-bridge so adjacent cuts never flash a 1-frame black screen!)
  const activeVideoClips = useMemo(() => {
    const byTrack = new Map<TrackIndex, TimelineClip>();
    const videoClips = clips
      .filter((c) => (c.kind === "video" || c.kind === "freeze") && !tracks[c.track].hidden)
      .sort((a, b) => a.timelineStart - b.timelineStart);

    for (const c of videoClips) {
      const end = c.timelineStart + clipTimelineDuration(c);
      if (currentTime >= c.timelineStart - 0.02 && currentTime <= end + 0.02) {
        // Prefer the clip whose timelineStart <= currentTime when crossing exact boundary
        const prev = byTrack.get(c.track);
        if (!prev || currentTime >= c.timelineStart) {
          byTrack.set(c.track, c);
        }
      }
    }
    return Array.from(byTrack.values()).sort((a, b) => b.track - a.track);
  }, [clips, currentTime, tracks]);

  const activeVideoClip = activeVideoClips[activeVideoClips.length - 1] || null;

  const overlayClips = useMemo(() => {
    return clips.filter(
      (c) =>
        (c.kind === "text" || c.kind === "image" || c.kind === "sticker") &&
        !tracks[c.track].hidden &&
        currentTime >= c.timelineStart &&
        currentTime <= c.timelineStart + clipTimelineDuration(c)
    );
  }, [clips, currentTime, tracks]);

  const activeAudioClip = useMemo(() => {
    return (
      clips.find(
        (c) =>
          c.kind === "audio" &&
          currentTime >= c.timelineStart &&
          currentTime <= c.timelineStart + clipTimelineDuration(c)
      ) || null
    );
  }, [clips, currentTime]);

  const totalEditDuration = useMemo(
    () => Math.max(1, ...clips.map((c) => c.timelineStart + clipTimelineDuration(c))),
    [clips]
  );

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) || activeVideoClip || clips[0] || null,
    [clips, selectedClipId, activeVideoClip]
  );
  const effectiveSelectedId = selectedClip?.id || null;

  // Sync Track 4/5 Audio / Music / Voiceover playback with playhead
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!activeAudioClip) {
      a.pause();
      return;
    }
    const localT = Math.max(0, currentTime - activeAudioClip.timelineStart);
    const targetSrcT = Math.min(activeAudioClip.sourceEnd, activeAudioClip.sourceStart + localT * activeAudioClip.speed);
    if (Math.abs(a.currentTime - targetSrcT) > 0.3) a.currentTime = targetSrcT;
    a.playbackRate = Math.max(0.1, Math.min(4, activeAudioClip.speed));
    const anySolo = Object.values(tracks).some((t) => t.solo);
    const trackMuted = tracks[activeAudioClip.track].muted || (anySolo && !tracks[activeAudioClip.track].solo);
    const vol = masterMuted || activeAudioClip.muted || trackMuted ? 0 : Math.min(1, (activeAudioClip.volume / 100) * (masterVolume / 100));
    a.volume = vol;
    a.muted = vol === 0;
    if (playing && a.paused) a.play().catch(() => {});
    if (!playing && !a.paused) a.pause();
  }, [activeAudioClip, currentTime, playing, masterVolume, masterMuted, tracks]);

  // Smooth timeline playback clock (handles empty gaps = black frame, freeze frames, loop, and In/Out range!)
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let last = performance.now();
    const rangeStart = inOut.inPoint !== null ? inOut.inPoint : 0;
    const rangeEnd = inOut.outPoint !== null && inOut.outPoint > rangeStart ? inOut.outPoint : totalEditDuration;

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setCurrentTime((t) => {
        const nxt = t + dt;
        if (nxt >= rangeEnd) {
          if (loopEnabled) return rangeStart;
          setPlaying(false);
          if (videoRef.current) videoRef.current.pause();
          if (audioRef.current) audioRef.current.pause();
          return rangeStart;
        }
        return nxt;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, totalEditDuration, loopEnabled, inOut]);

  const togglePlay = useCallback(() => {
    setPlaying((p) => {
      const next = !p;
      const v = videoRef.current;
      if (v) {
        if (next) v.play().catch(() => {});
        else v.pause();
      }
      return next;
    });
  }, []);

  const seekTo = useCallback((t: number) => {
    setCurrentTime(Math.max(0, t));
  }, []);

  // Transport navigation helpers (Prev/Next cut, Snapshot, Media Bin, Project Save)
  const getCutPoints = useCallback(() => {
    const pts = new Set<number>([0, totalEditDuration]);
    clips.forEach((c) => {
      pts.add(Number(c.timelineStart.toFixed(2)));
      pts.add(Number((c.timelineStart + clipTimelineDuration(c)).toFixed(2)));
    });
    markers.forEach((m) => pts.add(Number(m.time.toFixed(2))));
    return Array.from(pts).sort((a, b) => a - b);
  }, [clips, markers, totalEditDuration]);

  const jumpPrevCut = useCallback(() => {
    const pts = getCutPoints();
    const prev = [...pts].reverse().find((p) => p < currentTime - 0.08);
    seekTo(prev ?? 0);
  }, [getCutPoints, currentTime, seekTo]);

  const jumpNextCut = useCallback(() => {
    const pts = getCutPoints();
    const next = pts.find((p) => p > currentTime + 0.08);
    seekTo(next ?? totalEditDuration);
  }, [getCutPoints, currentTime, seekTo, totalEditDuration]);

  const handleSnapshotFrame = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `snapshot_${currentTime.toFixed(1)}s.png`;
    a.click();
  }, [currentTime]);

  // Import files & optionally drop them straight onto the timeline (for Drag-and-Drop & Ctrl+V paste!)
  const handleImportMediaFiles = useCallback(
    (fileList: FileList | File[], autoAddToTimeline = false, preferredTrack?: TrackIndex) => {
      Array.from(fileList).forEach((file) => {
        const url = URL.createObjectURL(file);
        const kind: MediaAsset["kind"] = file.type.startsWith("audio/")
          ? "audio"
          : file.type.startsWith("image/")
          ? "image"
          : "video";
        const asset: MediaAsset = {
          id: `ast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: file.name || (kind === "image" ? `Screenshot ${new Date().toLocaleTimeString()}` : `Pasted ${kind}`),
          kind,
          url,
          duration: kind === "image" ? 4 : 15,
        };
        setAssets((prev) => [asset, ...prev]);

        const addClipNow = (dur: number) => {
          const track: TrackIndex =
            preferredTrack !== undefined
              ? preferredTrack
              : kind === "audio"
              ? 5
              : kind === "image"
              ? activeTrack <= 3
                ? activeTrack
                : 2
              : clips.some((c) => c.track === 3)
              ? 2
              : 3;
          const nc = createDefaultClip({
            id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
            track,
            kind,
            label: asset.name.replace(/\.[^.]+$/, ""),
            sourceUrl: url,
            timelineStart: Number(currentTime.toFixed(2)),
            sourceStart: 0,
            sourceEnd: dur,
          });
          commitClips((prev) => [...prev, nc]);
          setSelectedClipId(nc.id);
          setPasteToast(`Added "${nc.label}" to track`);
          window.setTimeout(() => setPasteToast(""), 2200);
        };

        if (kind === "audio" || kind === "video") {
          const el = document.createElement(kind);
          el.src = url;
          el.onloadedmetadata = () => {
            const realDur = el.duration && isFinite(el.duration) ? Number(el.duration.toFixed(2)) : 15;
            setAssets((prev) => prev.map((x) => (x.id === asset.id ? { ...x, duration: realDur } : x)));
            if (autoAddToTimeline) addClipNow(realDur);
          };
          extractWaveformPeaks(url, 140).then(setWaveform);
        } else if (autoAddToTimeline) {
          addClipNow(4);
        }
      });
    },
    [clips, currentTime, commitClips, activeTrack]
  );

  // Unified Ctrl+V paste: pastes PC screenshots (Win+Shift+S / Snipping Tool), copied images/videos/audio first,
  // and falls back to pasting a copied timeline clip if the OS clipboard has no media!
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const files: File[] = [];
      if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
        for (const f of Array.from(e.clipboardData.files)) {
          if (f.type.startsWith("image/") || f.type.startsWith("video/") || f.type.startsWith("audio/")) {
            files.push(f);
          }
        }
      }
      if (files.length === 0 && e.clipboardData?.items) {
        for (const item of Array.from(e.clipboardData.items)) {
          if (item.kind === "file" || item.type.startsWith("image/")) {
            const f = item.getAsFile();
            if (f && (f.type.startsWith("image/") || f.type.startsWith("video/") || f.type.startsWith("audio/"))) {
              files.push(f);
            }
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        handleImportMediaFiles(files, true, activeTrack <= 3 ? activeTrack : 2);
      } else if (clipboard) {
        e.preventDefault();
        handlePasteClip();
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleImportMediaFiles, activeTrack, clipboard]);

  const handleAddAssetToTimeline = (asset: MediaAsset) => {
    const track: TrackIndex =
      asset.kind === "audio" ? 5 : asset.kind === "image" ? 2 : clips.some((c) => c.track === 3) ? 2 : 3;
    const nc = createDefaultClip({
      id: `clip-${Date.now()}`,
      track,
      kind: asset.kind,
      label: asset.name.replace(/\.[^.]+$/, ""),
      sourceUrl: asset.url,
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: asset.duration || 5,
    });
    commitClips((prev) => [...prev, nc]);
    setSelectedClipId(nc.id);
    if (asset.kind === "audio" || asset.kind === "video") {
      extractWaveformPeaks(asset.url, 140).then(setWaveform);
    }
  };

  const handleAddSticker = (emoji: string, label: string) => {
    const nc = createDefaultClip({
      id: `stk-${Date.now()}`,
      track: 0,
      kind: "sticker",
      label,
      sourceUrl: "",
      stickerContent: emoji,
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: 3,
      transform: { scale: 100, x: 0, y: -18, rotation: 0, flipH: false, flipV: false },
    });
    commitClips((prev) => [...prev, nc]);
    setSelectedClipId(nc.id);
  };

  const handleAddShape = (shape: "rect" | "circle" | "pill" | "lowerThird", color: string) => {
    const nc = createDefaultClip({
      id: `shp-${Date.now()}`,
      track: 0,
      kind: "sticker",
      label: shape,
      sourceUrl: "",
      shapeKind: shape,
      shapeColor: color,
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: 3.5,
    });
    commitClips((prev) => [...prev, nc]);
    setSelectedClipId(nc.id);
  };

  const handleVoiceoverRecorded = (blobUrl: string, dur: number) => {
    const nc = createDefaultClip({
      id: `vo-${Date.now()}`,
      track: 5,
      kind: "audio",
      label: "Voiceover",
      sourceUrl: blobUrl,
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: dur,
    });
    commitClips((prev) => [...prev, nc]);
    setSelectedClipId(nc.id);
  };

  const handleSaveProjectJson = async () => {
    const data = { clips, transitions, markers, captions, canvasAspect, layoutTemplate, inOut };
    if (clip) {
      try {
        localStorage.setItem(`clipstudio_proj_${clip.id}`, JSON.stringify(data));
      } catch {
        /* ignore */
      }
      await api.saveProject(clip.id, data).catch(() => {});
    }
    const payload = JSON.stringify(data, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `kstudio_project_${Date.now()}.json`;
    a.click();
    setPasteToast("Project saved!");
    window.setTimeout(() => setPasteToast(""), 2200);
  };

  const handleLoadProjectJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        if (Array.isArray(parsed.clips) && parsed.clips.length > 0) {
          commitClips(() => parsed.clips);
          if (Array.isArray(parsed.transitions)) setTransitions(parsed.transitions);
          if (Array.isArray(parsed.markers)) setMarkers(parsed.markers);
          if (Array.isArray(parsed.captions)) setCaptions(parsed.captions);
          if (parsed.canvasAspect) setCanvasAspect(parsed.canvasAspect);
          if (parsed.layoutTemplate) setLayoutTemplate(parsed.layoutTemplate);
          setSelectedClipId(parsed.clips[0].id);
          setPasteToast("Project loaded!");
          window.setTimeout(() => setPasteToast(""), 2200);
        }
      } catch {
        setPasteToast("Invalid project JSON file");
        window.setTimeout(() => setPasteToast(""), 2200);
      }
    };
    reader.readAsText(file);
  };

  // Split clip at playhead (or explicit blade click time)
  const handleSplit = useCallback(
    (explicitId?: string, atTime?: number) => {
      const splitT = atTime !== undefined ? atTime : currentTime;
      const target =
        clips.find((c) => c.id === explicitId && !tracks[c.track].locked) ||
        clips.find(
          (c) =>
            !tracks[c.track].locked &&
            splitT > c.timelineStart + 0.15 &&
            splitT < c.timelineStart + clipTimelineDuration(c) - 0.15
        );
      if (!target) return;
      const localT = splitT - target.timelineStart;
      if (localT <= 0.15 || localT >= clipTimelineDuration(target) - 0.15) return;

      const splitSrc = target.sourceStart + localT * target.speed;
      const baseLabel = target.label.replace(/\s*\(\d+\)$/, "");
      const nextNum = clips.length + 1;
      const left: TimelineClip = { ...target, sourceEnd: Number(splitSrc.toFixed(2)) };
      const right: TimelineClip = {
        ...target,
        id: `clip-${Date.now()}`,
        label: `${baseLabel} (${nextNum})`,
        timelineStart: Number(splitT.toFixed(2)),
        sourceStart: Number(splitSrc.toFixed(2)),
        keyframes: [],
      };
      commitClips((prev) => prev.flatMap((c) => (c.id === target.id ? [left, right] : [c])));
      setSelectedClipId(right.id);
    },
    [clips, currentTime, commitClips, tracks]
  );

  // Split ALL unlocked tracks at playhead (Ctrl+Shift+B)
  const handleSplitAllTracks = useCallback(() => {
    const t = currentTime;
    let changed = false;
    const next = clips.flatMap((c) => {
      if (tracks[c.track].locked) return [c];
      const localT = t - c.timelineStart;
      if (localT <= 0.15 || localT >= clipTimelineDuration(c) - 0.15) return [c];
      changed = true;
      const splitSrc = c.sourceStart + localT * c.speed;
      return [
        { ...c, sourceEnd: Number(splitSrc.toFixed(2)) },
        {
          ...c,
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          label: `${c.label} (2)`,
          timelineStart: Number(t.toFixed(2)),
          sourceStart: Number(splitSrc.toFixed(2)),
          keyframes: [],
        },
      ];
    });
    if (changed) commitClips(() => next);
  }, [clips, currentTime, tracks, commitClips]);

  // Delete Left of playhead (Q — Top Trim)
  const handleDeleteLeft = useCallback(() => {
    const target =
      clips.find((c) => c.id === selectedClipId && !tracks[c.track].locked) ||
      clips.find(
        (c) =>
          !tracks[c.track].locked &&
          currentTime > c.timelineStart + 0.1 &&
          currentTime < c.timelineStart + clipTimelineDuration(c) - 0.1
      );
    if (!target) return;
    const localT = currentTime - target.timelineStart;
    if (localT <= 0.1 || localT >= clipTimelineDuration(target) - 0.1) return;
    const newSrcStart = target.sourceStart + localT * target.speed;
    const shift = localT;
    commitClips((prev) =>
      prev.map((c) => {
        if (c.id === target.id) {
          return { ...c, sourceStart: Number(newSrcStart.toFixed(2)) };
        }
        if (c.track === target.track && c.timelineStart > target.timelineStart) {
          return { ...c, timelineStart: Math.max(0, Number((c.timelineStart - shift).toFixed(2))) };
        }
        return c;
      })
    );
    setCurrentTime(target.timelineStart);
  }, [clips, selectedClipId, currentTime, tracks, commitClips]);

  // Delete Right of playhead (W — Tail Trim)
  const handleDeleteRight = useCallback(() => {
    const target =
      clips.find((c) => c.id === selectedClipId && !tracks[c.track].locked) ||
      clips.find(
        (c) =>
          !tracks[c.track].locked &&
          currentTime > c.timelineStart + 0.1 &&
          currentTime < c.timelineStart + clipTimelineDuration(c) - 0.1
      );
    if (!target) return;
    const localT = currentTime - target.timelineStart;
    if (localT <= 0.1 || localT >= clipTimelineDuration(target) - 0.1) return;
    const oldDur = clipTimelineDuration(target);
    const removedDur = oldDur - localT;
    const newSrcEnd = target.sourceStart + localT * target.speed;
    commitClips((prev) =>
      prev.map((c) => {
        if (c.id === target.id) {
          return { ...c, sourceEnd: Number(newSrcEnd.toFixed(2)) };
        }
        if (c.track === target.track && c.timelineStart > target.timelineStart) {
          return { ...c, timelineStart: Math.max(0, Number((c.timelineStart - removedDur).toFixed(2))) };
        }
        return c;
      })
    );
  }, [clips, selectedClipId, currentTime, tracks, commitClips]);

  // Delete Clip(s): supports single or multi-selected clips & automatically closes gaps on Main Video track (V1)!
  const handleDeleteClip = useCallback(
    (id: string) => {
      const idsToDelete =
        selectedClipIds.length > 1 && selectedClipIds.includes(id) ? selectedClipIds : [id];
      const deleteSet = new Set(
        idsToDelete.filter((cid) => {
          const c = clips.find((x) => x.id === cid);
          return c && !tracks[c.track].locked;
        })
      );
      if (deleteSet.size === 0) return;
      commitClips((prev) => {
        const remaining = prev.filter((c) => !deleteSet.has(c.id));
        // Close gaps on Main Video track (V1 = 3) if any V1 clip was removed
        const hadV1 = prev.some((c) => deleteSet.has(c.id) && c.track === 3);
        if (!hadV1) return remaining;
        const v1 = remaining.filter((c) => c.track === 3).sort((a, b) => a.timelineStart - b.timelineStart);
        let cursor = 0;
        const packed = new Map<string, number>();
        for (const c of v1) {
          packed.set(c.id, Number(cursor.toFixed(2)));
          cursor += clipTimelineDuration(c);
        }
        return remaining.map((c) => (packed.has(c.id) ? { ...c, timelineStart: packed.get(c.id)! } : c));
      });
      setSelectedClipIds((prev) => prev.filter((x) => !deleteSet.has(x)));
    },
    [clips, tracks, commitClips, selectedClipIds]
  );

  // Real Merge: merges 2+ selected clips (or clip + neighbor) into ONE real clip — even across different MP4 files via native FFmpeg!
  const handleMergeWithNext = useCallback(
    async (id: string) => {
      const target = clips.find((c) => c.id === id);
      if (!target || tracks[target.track].locked) return;

      const multiOnTrack = clips
        .filter((c) => selectedClipIds.includes(c.id) && c.track === target.track)
        .sort((a, b) => a.timelineStart - b.timelineStart);

      let toMerge: TimelineClip[] = [];
      if (multiOnTrack.length >= 2) {
        toMerge = multiOnTrack;
      } else {
        const sameTrack = clips
          .filter((c) => c.track === target.track)
          .sort((a, b) => a.timelineStart - b.timelineStart);
        const idx = sameTrack.findIndex((c) => c.id === id);
        if (sameTrack.length < 2 || idx < 0) {
          setPasteToast("Select 2+ clips (or add another clip on this track) to merge");
          window.setTimeout(() => setPasteToast(""), 2200);
          return;
        }
        toMerge =
          idx < sameTrack.length - 1
            ? [sameTrack[idx], sameTrack[idx + 1]]
            : [sameTrack[idx - 1], sameTrack[idx]];
      }

      const first = toMerge[0];
      const allSameSource = toMerge.every((c) => c.kind === first.kind && c.sourceUrl === first.sourceUrl);
      const isContiguous =
        allSameSource &&
        toMerge.every((c, i) => i === 0 || Math.abs(toMerge[i - 1].sourceEnd - c.sourceStart) <= 0.25);

      // Fast in-memory merge when clips are contiguous slices of the exact same source video
      if (isContiguous) {
        const mergedStart = Math.min(...toMerge.map((c) => c.sourceStart));
        const mergedEnd = Math.max(...toMerge.map((c) => c.sourceEnd));
        const removeIds = new Set(toMerge.slice(1).map((c) => c.id));
        commitClips((prev) => {
          const next = prev
            .filter((c) => !removeIds.has(c.id))
            .map((c) => (c.id === first.id ? { ...c, sourceStart: mergedStart, sourceEnd: mergedEnd } : c));
          const ordered = next
            .filter((c) => c.track === target.track)
            .sort((a, b) => a.timelineStart - b.timelineStart);
          let cursor = ordered[0]?.timelineStart ?? 0;
          const packed = new Map<string, number>();
          for (const c of ordered) {
            packed.set(c.id, Number(cursor.toFixed(2)));
            cursor += clipTimelineDuration(c);
          }
          return next.map((c) => (packed.has(c.id) ? { ...c, timelineStart: packed.get(c.id)! } : c));
        });
        setSelectedClipId(first.id);
        setPasteToast(`Merged ${toMerge.length} clips into one!`);
        window.setTimeout(() => setPasteToast(""), 2000);
        return;
      }

      // Different video files (or non-contiguous cuts): run native FFmpeg concat into ONE real seamless MP4!
      if (toMerge.every((c) => c.kind === "video")) {
        try {
          setPasteToast(`Merging ${toMerge.length} video clips with FFmpeg...`);
          const segments: Array<{ sourceUrl: string; sourceStart: number; sourceEnd: number; speed: number }> = [];
          for (const seg of toMerge) {
            let serverUrl = seg.sourceUrl;
            if (serverUrl.startsWith("blob:")) {
              const uploaded = await api.uploadMediaBlob(serverUrl);
              serverUrl = uploaded.url;
            }
            segments.push({
              sourceUrl: serverUrl,
              sourceStart: seg.sourceStart,
              sourceEnd: seg.sourceEnd,
              speed: seg.speed,
            });
          }
          const merged = await api.mergeClips(segments);
          const mergedClip = createDefaultClip({
            id: `clip-${Date.now()}`,
            track: first.track,
            kind: "video",
            label: `${first.label} + Merged`,
            sourceUrl: merged.url,
            timelineStart: first.timelineStart,
            sourceStart: 0,
            sourceEnd: merged.duration || toMerge.reduce((acc, c) => acc + clipTimelineDuration(c), 0),
          });
          const removeIds = new Set(toMerge.map((c) => c.id));
          commitClips((prev) => {
            const next = [...prev.filter((c) => !removeIds.has(c.id)), mergedClip];
            const ordered = next
              .filter((c) => c.track === first.track)
              .sort((a, b) => a.timelineStart - b.timelineStart);
            let cursor = ordered[0]?.timelineStart ?? 0;
            const packed = new Map<string, number>();
            for (const c of ordered) {
              packed.set(c.id, Number(cursor.toFixed(2)));
              cursor += clipTimelineDuration(c);
            }
            return next.map((c) => (packed.has(c.id) ? { ...c, timelineStart: packed.get(c.id)! } : c));
          });
          setSelectedClipId(mergedClip.id);
          extractWaveformPeaks(merged.url, 140).then(setWaveform);
          setPasteToast(`Merged ${toMerge.length} clips into one seamless video!`);
          window.setTimeout(() => setPasteToast(""), 2400);
        } catch (err) {
          setPasteToast(err instanceof Error ? err.message : "Merge failed");
          window.setTimeout(() => setPasteToast(""), 3000);
        }
      }
    },
    [clips, tracks, commitClips, selectedClipIds, setSelectedClipId]
  );

  // Ripple Delete (Shift+Delete): deletes selected clip(s) AND closes gaps on affected tracks
  const handleRippleDeleteClip = useCallback(
    (id: string) => {
      const idsToDelete =
        selectedClipIds.length > 1 && selectedClipIds.includes(id) ? selectedClipIds : [id];
      const deleteSet = new Set(
        idsToDelete.filter((cid) => {
          const c = clips.find((x) => x.id === cid);
          return c && !tracks[c.track].locked;
        })
      );
      if (deleteSet.size === 0) return;
      const affectedTracks = new Set(
        clips.filter((c) => deleteSet.has(c.id)).map((c) => c.track)
      );
      commitClips((prev) => {
        const remaining = prev.filter((c) => !deleteSet.has(c.id));
        const packed = new Map<string, number>();
        affectedTracks.forEach((tIdx) => {
          const ordered = remaining
            .filter((c) => c.track === tIdx)
            .sort((a, b) => a.timelineStart - b.timelineStart);
          let cursor = 0;
          for (const c of ordered) {
            packed.set(c.id, Number(cursor.toFixed(2)));
            cursor += clipTimelineDuration(c);
          }
        });
        return remaining.map((c) => (packed.has(c.id) ? { ...c, timelineStart: packed.get(c.id)! } : c));
      });
      setSelectedClipIds((prev) => prev.filter((x) => !deleteSet.has(x)));
    },
    [clips, tracks, commitClips, selectedClipIds]
  );

  // Close all empty gaps on ALL unlocked tracks
  const handleCloseGaps = useCallback(() => {
    commitClips((prev) => {
      const packed = new Map<string, number>();
      ALL_TRACKS.forEach((tIdx) => {
        if (tracks[tIdx].locked) return;
        const trackClips = prev.filter((c) => c.track === tIdx).sort((a, b) => a.timelineStart - b.timelineStart);
        let cursor = 0;
        for (const c of trackClips) {
          packed.set(c.id, Number(cursor.toFixed(2)));
          cursor += clipTimelineDuration(c);
        }
      });
      return prev.map((c) => (packed.has(c.id) ? { ...c, timelineStart: packed.get(c.id)! } : c));
    });
  }, [tracks, commitClips]);

  const handleFitTimeline = useCallback(() => {
    const maxEnd = Math.max(10, ...clips.map((c) => c.timelineStart + clipTimelineDuration(c)));
    setZoom(Math.max(4, Math.min(200, Math.round(860 / maxEnd))));
  }, [clips]);

  const handleAddMarker = useCallback(() => {
    const colors = ["#34d399", "#f59e0b", "#38bdf8", "#f472b6", "#a78bfa"];
    setMarkers((prev) => [
      ...prev,
      {
        id: `mk-${Date.now()}`,
        time: Number(currentTime.toFixed(2)),
        label: `Marker ${prev.length + 1}`,
        color: colors[prev.length % colors.length],
      },
    ]);
  }, [currentTime]);

  const handleDuplicateClip = useCallback(
    (id: string) => {
      const orig = clips.find((c) => c.id === id);
      if (!orig) return;
      const copy: TimelineClip = {
        ...structuredClone(orig),
        id: `clip-${Date.now()}`,
        label: `${orig.label} Copy`,
        timelineStart: Number((orig.timelineStart + clipTimelineDuration(orig) + 0.2).toFixed(2)),
      };
      commitClips((prev) => [...prev, copy]);
      setSelectedClipId(copy.id);
    },
    [clips, commitClips]
  );

  const handleCopyClip = useCallback(
    (id: string) => {
      const orig = clips.find((c) => c.id === id);
      if (orig) setClipboard(structuredClone(orig));
    },
    [clips]
  );

  const handlePasteClip = useCallback(() => {
    if (!clipboard) return;
    const pasted: TimelineClip = {
      ...structuredClone(clipboard),
      id: `clip-${Date.now()}`,
      label: `${clipboard.label} Paste`,
      timelineStart: Number(currentTime.toFixed(2)),
    };
    commitClips((prev) => [...prev, pasted]);
    setSelectedClipId(pasted.id);
  }, [clipboard, currentTime, commitClips]);

  // Detach audio -> creates separate audio clip on Track 4 (A1) & mutes video
  const handleDetachAudio = useCallback(
    (id: string) => {
      const orig = clips.find((c) => c.id === id);
      if (!orig || orig.kind !== "video") return;
      const audioClip = createDefaultClip({
        id: `aud-${Date.now()}`,
        track: 4,
        kind: "audio",
        label: `${orig.label} Audio`,
        sourceUrl: orig.sourceUrl,
        timelineStart: orig.timelineStart,
        sourceStart: orig.sourceStart,
        sourceEnd: orig.sourceEnd,
        speed: orig.speed,
        volume: orig.volume,
      });
      commitClips((prev) => [
        ...prev.map((c) => (c.id === id ? { ...c, muted: true } : c)),
        audioClip,
      ]);
      setSelectedClipId(audioClip.id);
    },
    [clips, commitClips]
  );

  // Freeze frame at current playhead (captures current video frame to dataURL and inserts a 3s freeze clip)
  const handleFreezeFrame = useCallback(() => {
    const v = videoRef.current;
    if (!v || !activeVideoClip) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const freezeClip = createDefaultClip({
      id: `freeze-${Date.now()}`,
      track: 1,
      kind: "freeze",
      label: "Freeze Frame",
      sourceUrl: activeVideoClip.sourceUrl,
      freezeImageUrl: dataUrl,
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: 3,
    });
    commitClips((prev) => [...prev, freezeClip]);
    setSelectedClipId(freezeClip.id);
  }, [activeVideoClip, currentTime, commitClips]);

  // Add Text Clip onto Overlay Track 0
  const handleAddTextClip = useCallback(() => {
    const tc = createDefaultClip({
      id: `txt-${Date.now()}`,
      track: 0,
      kind: "text",
      label: "NEW TEXT",
      sourceUrl: "",
      timelineStart: Number(currentTime.toFixed(2)),
      sourceStart: 0,
      sourceEnd: 3.5,
      textProps: createDefaultTextProps("NEW TEXT"),
    });
    commitClips((prev) => [...prev, tc]);
    setSelectedClipId(tc.id);
    setInspectorTab("text");
  }, [currentTime, commitClips]);

  // File Upload / Replace Clip
  const handleFileChosen = (file: File) => {
    const url = URL.createObjectURL(file);
    extractWaveformPeaks(url, 140).then(setWaveform);

    const replaceId = replaceClipIdRef.current;
    replaceClipIdRef.current = null;

    if (replaceId) {
      updateClip(replaceId, { sourceUrl: url, label: file.name.replace(/\.[^.]+$/, "") });
      return;
    }

    const newClip = createDefaultClip({
      id: `clip-${Date.now()}`,
      track: clips.some((c) => c.track === 3) ? 2 : 3,
      kind: "video",
      label: file.name.replace(/\.[^.]+$/, ""),
      sourceUrl: url,
      timelineStart: 0,
      sourceStart: 0,
      sourceEnd: 30,
    });
    commitClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
  };

  // Keyframe helpers
  const handleAddKeyframe = (clipId: string, prop: KeyframeProperty, value: number) => {
    const target = clips.find((c) => c.id === clipId);
    if (!target) return;
    const localT = Math.max(0, Math.min(clipTimelineDuration(target), Number((currentTime - target.timelineStart).toFixed(2))));
    const nextKfs = [
      ...target.keyframes.filter((k) => !(k.property === prop && Math.abs(k.time - localT) < 0.1)),
      { id: `kf-${Date.now()}`, property: prop, time: localT, value },
    ];
    updateClip(clipId, { keyframes: nextKfs });
  };

  const handleUpdateKeyframe = (clipId: string, kfId: string, time: number) => {
    const target = clips.find((c) => c.id === clipId);
    if (!target) return;
    updateClip(
      clipId,
      { keyframes: target.keyframes.map((k) => (k.id === kfId ? { ...k, time } : k)) },
      false
    );
  };

  const handleDeleteKeyframe = (clipId: string, kfId: string) => {
    const target = clips.find((c) => c.id === clipId);
    if (!target) return;
    updateClip(clipId, { keyframes: target.keyframes.filter((k) => k.id !== kfId) });
  };

  // Transition update / remove
  const handleUpdateTransition = (afterClipId: string, type: TransitionType, duration: number) => {
    if (type === "cut") {
      setTransitions((prev) => prev.filter((t) => t.afterClipId !== afterClipId));
      return;
    }
    setTransitions((prev) => {
      const exists = prev.find((t) => t.afterClipId === afterClipId);
      if (exists) return prev.map((t) => (t.afterClipId === afterClipId ? { ...t, type, duration } : t));
      return [...prev, { id: `tr-${Date.now()}`, afterClipId, type, duration }];
    });
  };

  const handleRemoveTransition = (afterClipId: string) => {
    setTransitions((prev) => prev.filter((t) => t.afterClipId !== afterClipId));
    if (selectedTransitionAfterId === afterClipId) setSelectedTransitionAfterId(null);
  };

  // 14. KEYBOARD SHORTCUTS
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        handleSplitAllTracks();
      } else if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") || (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        handleSplit(selectedClipId || undefined);
      } else if (e.key.toLowerCase() === "q" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleDeleteLeft();
      } else if (e.key.toLowerCase() === "w" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleDeleteRight();
      } else if (e.key.toLowerCase() === "v" && !e.ctrlKey && !e.metaKey) {
        setCursorTool("select");
      } else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey) {
        setCursorTool("blade");
      } else if (e.key.toLowerCase() === "m" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleAddMarker();
      } else if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey) {
        setSnapEnabled((s) => !s);
      } else if (e.shiftKey && e.key.toLowerCase() === "z" && !e.ctrlKey) {
        e.preventDefault();
        handleFitTimeline();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedClipId) {
        e.preventDefault();
        if (e.shiftKey) handleRippleDeleteClip(selectedClipId);
        else handleDeleteClip(selectedClipId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && selectedClipId) {
        e.preventDefault();
        handleDuplicateClip(selectedClipId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const unlockedIds = clips.filter((c) => !tracks[c.track].locked).map((c) => c.id);
        setSelectedClipIds(unlockedIds);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && selectedClipId) {
        e.preventDefault();
        handleCopyClip(selectedClipId);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(currentTime - (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTo(currentTime + (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        jumpPrevCut();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        jumpNextCut();
      } else if (e.key === "Home") {
        e.preventDefault();
        seekTo(0);
      } else if (e.key === "End") {
        e.preventDefault();
        seekTo(totalEditDuration);
      } else if (e.key.toLowerCase() === "i" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setInOut((r) => ({ ...r, inPoint: Number(currentTime.toFixed(2)) }));
      } else if (e.key.toLowerCase() === "o" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setInOut((r) => ({ ...r, outPoint: Number(currentTime.toFixed(2)) }));
      } else if (e.altKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        setInOut({ inPoint: null, outPoint: null });
      } else if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekTo(currentTime - 5);
      } else if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPlaying(false);
        videoRef.current?.pause();
        audioRef.current?.pause();
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekTo(currentTime + 5);
      } else if (e.key === "Escape") {
        setSelectedClipId(null);
        setSelectedTransitionAfterId(null);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    togglePlay,
    handleSplit,
    handleSplitAllTracks,
    handleDeleteLeft,
    handleDeleteRight,
    handleDeleteClip,
    handleRippleDeleteClip,
    handleAddMarker,
    handleFitTimeline,
    handleDuplicateClip,
    handleCopyClip,
    handlePasteClip,
    undo,
    redo,
    seekTo,
    currentTime,
    selectedClipId,
  ]);

  // Whisper AI Captions
  const handleRunWhisper = async (modelId: string, lang: string) => {
    if (!clip) {
      setGenMsg("Load a VOD clip for local Whisper AI, or add manual captions above.");
      return;
    }
    setGenBusy(true);
    setGenMsg("Starting local Whisper...");
    try {
      const { task_id } = await api.generateCaptions(clip.id, modelId, lang);
      const res = await pollTask<CaptionItem[]>(task_id, (t) => setGenMsg(`${t.pct}% — ${t.msg}`));
      setCaptions(res || []);
      setBurnCaptions(true);
      setGenMsg(`Generated ${(res || []).length} captions!`);
    } catch (err) {
      setGenMsg(err instanceof Error ? err.message : "Whisper failed");
    } finally {
      setGenBusy(false);
    }
  };

  // FFmpeg.wasm Browser Export
  const handleBrowserExport = async () => {
    setExportBusy(true);
    setExportErr("");
    setWasmResult(null);
    setExportPct(5);
    setExportMsg("Loading FFmpeg.wasm...");
    try {
      const res = await exportTimelineWithFFmpegWasm(
        clips,
        captions,
        burnCaptions,
        exportCfg,
        (pct, msg) => {
          setExportPct(pct);
          setExportMsg(msg);
        }
      );
      setWasmResult({ url: res.url, sizeBytes: res.sizeBytes });
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportBusy(false);
    }
  };

  // Fast Native Local FFmpeg Multi-Track Exporter (100% WYSIWYG: uploads any local blob clips, sends exact stageSize + scale + canvasAspect!)
  const handleFastServerExport = async () => {
    if (!clip) return;
    setExportBusy(true);
    setExportErr("");
    setExportPct(5);
    setExportMsg("Preparing timeline clips & overlays...");
    try {
      await api.saveCaptions(clip.id, captions);

      // Upload any imported local blob: video clips so native FFmpeg reads each clip's ACTUAL video file!
      const blobUrlCache = new Map<string, string>();
      const resolvedClips: TimelineClip[] = [];
      for (const c of clips) {
        if ((c.kind === "video" || c.kind === "audio") && c.sourceUrl.startsWith("blob:")) {
          let serverUrl = blobUrlCache.get(c.sourceUrl);
          if (!serverUrl) {
            setExportMsg(`Uploading imported clip "${c.label}"...`);
            const up = await api.uploadMediaBlob(c.sourceUrl);
            serverUrl = up.url;
            blobUrlCache.set(c.sourceUrl, serverUrl);
          }
          resolvedClips.push({ ...c, sourceUrl: serverUrl });
        } else {
          resolvedClips.push(c);
        }
      }

      // Measure actual preview stage box so Position X/Y & overlay sizes match 1:1 in FFmpeg!
      const stageEl = videoRef.current?.parentElement;
      const stageRect = stageEl?.getBoundingClientRect();
      const stageSize =
        stageRect && stageRect.width > 50 && stageRect.height > 50
          ? { width: Math.round(stageRect.width), height: Math.round(stageRect.height) }
          : undefined;

      // Convert any pasted images / stickers / text clips to transparent PNG data URLs with exact scale
      const overlayPngs: Array<{
        dataUrl: string;
        kind: "image" | "text";
        x: number;
        y: number;
        scale: number;
        start: number;
        end: number;
      }> = [];
      for (const c of resolvedClips) {
        if (c.kind === "image" && c.sourceUrl) {
          try {
            const resp = await fetch(c.sourceUrl);
            const blob = await resp.blob();
            const dataUrl = await new Promise<string>((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(String(r.result || ""));
              r.readAsDataURL(blob);
            });
            overlayPngs.push({
              dataUrl,
              kind: "image",
              x: 0.5 + c.transform.x / 100,
              y: 0.5 + c.transform.y / 100,
              scale: Math.max(0.05, c.transform.scale / 100),
              start: c.timelineStart,
              end: c.timelineStart + clipTimelineDuration(c),
            });
          } catch {
            /* skip unreachable blob */
          }
        } else if (c.kind === "text" && c.textProps) {
          const canvas = document.createElement("canvas");
          canvas.width = 1080;
          canvas.height = 240;
          const ctx = canvas.getContext("2d")!;
          const tp = c.textProps;
          ctx.font = `${tp.italic ? "italic " : ""}${tp.bold ? "800 " : "500 "}${tp.fontSize}px ${tp.font}, sans-serif`;
          ctx.textAlign = tp.align;
          ctx.textBaseline = "middle";
          const tx = tp.align === "left" ? 60 : tp.align === "right" ? 1020 : 540;
          if (tp.outlineWidth > 0) {
            ctx.lineWidth = tp.outlineWidth * 2;
            ctx.strokeStyle = tp.outlineColor;
            ctx.strokeText(tp.text, tx, 120, 1000);
          }
          ctx.fillStyle = tp.color;
          ctx.fillText(tp.text, tx, 120, 1000);
          overlayPngs.push({
            dataUrl: canvas.toDataURL("image/png"),
            kind: "text",
            x: 0.5 + c.transform.x / 100,
            y: 0.5 + c.transform.y / 100,
            scale: Math.max(0.05, c.transform.scale / 100),
            start: c.timelineStart,
            end: c.timelineStart + clipTimelineDuration(c),
          });
        }
      }

      // Optional seam watermark text (e.g. "STREAMING B'DARIJA") rendered crisp on the split line
      if ((layoutTemplate === "splitTop" || layoutTemplate === "splitBottom") && splitConfig.watermarkText.trim()) {
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 180;
        const ctx = canvas.getContext("2d")!;
        ctx.font = "italic 900 58px Inter, Impact, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const label = splitConfig.watermarkText.trim().toUpperCase();
        ctx.lineWidth = 12;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#000000";
        ctx.strokeText(label, 540, 90, 1020);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, 540, 90, 1020);
        overlayPngs.push({
          dataUrl: canvas.toDataURL("image/png"),
          kind: "text",
          x: 0.5,
          y: splitConfig.splitRatio,
          scale: 1.0,
          start: 0,
          end: Math.max(1, totalEditDuration + 1),
        });
      }

      const { task_id } = await api.exportTimeline(clip.id, {
        title: clip.title,
        clips: resolvedClips,
        captions,
        burnCaptions,
        canvasAspect,
        layoutTemplate,
        splitConfig,
        stageSize,
        config: exportCfg,
        overlayPngs,
      });
      const exp = await pollTask<ExportItem>(task_id, (t) => {
        setExportPct(t.pct);
        setExportMsg(t.msg);
      });
      setExportOpen(false);
      onExportComplete(exp);
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportBusy(false);
    }
  };

  const selectedTransition =
    transitions.find((t) => t.afterClipId === (selectedTransitionAfterId || effectiveSelectedId)) || null;

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDraggingExternalFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingExternalFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingExternalFile(false);
        if (e.dataTransfer.files?.length) {
          handleImportMediaFiles(e.dataTransfer.files, true);
        }
      }}
      className="relative w-full px-3 py-2.5 flex flex-col gap-2.5"
    >
      {/* Toast feedback when pasting screenshots or media */}
      {pasteToast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg border border-white/15 bg-[#181a20] px-3.5 py-2 text-xs font-medium text-zinc-100 shadow-lg">
          {pasteToast}
        </div>
      )}

      {/* Global Drag-and-Drop Overlay (drop any PC image/video/audio anywhere!) */}
      {draggingExternalFile && (
        <div
          onDragLeave={() => setDraggingExternalFile(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 pointer-events-none"
        >
          <div className="rounded-xl border border-dashed border-white/30 bg-[#14161c] px-10 py-8 text-center shadow-xl">
            <Upload className="h-8 w-8 text-zinc-300 mx-auto mb-2" />
            <div className="text-base font-semibold text-white">Drop video, image, or audio</div>
            <div className="text-xs text-zinc-400 mt-1">Places media on the timeline at the playhead</div>
          </div>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileChosen(f);
          e.target.value = "";
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleLoadProjectJson(f);
          e.target.value = "";
        }}
      />

      {clips.length === 0 ? (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="glass-panel rounded-lg p-14 text-center space-y-4 cursor-pointer border-dashed hover:border-white/25 transition"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[#1b1d24] border border-white/10 text-zinc-300">
            <FileVideo className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">Open a local video or saved project</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Drop an MP4/WebM file here, import a saved project, or grab a segment from VOD Range.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              className="spring-btn inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Choose Video File
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                projectInputRef.current?.click();
              }}
              className="spring-btn inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#1a1c22] px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
            >
              <FolderUp className="h-3.5 w-3.5" />
              Import Project (.json)
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Hidden synced Audio player for Track 2 Audio / Music / Voiceover */}
          <audio ref={audioRef} src={activeAudioClip?.sourceUrl || undefined} className="hidden" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
            {/* Optional Left Media Bin / Stickers / Voiceover / Templates Drawer */}
            {showMediaBin && (
              <div className="lg:col-span-3">
                <MediaBinPanel
                  assets={assets}
                  canvasAspect={canvasAspect}
                  layoutTemplate={layoutTemplate}
                  splitConfig={splitConfig}
                  editingSplitBoxes={editingSplitBoxes}
                  onUploadAssets={handleImportMediaFiles}
                  onAddAssetToTimeline={handleAddAssetToTimeline}
                  onAddSticker={handleAddSticker}
                  onAddShape={handleAddShape}
                  onVoiceoverRecorded={handleVoiceoverRecorded}
                  onSelectTemplate={(tpl, asp) => {
                    setLayoutTemplate(tpl);
                    if (asp) setCanvasAspect(asp);
                    if (tpl !== "splitTop" && tpl !== "splitBottom") setEditingSplitBoxes(false);
                  }}
                  onUpdateSplitConfig={(patch) => setSplitConfig((prev) => ({ ...prev, ...patch }))}
                  onToggleEditSplitBoxes={() => setEditingSplitBoxes((v) => !v)}
                />
              </div>
            )}

            {/* Center Preview Column */}
            <div className={`${showMediaBin ? "lg:col-span-6" : "lg:col-span-8"} glass-panel rounded-lg p-3 flex flex-col gap-2.5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowMediaBin((s) => !s)}
                    title="Toggle Media Bin & Assets Panel"
                    className={`spring-btn rounded-md border p-1.5 cursor-pointer ${
                      showMediaBin
                        ? "border-white/15 bg-[#242730] text-white"
                        : "border-white/[0.08] bg-[#1a1c22] text-zinc-400 hover:text-white hover:bg-[#242730]"
                    }`}
                  >
                    <PanelLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={past.length === 0}
                    onClick={undo}
                    title="Undo (Ctrl+Z)"
                    className="spring-btn rounded-md border border-white/[0.08] bg-[#1a1c22] p-1.5 text-zinc-300 hover:bg-[#242730] disabled:opacity-30 cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={future.length === 0}
                    onClick={redo}
                    title="Redo (Ctrl+Y)"
                    className="spring-btn rounded-md border border-white/[0.08] bg-[#1a1c22] p-1.5 text-zinc-300 hover:bg-[#242730] disabled:opacity-30 cursor-pointer"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSafeZones((s) => !s)}
                    title="Toggle 9:16 Safe Zones & Rule of Thirds"
                    className={`spring-btn rounded-md border p-1.5 cursor-pointer ${
                      showSafeZones
                        ? "border-blue-400/50 bg-blue-500/15 text-blue-200"
                        : "border-white/[0.08] bg-[#1a1c22] text-zinc-300 hover:bg-[#242730]"
                    }`}
                  >
                    <Grid3X3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShortcutsOpen(true)}
                    title="Keyboard Shortcuts"
                    className="spring-btn rounded-md border border-white/[0.08] bg-[#1a1c22] p-1.5 text-zinc-300 hover:bg-[#242730] cursor-pointer"
                  >
                    <Keyboard className="h-3.5 w-3.5" />
                  </button>

                  <div className="h-4 w-px bg-white/10 mx-1" />

                  <button
                    type="button"
                    onClick={handleSaveProjectJson}
                    title="Save Project (auto-saves + downloads .json backup)"
                    className="spring-btn inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5 text-zinc-400" />
                    Save Project
                  </button>
                  <button
                    type="button"
                    onClick={() => projectInputRef.current?.click()}
                    title="Import Saved Project (.json)"
                    className="spring-btn inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
                  >
                    <FolderUp className="h-3.5 w-3.5 text-zinc-400" />
                    Import Project
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      replaceClipIdRef.current = null;
                      fileInputRef.current?.click();
                    }}
                    className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#1a1c22] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
                  >
                    <FileVideo className="h-3.5 w-3.5 text-zinc-400" />
                    + Clip
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWasmResult(null);
                      setExportErr("");
                      setExportOpen(true);
                    }}
                    className="spring-btn inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export
                  </button>
                </div>
              </div>

              <CropAndTextCanvas
                videoRef={videoRef}
                allVideoClips={allVideoClips}
                activeVideoClips={activeVideoClips}
                overlayClips={overlayClips}
                selectedClip={selectedClip}
                tracks={tracks}
                captions={captions}
                burnCaptions={burnCaptions}
                showCropBox={inspectorTab === "crop"}
                showSafeZones={showSafeZones}
                canvasAspect={canvasAspect}
                layoutTemplate={layoutTemplate}
                splitConfig={splitConfig}
                editingSplitBoxes={editingSplitBoxes}
                playing={playing}
                loopEnabled={loopEnabled}
                masterVolume={masterVolume}
                masterMuted={masterMuted}
                currentTime={currentTime}
                totalDuration={totalEditDuration}
                onCanvasAspectChange={setCanvasAspect}
                onToggleLoop={() => setLoopEnabled((l) => !l)}
                onJumpStart={() => seekTo(inOut.inPoint ?? 0)}
                onJumpEnd={() => seekTo(inOut.outPoint ?? totalEditDuration)}
                onSkipBack={() => seekTo(currentTime - 5)}
                onSkipForward={() => seekTo(currentTime + 5)}
                onStepBackFrame={() => seekTo(currentTime - 1 / 30)}
                onStepForwardFrame={() => seekTo(currentTime + 1 / 30)}
                onPrevCut={jumpPrevCut}
                onNextCut={jumpNextCut}
                onSnapshotFrame={handleSnapshotFrame}
                onSelectClip={setSelectedClipId}
                onUpdateClip={updateClip}
                onApplyCrop={() => setInspectorTab("transform")}
                onUpdateSplitConfig={(patch) => setSplitConfig((prev) => ({ ...prev, ...patch }))}
                onDoneEditSplitBoxes={() => setEditingSplitBoxes(false)}
                onResetCrop={() => {
                  if (activeVideoClip) {
                    updateClip(activeVideoClip.id, {
                      crop: { ...activeVideoClip.crop, x: 0, y: 0, w: 1, h: 1, aspect: "free" },
                    });
                  }
                }}
                onTogglePlay={togglePlay}
                onLoadedMetadata={(cid, dur) => {
                  const target = clips.find((x) => x.id === cid);
                  if (dur > 0 && target && target.sourceEnd === 30 && Math.abs(dur - 30) > 1) {
                    updateClip(cid, { sourceEnd: Number(dur.toFixed(2)) }, false);
                  }
                }}
              />
            </div>

            {/* Right Properties Panel */}
            <div className={showMediaBin ? "lg:col-span-3" : "lg:col-span-4"}>
              <PropertiesPanel
                tab={inspectorTab}
                onTabChange={setInspectorTab}
                selectedClip={selectedClip}
                selectedTransition={selectedTransition}
                selectedTransitionAfterId={selectedTransitionAfterId}
                currentTime={currentTime}
                captions={captions}
                burnCaptions={burnCaptions}
                models={models}
                genBusy={genBusy}
                genMsg={genMsg}
                onUpdateClip={updateClip}
                onApplyCrop={() => setInspectorTab("transform")}
                onFreezeFrame={handleFreezeFrame}
                onDetachAudio={handleDetachAudio}
                onAddTextClip={handleAddTextClip}
                onAddKeyframe={handleAddKeyframe}
                onDeleteKeyframe={handleDeleteKeyframe}
                onUpdateTransition={handleUpdateTransition}
                onRemoveTransition={handleRemoveTransition}
                onAddManualCaption={(text, dur) => {
                  const id = captions.length ? Math.max(...captions.map((c) => c.id)) + 1 : 1;
                  setCaptions((prev) =>
                    [...prev, { id, start: Number(currentTime.toFixed(2)), end: Number((currentTime + dur).toFixed(2)), text, words: [] }].sort(
                      (a, b) => a.start - b.start
                    )
                  );
                  setBurnCaptions(true);
                }}
                onUpdateCaption={(id, text) =>
                  setCaptions((prev) => prev.map((c) => (c.id === id ? { ...c, text } : c)))
                }
                onDeleteCaption={(id) => setCaptions((prev) => prev.filter((c) => c.id !== id))}
                onToggleBurnCaptions={setBurnCaptions}
                onRunWhisper={handleRunWhisper}
                onSeek={seekTo}
              />
            </div>
          </div>

          {/* 3-Track CapCut Timeline */}
          <CapCutTimeline
            clips={clips}
            transitions={transitions}
            markers={markers}
            inOut={inOut}
            tracks={tracks}
            captions={captions}
            waveform={waveform}
            currentTime={currentTime}
            playing={playing}
            cursorTool={cursorTool}
            activeTrack={activeTrack}
            selectedClipId={effectiveSelectedId}
            selectedClipIds={selectedClipIds}
            selectedTransitionId={selectedTransitionAfterId}
            masterVolume={masterVolume}
            masterMuted={masterMuted}
            snapEnabled={snapEnabled}
            zoom={zoom}
            onSelectTrack={setActiveTrack}
            onSelectRoom={handleSelectRoom}
            onToggleSelectClip={handleToggleSelectClip}
            onClearSelection={() => setSelectedClipIds([])}
            onMoveClips={handleMoveClips}
            onCursorToolChange={setCursorTool}
            onZoomChange={setZoom}
            onFitTimeline={handleFitTimeline}
            onToggleSnap={() => setSnapEnabled((s) => !s)}
            onTogglePlay={togglePlay}
            onSeek={seekTo}
            onSelectClip={setSelectedClipId}
            onSelectTransition={(afterId) => {
              setSelectedTransitionAfterId(afterId);
              setInspectorTab("fx");
            }}
            onRemoveTransition={handleRemoveTransition}
            onUpdateTrack={(idx, patch) =>
              setTracks((prev) => ({ ...prev, [idx]: { ...prev[idx], ...patch } }))
            }
            onUpdateClip={updateClip}
            onSplitClip={handleSplit}
            onSplitAllTracks={handleSplitAllTracks}
            onDeleteLeft={handleDeleteLeft}
            onDeleteRight={handleDeleteRight}
            onDeleteClip={handleDeleteClip}
            onRippleDeleteClip={handleRippleDeleteClip}
            onMergeWithNext={handleMergeWithNext}
            onCloseGaps={handleCloseGaps}
            onFreezeFrame={handleFreezeFrame}
            onAddMarker={handleAddMarker}
            onDeleteMarker={(id) => setMarkers((prev) => prev.filter((m) => m.id !== id))}
            onSetInPoint={() => setInOut((r) => ({ ...r, inPoint: Number(currentTime.toFixed(2)) }))}
            onSetOutPoint={() => setInOut((r) => ({ ...r, outPoint: Number(currentTime.toFixed(2)) }))}
            onClearInOut={() => setInOut({ inPoint: null, outPoint: null })}
            onCopyClip={handleCopyClip}
            onPasteClip={handlePasteClip}
            onDuplicateClip={handleDuplicateClip}
            onDetachAudio={handleDetachAudio}
            onOpenSpeedForClip={(id) => {
              setSelectedClipId(id);
              setInspectorTab("speed");
            }}
            onReplaceClip={(id) => {
              replaceClipIdRef.current = id;
              fileInputRef.current?.click();
            }}
            onUpdateKeyframe={handleUpdateKeyframe}
            onDeleteKeyframe={handleDeleteKeyframe}
            onMasterVolumeChange={(v) => {
              setMasterVolume(v);
              if (v > 0) setMasterMuted(false);
            }}
            onToggleMasterMute={() => setMasterMuted((m) => !m)}
          />
        </>
      )}

      {/* Keyboard Shortcuts Cheat Sheet Modal */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel w-full max-w-md rounded-3xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Pro Editor Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Esc
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                ["Space", "Play / Pause"],
                ["V / C", "Select / Blade Tool"],
                ["S / Ctrl+B", "Split Clip"],
                ["Ctrl+Shift+B", "Split All Tracks"],
                ["Q / W", "Delete Left / Right"],
                ["Delete", "Delete Selected Clip"],
                ["Shift+Delete", "Ripple Delete (Close Gap)"],
                ["M", "Add Marker"],
                ["N", "Toggle Snap"],
                ["Shift+Z", "Fit Timeline"],
                ["Ctrl+Z / Y", "Undo / Redo"],
                ["Ctrl+C / V / D", "Copy / Paste / Duplicate"],
                ["← / →", "Step 1 Frame (Shift: 1s)"],
                ["J / K / L", "Rewind / Pause / Forward"],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between rounded-xl bg-black/45 px-2.5 py-1.5 border border-white/8">
                  <span className="font-mono text-[10px] font-bold text-violet-300">{k}</span>
                  <span className="text-[11px] text-zinc-300">{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Export Modal */}
      {exportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="glass-panel w-full max-w-md rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-white">Export MP4</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Native FFmpeg export (recommended) or in-browser FFmpeg.wasm.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-zinc-400 mb-1">Resolution</label>
                <select
                  value={exportCfg.resolution}
                  onChange={(e) => setExportCfg((c) => ({ ...c, resolution: e.target.value as ExportConfig["resolution"] }))}
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-2 text-white"
                >
                  <option value="480p">480p</option>
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                  <option value="4K">4K UHD</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Frame Rate</label>
                <select
                  value={exportCfg.fps}
                  onChange={(e) => setExportCfg((c) => ({ ...c, fps: parseInt(e.target.value, 10) as ExportConfig["fps"] }))}
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-2 text-white"
                >
                  <option value={24}>24 fps (Cinema)</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps (Smooth)</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Quality</label>
                <select
                  value={exportCfg.quality}
                  onChange={(e) => setExportCfg((c) => ({ ...c, quality: e.target.value as ExportConfig["quality"] }))}
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-2 text-white"
                >
                  <option value="low">Low (Smallest)</option>
                  <option value="medium">Medium (Balanced)</option>
                  <option value="high">High (Best)</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">Format</label>
                <input
                  type="text"
                  value="MP4 (H.264)"
                  disabled
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-2 text-zinc-400"
                />
              </div>
            </div>

            {exportBusy && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-zinc-300">
                  <span>{exportMsg}</span>
                  <span className="font-mono">{exportPct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    style={{ width: `${exportPct}%` }}
                    className="h-full bg-blue-500 transition-all duration-300"
                  />
                </div>
              </div>
            )}

            {wasmResult && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5">
                <div className="text-xs font-medium text-emerald-200">
                  Export complete ({formatBytes(wasmResult.sizeBytes)})
                </div>
                <a
                  href={wasmResult.url}
                  download={`kstudio_${exportCfg.resolution}_${exportCfg.fps}fps.mp4`}
                  className="spring-btn w-full inline-flex items-center justify-center gap-2 rounded-md bg-zinc-100 py-2 text-xs font-semibold text-zinc-950 hover:bg-white"
                >
                  <Download className="h-4 w-4" />
                  Download MP4
                </a>
              </div>
            )}

            {exportErr && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {exportErr}
              </div>
            )}

            <div className="flex flex-col gap-2 pt-1">
              {clip && (
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={handleFastServerExport}
                  className="spring-btn w-full inline-flex items-center justify-center gap-2 rounded-md bg-zinc-100 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50 cursor-pointer"
                >
                  {exportBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  Export MP4 (Fast Native FFmpeg → Downloads)
                </button>
              )}

              <button
                type="button"
                disabled={exportBusy}
                onClick={handleBrowserExport}
                className="spring-btn w-full inline-flex items-center justify-center gap-2 rounded-md border border-white/10 bg-[#1a1c22] py-2 text-xs font-medium text-zinc-200 hover:bg-[#242730] disabled:opacity-50 cursor-pointer"
              >
                {exportBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-zinc-400" />}
                Export in Browser (FFmpeg.wasm — clips &lt;150MB)
              </button>

              <button
                type="button"
                disabled={exportBusy}
                onClick={() => setExportOpen(false)}
                className="text-xs text-zinc-400 hover:text-white py-1 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
