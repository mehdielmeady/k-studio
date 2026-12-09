import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Maximize,
  Pause,
  Play,
  Repeat,
  Rewind,
  SkipBack,
  SkipForward,
} from "lucide-react";
import type { CaptionItem } from "../types";
import {
  clipTimelineDuration,
  evalKeyframe,
  type CanvasAspect,
  type LayoutTemplate,
  type MaskShape,
  type SplitRegion,
  type SplitScreenConfig,
  type TextAnimation,
  type TimelineClip,
  type TrackIndex,
  type TrackState,
} from "../types/editorTypes";

interface Props {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  allVideoClips: TimelineClip[];    // ALL video/freeze clips on timeline (for zero-black-screen preloading!)
  activeVideoClips: TimelineClip[]; // ordered bottom -> top (V1 -> V2 -> V3)
  overlayClips: TimelineClip[];     // TXT / Stickers / Images
  selectedClip: TimelineClip | null;
  tracks: Record<TrackIndex, TrackState>;
  captions: CaptionItem[];
  burnCaptions: boolean;
  showCropBox: boolean;
  showSafeZones: boolean;
  canvasAspect: CanvasAspect;
  layoutTemplate: LayoutTemplate;
  splitConfig: SplitScreenConfig;
  editingSplitBoxes: boolean;
  playing: boolean;
  loopEnabled: boolean;
  masterVolume: number;
  masterMuted: boolean;
  currentTime: number;
  totalDuration: number;
  onCanvasAspectChange: (a: CanvasAspect) => void;
  onToggleLoop: () => void;
  onJumpStart: () => void;
  onJumpEnd: () => void;
  onSkipBack: () => void;
  onSkipForward: () => void;
  onStepBackFrame: () => void;
  onStepForwardFrame: () => void;
  onPrevCut: () => void;
  onNextCut: () => void;
  onSnapshotFrame: () => void;
  onSelectClip: (id: string) => void;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onApplyCrop: () => void;
  onResetCrop: () => void;
  onUpdateSplitConfig: (patch: Partial<SplitScreenConfig>) => void;
  onDoneEditSplitBoxes: () => void;
  onTogglePlay: () => void;
  onLoadedMetadata: (clipId: string, dur: number, w: number, h: number) => void;
}

function computeMaskStyle(shape: MaskShape, invert: boolean, feather: number): React.CSSProperties {
  if (shape === "none") return {};
  const f = Math.round((feather / 100) * 18);
  if (shape === "linear") {
    const grad = invert
      ? `linear-gradient(to bottom, transparent ${20 + f}%, black ${65 + f}%)`
      : `linear-gradient(to bottom, black ${45 - f}%, transparent ${90 - f}%)`;
    return { WebkitMaskImage: grad, maskImage: grad };
  }
  const paths: Record<Exclude<MaskShape, "none" | "linear">, string> = {
    rect: "inset(10% 10% 10% 10% round 14px)",
    circle: "circle(42% at 50% 50%)",
    heart: "polygon(50% 88%, 12% 52%, 12% 26%, 28% 12%, 44% 18%, 50% 28%, 56% 18%, 72% 12%, 88% 26%, 88% 52%)",
    star: "polygon(50% 6%, 61% 36%, 94% 36%, 67% 56%, 78% 88%, 50% 69%, 22% 88%, 33% 56%, 6% 36%, 39% 36%)",
  };
  const clipPath = paths[shape];
  return invert ? { clipPath, filter: "invert(0.05)" } : { clipPath };
}

function computeColorCss(c: TimelineClip["color"], kfBrightness: number): string {
  const k = c.presetIntensity / 100;
  let presetCss = "";
  if (c.preset === "vivid") presetCss = `saturate(${(1 + 0.45 * k).toFixed(2)}) contrast(${(1 + 0.12 * k).toFixed(2)})`;
  else if (c.preset === "cinematic") presetCss = `contrast(${(1 + 0.18 * k).toFixed(2)}) saturate(${(1 - 0.14 * k).toFixed(2)}) sepia(${(0.1 * k).toFixed(2)})`;
  else if (c.preset === "bw") presetCss = `grayscale(${k.toFixed(2)}) contrast(${(1 + 0.18 * k).toFixed(2)})`;
  else if (c.preset === "warm") presetCss = `sepia(${(0.28 * k).toFixed(2)}) saturate(${(1 + 0.2 * k).toFixed(2)})`;
  else if (c.preset === "cold") presetCss = `hue-rotate(${(-14 * k).toFixed(1)}deg) saturate(${(1 + 0.15 * k).toFixed(2)})`;
  else if (c.preset === "faded") presetCss = `contrast(${(1 - 0.18 * k).toFixed(2)}) brightness(${(1 + 0.08 * k).toFixed(2)}) saturate(${(1 - 0.25 * k).toFixed(2)})`;

  const br = Math.max(0.1, 1 + (kfBrightness + c.exposure * 0.6 + c.shadows * 0.25 + c.highlights * 0.2) / 100);
  const ct = Math.max(0.2, 1 + c.contrast / 100);
  const sat = Math.max(0, 1 + c.saturation / 100);
  const hue = (c.tint / 100) * 35 - (c.temperature / 100) * 14;
  const sepia = c.temperature > 0 ? (c.temperature / 100) * 0.25 : 0;

  return [
    presetCss,
    `brightness(${br.toFixed(2)})`,
    `contrast(${ct.toFixed(2)})`,
    `saturate(${sat.toFixed(2)})`,
    Math.abs(hue) > 0.5 ? `hue-rotate(${hue.toFixed(1)}deg)` : "",
    sepia > 0.01 ? `sepia(${sepia.toFixed(2)})` : "",
    c.sharpen > 2 ? "url(#clipstudio-sharpen)" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function textAnimStyle(animIn: TextAnimation, animOut: TextAnimation, localT: number, dur: number): React.CSSProperties {
  const inDur = Math.min(0.45, dur * 0.35);
  const outDur = Math.min(0.45, dur * 0.35);
  let opacity = 1;
  let extraTransform = "";

  if (localT < inDur && animIn !== "none") {
    const p = Math.max(0, Math.min(1, localT / Math.max(0.05, inDur)));
    if (animIn === "fade") opacity = p;
    else if (animIn === "pop") extraTransform = `scale(${(0.5 + 0.5 * p).toFixed(2)})`;
    else if (animIn === "slide") extraTransform = `translateY(${Math.round((1 - p) * 28)}px)`;
  } else if (dur - localT < outDur && animOut !== "none") {
    const p = Math.max(0, Math.min(1, (dur - localT) / Math.max(0.05, outDur)));
    if (animOut === "fade") opacity = p;
    else if (animOut === "pop") extraTransform = `scale(${(0.5 + 0.5 * p).toFixed(2)})`;
    else if (animOut === "slide") extraTransform = `translateY(${Math.round((1 - p) * -28)}px)`;
  }
  return { opacity, transform: extraTransform };
}

/** Individual synced video layer — stays preloaded in DOM when inactive so cuts have 0ms black screen! */
const SyncedVideoLayer: React.FC<{
  clip: TimelineClip;
  isActive: boolean;
  zIndex: number;
  isPrimaryRef: boolean;
  primaryRef: React.RefObject<HTMLVideoElement | null>;
  isSelected: boolean;
  isCroppingThis: boolean;
  currentTime: number;
  playing: boolean;
  masterVolume: number;
  masterMuted: boolean;
  trackMuted: boolean;
  onPointerDown: (e: React.PointerEvent) => void;
  onLoadedMetadata: (dur: number, w: number, h: number) => void;
}> = ({
  clip,
  isActive,
  zIndex,
  isPrimaryRef,
  primaryRef,
  isSelected,
  isCroppingThis,
  currentTime,
  playing,
  masterVolume,
  masterMuted,
  trackMuted,
  onPointerDown,
  onLoadedMetadata,
}) => {
  const localRef = useRef<HTMLVideoElement>(null);
  const lastClipIdRef = useRef<string>(clip.id);
  const preseekedForRef = useRef<string>("");
  const ref = isPrimaryRef ? primaryRef : localRef;
  const localT = Math.max(0, currentTime - clip.timelineStart);

  useEffect(() => {
    const v = ref.current;
    if (!v || clip.kind !== "video") return;

    // Inactive preloaded video: keep paused, muted, and pre-seeked to its upcoming sourceStart so frame 0 is GPU-ready!
    if (!isActive) {
      if (!v.paused) v.pause();
      v.muted = true;
      v.volume = 0;
      const preKey = `${clip.id}:${clip.sourceStart.toFixed(2)}`;
      if (preseekedForRef.current !== preKey && v.readyState >= 1) {
        if (Math.abs(v.currentTime - clip.sourceStart) > 0.08) {
          v.currentTime = clip.sourceStart;
        }
        preseekedForRef.current = preKey;
      }
      return;
    }

    preseekedForRef.current = "";
    const targetSrcT = clip.reverse
      ? Math.max(clip.sourceStart, clip.sourceEnd - localT * clip.speed)
      : Math.min(clip.sourceEnd, clip.sourceStart + localT * clip.speed);
    const clipChanged = lastClipIdRef.current !== clip.id;
    lastClipIdRef.current = clip.id;
    const driftThreshold = clipChanged ? 0.12 : playing ? 0.35 : 0.08;
    if (Math.abs(v.currentTime - targetSrcT) > driftThreshold) {
      v.currentTime = targetSrcT;
    }
    v.playbackRate = Math.max(0.1, Math.min(16, clip.speed));
    const kfVol = evalKeyframe(clip, "volume", localT, clip.volume);
    const vol = masterMuted || clip.muted || trackMuted ? 0 : Math.min(1, (kfVol / 100) * (masterVolume / 100));
    v.volume = vol;
    v.muted = vol === 0;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
  }, [clip, isActive, localT, playing, masterVolume, masterMuted, trackMuted, ref]);

  const kfScale = evalKeyframe(clip, "scale", localT, clip.transform.scale);
  const kfX = evalKeyframe(clip, "posX", localT, clip.transform.x);
  const kfY = evalKeyframe(clip, "posY", localT, clip.transform.y);
  const kfRot = evalKeyframe(clip, "rotation", localT, clip.transform.rotation);
  const kfOpacity = evalKeyframe(clip, "opacity", localT, clip.opacity);
  const kfBright = evalKeyframe(clip, "brightness", localT, clip.color.brightness);

  const activeEffects = clip.effects.filter((ef) => localT >= ef.start && localT <= ef.end);
  let fxBlur = 0;
  let fxZoomExtra = 1;
  let fxShakeX = 0;
  let fxShakeY = 0;
  let fxChromatic = 0;
  for (const ef of activeEffects) {
    const k = ef.intensity / 100;
    if (ef.type === "blur") fxBlur = Math.max(fxBlur, k * 14);
    if (ef.type === "zoomPulse") fxZoomExtra *= 1 + k * 0.2 * Math.abs(Math.sin(localT * 8));
    if (ef.type === "shake") {
      fxShakeX += Math.sin(localT * 55) * k * 14;
      fxShakeY += Math.cos(localT * 47) * k * 10;
    }
    if (ef.type === "chromatic") fxChromatic = Math.max(fxChromatic, k);
  }

  const filterStr = [
    computeColorCss(clip.color, kfBright),
    fxBlur > 0.1 ? `blur(${fxBlur.toFixed(1)}px)` : "",
    fxChromatic > 0.05
      ? `drop-shadow(${(fxChromatic * 5).toFixed(1)}px 0 0 rgba(255,0,80,0.65)) drop-shadow(${(-fxChromatic * 5).toFixed(1)}px 0 0 rgba(0,220,255,0.65))`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const totalScale = (kfScale / 100) * fxZoomExtra;
  const baseTransform = `translate(${kfX + fxShakeX}px, ${kfY + fxShakeY}px) rotate(${kfRot}deg) scaleX(${
    clip.transform.flipH ? -totalScale : totalScale
  }) scaleY(${clip.transform.flipV ? -totalScale : totalScale})`;

  const hasCrop =
    clip.crop.w < 0.995 || clip.crop.h < 0.995 || clip.crop.x > 0.005 || clip.crop.y > 0.005;
  const applyLiveCrop = !isCroppingThis && hasCrop;
  const finalTransform = applyLiveCrop
    ? (() => {
        const { x, y, w, h } = clip.crop;
        const cx = x + w / 2;
        const cy = y + h / 2;
        const zoomFill = Math.min(1 / Math.max(0.08, w), 1 / Math.max(0.08, h));
        const shiftX = (0.5 - cx) * 100;
        const shiftY = (0.5 - cy) * 100;
        return `translate(${kfX + fxShakeX}px, ${kfY + fxShakeY}px) scale(${(zoomFill * totalScale).toFixed(4)}) translate(${shiftX.toFixed(2)}%, ${shiftY.toFixed(2)}%) rotate(${kfRot}deg) scaleX(${clip.transform.flipH ? -1 : 1}) scaleY(${clip.transform.flipV ? -1 : 1})`;
      })()
    : baseTransform;

  const croppedClipPath = applyLiveCrop
    ? `inset(${(clip.crop.y * 100).toFixed(2)}% ${((1 - clip.crop.x - clip.crop.w) * 100).toFixed(2)}% ${((1 - clip.crop.y - clip.crop.h) * 100).toFixed(2)}% ${(clip.crop.x * 100).toFixed(2)}%)`
    : undefined;

  const style: React.CSSProperties = {
    zIndex: isActive ? zIndex : 0,
    filter: filterStr,
    transform: finalTransform,
    opacity: isActive ? kfOpacity / 100 : 0,
    visibility: isActive ? "visible" : "hidden",
    pointerEvents: isActive ? "auto" : "none",
    mixBlendMode: clip.blendMode,
    ...(croppedClipPath ? { clipPath: croppedClipPath } : {}),
    ...computeMaskStyle(clip.mask.shape, clip.mask.invert, clip.mask.feather),
  };

  if (clip.kind === "freeze" && clip.freezeImageUrl) {
    return (
      <img
        src={clip.freezeImageUrl}
        alt={clip.label}
        onPointerDown={onPointerDown}
        style={style}
        className={`absolute inset-0 m-auto max-h-full max-w-full object-contain cursor-move ${
          isActive && isSelected && zIndex > 1 ? "ring-2 ring-blue-400/70" : ""
        }`}
      />
    );
  }

  return (
    <video
      ref={ref}
      src={clip.sourceUrl}
      preload="auto"
      playsInline
      onPointerDown={onPointerDown}
      onLoadedMetadata={(e) => {
        const v = e.currentTarget;
        if (!isActive && Math.abs(v.currentTime - clip.sourceStart) > 0.08) {
          v.currentTime = clip.sourceStart;
        }
        onLoadedMetadata(v.duration || 0, v.videoWidth || 1920, v.videoHeight || 1080);
      }}
      style={style}
      className={`absolute inset-0 m-auto max-h-full max-w-full object-contain cursor-move ${
        isActive && isSelected && zIndex > 1 ? "ring-2 ring-blue-400/70" : ""
      }`}
    />
  );
};

/** Synced crop-to-fill pane for 9:16 Streamer Cam Top + Content Bottom live split-screen preview */
const SplitPaneVideo: React.FC<{
  clip: TimelineClip;
  region: SplitRegion;
  paneHeightFraction: number;
  aspectRatio: number;
  muted: boolean;
  primaryRef?: React.RefObject<HTMLVideoElement | null>;
  currentTime: number;
  playing: boolean;
  masterVolume: number;
  masterMuted: boolean;
  trackMuted: boolean;
}> = ({
  clip,
  region,
  paneHeightFraction,
  aspectRatio,
  muted,
  primaryRef,
  currentTime,
  playing,
  masterVolume,
  masterMuted,
  trackMuted,
}) => {
  const localRef = useRef<HTMLVideoElement>(null);
  const ref = primaryRef || localRef;
  const [srcAR, setSrcAR] = useState(16 / 9);
  const localT = Math.max(0, currentTime - clip.timelineStart);

  useEffect(() => {
    const v = ref.current;
    if (!v || clip.kind !== "video") return;
    const targetSrcT = clip.reverse
      ? Math.max(clip.sourceStart, clip.sourceEnd - localT * clip.speed)
      : Math.min(clip.sourceEnd, clip.sourceStart + localT * clip.speed);
    const drift = playing ? 0.3 : 0.08;
    if (Math.abs(v.currentTime - targetSrcT) > drift) {
      v.currentTime = targetSrcT;
    }
    v.playbackRate = Math.max(0.1, Math.min(16, clip.speed));
    const vol =
      muted || masterMuted || clip.muted || trackMuted
        ? 0
        : Math.min(1, (clip.volume / 100) * (masterVolume / 100));
    v.volume = vol;
    v.muted = vol === 0;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
  }, [clip, localT, playing, muted, masterVolume, masterMuted, trackMuted, ref]);

  const paneAR = aspectRatio / Math.max(0.1, paneHeightFraction);
  const cropAR = (region.w * srcAR) / Math.max(0.05, region.h);
  let vidW: number;
  let vidH: number;
  if (cropAR > paneAR) {
    vidH = 100 / Math.max(0.05, region.h);
    vidW = vidH * (srcAR / paneAR);
  } else {
    vidW = 100 / Math.max(0.05, region.w);
    vidH = vidW * (paneAR / srcAR);
  }
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  const leftPct = 50 - cx * vidW;
  const topPct = 50 - cy * vidH;

  return (
    <div className="relative w-full overflow-hidden bg-black" style={{ height: `${paneHeightFraction * 100}%` }}>
      <video
        ref={ref}
        src={clip.sourceUrl}
        preload="auto"
        playsInline
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth && v.videoHeight) setSrcAR(v.videoWidth / v.videoHeight);
        }}
        style={{
          position: "absolute",
          width: `${vidW}%`,
          height: `${vidH}%`,
          left: `${leftPct}%`,
          top: `${topPct}%`,
          maxWidth: "none",
          maxHeight: "none",
          objectFit: "fill",
        }}
      />
    </div>
  );
};

export const CropAndTextCanvas: React.FC<Props> = ({
  videoRef,
  allVideoClips,
  activeVideoClips,
  overlayClips,
  selectedClip,
  tracks,
  captions,
  burnCaptions,
  showCropBox,
  showSafeZones,
  canvasAspect,
  layoutTemplate,
  splitConfig,
  editingSplitBoxes,
  playing,
  loopEnabled,
  masterVolume,
  masterMuted,
  currentTime,
  onCanvasAspectChange,
  onToggleLoop,
  onJumpStart,
  onJumpEnd,
  onSkipBack,
  onSkipForward,
  onStepBackFrame,
  onStepForwardFrame,
  onPrevCut,
  onNextCut,
  onSnapshotFrame,
  onSelectClip,
  onUpdateClip,
  onApplyCrop,
  onResetCrop,
  onUpdateSplitConfig,
  onDoneEditSplitBoxes,
  onTogglePlay,
  onLoadedMetadata,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [previewZoom, setPreviewZoom] = useState<"fit" | "50" | "100" | "150">("fit");

  const ASPECT_CLASS: Record<CanvasAspect, string> = {
    "16:9": "aspect-video w-full max-w-[700px]",
    "9:16": "aspect-[9/16] h-[360px]",
    "1:1": "aspect-square h-[350px]",
    "4:5": "aspect-[4/5] h-[360px]",
    "4:3": "aspect-[4/3] h-[350px]",
    "21:9": "aspect-[21/9] w-full max-w-[720px]",
  };

  // Crop target: selected video clip if active, otherwise topmost active video clip
  const cropTargetClip =
    activeVideoClips.find((c) => c.id === selectedClip?.id) ||
    activeVideoClips[activeVideoClips.length - 1] ||
    null;

  const sharpAmt = cropTargetClip ? (cropTargetClip.color.sharpen / 100) * 1.6 : 0;
  const centerKernel = (1 + 4 * sharpAmt).toFixed(2);
  const edgeKernel = (-sharpAmt).toFixed(2);

  const startClipPositionDrag = (clip: TimelineClip) => (ev: React.PointerEvent) => {
    if (showCropBox) return;
    ev.stopPropagation();
    onSelectClip(clip.id);
    const startX = ev.clientX;
    const startY = ev.clientY;
    const origX = clip.transform.x;
    const origY = clip.transform.y;
    let moved = false;

    const onMove = (m: PointerEvent) => {
      const dx = m.clientX - startX;
      const dy = m.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      if (moved) {
        onUpdateClip(
          clip.id,
          { transform: { ...clip.transform, x: Math.round(origX + dx), y: Math.round(origY + dy) } },
          false
        );
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!moved) onTogglePlay();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const startCropDrag =
    (mode: "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "e" | "w") => (ev: React.PointerEvent) => {
      if (!cropTargetClip || !stageRef.current) return;
      ev.preventDefault();
      ev.stopPropagation();
      const rect = stageRef.current.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const orig = { ...cropTargetClip.crop };
      const origRatio = orig.w / Math.max(0.05, orig.h);

      const onMove = (m: PointerEvent) => {
        const dx = (m.clientX - startX) / rect.width;
        const dy = (m.clientY - startY) / rect.height;
        let { x, y, w, h } = orig;

        if (mode === "move") {
          x = Math.max(0, Math.min(1 - w, orig.x + dx));
          y = Math.max(0, Math.min(1 - h, orig.y + dy));
        } else {
          if (mode.includes("w")) {
            const nx = Math.max(0, Math.min(orig.x + orig.w - 0.08, orig.x + dx));
            w = orig.w + (orig.x - nx);
            x = nx;
          }
          if (mode.includes("e")) w = Math.max(0.08, Math.min(1 - orig.x, orig.w + dx));
          if (mode.includes("n")) {
            const ny = Math.max(0, Math.min(orig.y + orig.h - 0.08, orig.y + dy));
            h = orig.h + (orig.y - ny);
            y = ny;
          }
          if (mode.includes("s")) h = Math.max(0.08, Math.min(1 - orig.y, orig.h + dy));
          if (orig.lockAspect) {
            h = Math.max(0.08, Math.min(1 - y, w / origRatio));
            w = Math.min(1 - x, h * origRatio);
          }
        }
        onUpdateClip(cropTargetClip.id, { crop: { ...orig, x, y, w, h } }, false);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

  const startOverlayDrag = (tc: TimelineClip) => (ev: React.PointerEvent) => {
    if (!stageRef.current) return;
    ev.preventDefault();
    ev.stopPropagation();
    onSelectClip(tc.id);
    const rect = stageRef.current.getBoundingClientRect();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const origX = tc.transform.x;
    const origY = tc.transform.y;
    const onMove = (m: PointerEvent) => {
      const dxPct = ((m.clientX - startX) / rect.width) * 100;
      const dyPct = ((m.clientY - startY) / rect.height) * 100;
      onUpdateClip(
        tc.id,
        {
          transform: {
            ...tc.transform,
            x: Math.max(-48, Math.min(48, Math.round(origX + dxPct))),
            y: Math.max(-48, Math.min(48, Math.round(origY + dyPct))),
          },
        },
        false
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const anySolo = Object.values(tracks).some((t) => t.solo);
  const activeCaption = captions.find((c) => currentTime >= c.start && currentTime <= c.end) || null;
  const isBlackFrame = activeVideoClips.length === 0;
  const isSplitMode = layoutTemplate === "splitTop" || layoutTemplate === "splitBottom";
  const stageAspectNum =
    canvasAspect === "9:16"
      ? 9 / 16
      : canvasAspect === "1:1"
      ? 1
      : canvasAspect === "4:5"
      ? 4 / 5
      : canvasAspect === "4:3"
      ? 4 / 3
      : canvasAspect === "21:9"
      ? 21 / 9
      : 16 / 9;

  const startSplitBoxDrag =
    (which: "camBox" | "contentBox", mode: "move" | "resize") => (ev: React.PointerEvent) => {
      if (!stageRef.current) return;
      ev.preventDefault();
      ev.stopPropagation();
      const rect = stageRef.current.getBoundingClientRect();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const orig = { ...splitConfig[which] };
      const onMove = (m: PointerEvent) => {
        const dx = (m.clientX - startX) / rect.width;
        const dy = (m.clientY - startY) / rect.height;
        if (mode === "move") {
          const nx = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
          const ny = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
          onUpdateSplitConfig({ [which]: { ...orig, x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) } });
        } else {
          const nw = Math.max(0.08, Math.min(1 - orig.x, orig.w + dx));
          const nh = Math.max(0.08, Math.min(1 - orig.y, orig.h + dy));
          onUpdateSplitConfig({ [which]: { ...orig, w: Number(nw.toFixed(4)), h: Number(nh.toFixed(4)) } });
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

  return (
    <div className="flex-1 flex flex-col gap-2 select-none">
      <div className="relative flex-1 flex items-center justify-center rounded-lg bg-[#050608] border border-white/[0.07] p-2 min-h-[330px] overflow-hidden">
        <svg className="absolute h-0 w-0 pointer-events-none" aria-hidden="true">
          <defs>
            <filter id="clipstudio-sharpen">
              <feConvolveMatrix
                order="3"
                preserveAlpha="true"
                kernelMatrix={`0 ${edgeKernel} 0 ${edgeKernel} ${centerKernel} ${edgeKernel} 0 ${edgeKernel} 0`}
              />
            </filter>
          </defs>
        </svg>

        <div
          ref={stageRef}
          style={previewZoom === "fit" ? undefined : { transform: `scale(${Number(previewZoom) / 100})` }}
          className={`relative flex items-center justify-center rounded-md overflow-hidden bg-black shadow-2xl border border-white/10 transition-all duration-200 ${
            isSplitMode && editingSplitBoxes ? "aspect-video w-full max-h-[420px]" : ASPECT_CLASS[canvasAspect]
          }`}
        >
          {/* Optional Blur Background */}
          {layoutTemplate === "blurBg" && activeVideoClips[0] && activeVideoClips[0].kind === "video" && (
            <video
              src={activeVideoClips[0].sourceUrl}
              muted
              className="absolute inset-0 h-full w-full object-cover scale-125 blur-2xl opacity-55 pointer-events-none"
            />
          )}

          {/* LIVE 2-PANE STREAMER SPLIT-SCREEN MODE (Top Cam + Bottom Content, matching IG Reel!) */}
          {isSplitMode && !editingSplitBoxes && activeVideoClips[0] ? (
            (() => {
              const mainVc = activeVideoClips[0];
              const tState = tracks[mainVc.track];
              const trackMuted = tState.muted || (anySolo && !tState.solo);
              const topRegion = layoutTemplate === "splitTop" ? splitConfig.camBox : splitConfig.contentBox;
              const botRegion = layoutTemplate === "splitTop" ? splitConfig.contentBox : splitConfig.camBox;
              return (
                <div className="relative w-full h-full flex flex-col">
                  <SplitPaneVideo
                    clip={mainVc}
                    region={topRegion}
                    paneHeightFraction={splitConfig.splitRatio}
                    aspectRatio={stageAspectNum}
                    muted={true}
                    currentTime={currentTime}
                    playing={playing}
                    masterVolume={masterVolume}
                    masterMuted={masterMuted}
                    trackMuted={trackMuted}
                  />
                  <SplitPaneVideo
                    clip={mainVc}
                    region={botRegion}
                    paneHeightFraction={1 - splitConfig.splitRatio}
                    aspectRatio={stageAspectNum}
                    muted={false}
                    primaryRef={videoRef}
                    currentTime={currentTime}
                    playing={playing}
                    masterVolume={masterVolume}
                    masterMuted={masterMuted}
                    trackMuted={trackMuted}
                  />
                  {splitConfig.watermarkText.trim() && (
                    <div
                      style={{ top: `${splitConfig.splitRatio * 100}%` }}
                      className="pointer-events-none absolute inset-x-0 -translate-y-1/2 z-30 text-center px-2"
                    >
                      <span className="inline-block font-extrabold italic uppercase tracking-tight text-white text-sm md:text-base caption-stroke">
                        {splitConfig.watermarkText}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <>
              {/* Preloaded Stacked Video Pool — keeps all timeline sources decoded in GPU so cuts have 0ms black screen! */}
              {isBlackFrame && (
                <div className="text-xs font-mono text-zinc-700 pointer-events-none z-10">Empty Timeline (Black Frame)</div>
              )}
              {(() => {
                const poolMap = new Map<string, TimelineClip>();
                for (const c of allVideoClips) {
                  const k = `${c.track}|${c.kind}|${c.sourceUrl}`;
                  if (!poolMap.has(k)) poolMap.set(k, c);
                }
                const activeByKey = new Map<string, { clip: TimelineClip; idx: number }>();
                activeVideoClips.forEach((vc, idx) => {
                  activeByKey.set(`${vc.track}|${vc.kind}|${vc.sourceUrl}`, { clip: vc, idx });
                });
                return Array.from(poolMap.entries()).map(([poolKey, fallbackClip]) => {
                  const activeEntry = activeByKey.get(poolKey);
                  const isActive = Boolean(activeEntry);
                  const clipToRender =
                    activeEntry?.clip ||
                    allVideoClips
                      .filter((c) => `${c.track}|${c.kind}|${c.sourceUrl}` === poolKey && c.timelineStart >= currentTime)
                      .sort((a, b) => a.timelineStart - b.timelineStart)[0] ||
                    fallbackClip;
                  const tState = tracks[clipToRender.track];
                  const trackMuted = tState.muted || (anySolo && !tState.solo);
                  return (
                    <SyncedVideoLayer
                      key={poolKey}
                      clip={clipToRender}
                      isActive={isActive}
                      zIndex={activeEntry ? activeEntry.idx + 1 : 0}
                      isPrimaryRef={Boolean(activeEntry && activeEntry.idx === activeVideoClips.length - 1)}
                      primaryRef={videoRef}
                      isSelected={isActive && selectedClip?.id === clipToRender.id}
                      isCroppingThis={isActive && showCropBox && cropTargetClip?.id === clipToRender.id}
                      currentTime={currentTime}
                      playing={playing}
                      masterVolume={masterVolume}
                      masterMuted={masterMuted}
                      trackMuted={trackMuted}
                      onPointerDown={startClipPositionDrag(clipToRender)}
                      onLoadedMetadata={(d, w, h) => onLoadedMetadata(clipToRender.id, d, w, h)}
                    />
                  );
                });
              })()}

              {/* Interactive Draggable Blue CAM & Emerald CONTENT Crop Boxes (StreamLadder-style!) */}
              {isSplitMode && editingSplitBoxes && (
                <div className="absolute inset-0 z-30 pointer-events-none">
                  {(
                    [
                      { key: "camBox" as const, label: "STREAMER CAM", border: "border-blue-400", bg: "bg-blue-500/20", tag: "bg-blue-600" },
                      { key: "contentBox" as const, label: "CONTENT", border: "border-emerald-400", bg: "bg-emerald-500/15", tag: "bg-emerald-600" },
                    ] as const
                  ).map((item) => {
                    const box = splitConfig[item.key];
                    return (
                      <div
                        key={item.key}
                        onPointerDown={startSplitBoxDrag(item.key, "move")}
                        style={{
                          left: `${box.x * 100}%`,
                          top: `${box.y * 100}%`,
                          width: `${box.w * 100}%`,
                          height: `${box.h * 100}%`,
                        }}
                        className={`pointer-events-auto absolute border-2 ${item.border} ${item.bg} cursor-move`}
                      >
                        <div className={`inline-block ${item.tag} px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-white`}>
                          {item.label}
                        </div>
                        <div
                          onPointerDown={startSplitBoxDrag(item.key, "resize")}
                          title="Drag corner to resize"
                          className="absolute -right-1.5 -bottom-1.5 h-3.5 w-3.5 rounded-sm bg-white border-2 border-zinc-950 cursor-nwse-resize"
                        />
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={onDoneEditSplitBoxes}
                    className="pointer-events-auto absolute bottom-2 right-2 rounded-md bg-zinc-100 px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-white shadow-lg cursor-pointer"
                  >
                    Done — Preview 9:16 Split
                  </button>
                </div>
              )}
            </>
          )}

          {/* Vignette */}
          {cropTargetClip && cropTargetClip.color.vignette > 2 && (
            <div
              style={{
                background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${(cropTargetClip.color.vignette / 100) * 0.88}) 100%)`,
              }}
              className="pointer-events-none absolute inset-0 z-15"
            />
          )}

          {/* Safe Zones */}
          {showSafeZones && (
            <div className="pointer-events-none absolute inset-0 z-20">
              <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-25">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="border border-cyan-300/40" />
                ))}
              </div>
              <div className="absolute inset-x-[28%] inset-y-2 border border-dashed border-amber-400/70 rounded-lg">
                <div className="absolute top-1 left-1.5 text-[9px] font-mono text-amber-300/90">9:16 SAFE ZONE</div>
                <div className="absolute bottom-0 inset-x-0 h-[20%] bg-rose-500/15 border-t border-dashed border-rose-400/60 flex items-center justify-center text-[9px] font-mono text-rose-300">
                  TikTok / Reels UI
                </div>
              </div>
            </div>
          )}

          {/* Interactive Crop Box */}
          {showCropBox && cropTargetClip && (
            <div className="absolute inset-0 z-30 pointer-events-none">
              <div
                onPointerDown={startCropDrag("move")}
                style={{
                  left: `${cropTargetClip.crop.x * 100}%`,
                  top: `${cropTargetClip.crop.y * 100}%`,
                  width: `${cropTargetClip.crop.w * 100}%`,
                  height: `${cropTargetClip.crop.h * 100}%`,
                  boxShadow: "0 0 0 9999px rgba(0,0,0,0.65)",
                }}
                className="pointer-events-auto absolute border-2 border-violet-400 cursor-move"
              >
                <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-30 pointer-events-none">
                  {Array.from({ length: 9 }).map((_, i) => (
                    <div key={i} className="border border-white/30" />
                  ))}
                </div>
                {(["nw", "ne", "sw", "se", "n", "s", "e", "w"] as const).map((h) => {
                  const pos: Record<string, string> = {
                    nw: "-top-2 -left-2 cursor-nwse-resize",
                    ne: "-top-2 -right-2 cursor-nesw-resize",
                    sw: "-bottom-2 -left-2 cursor-nesw-resize",
                    se: "-bottom-2 -right-2 cursor-nwse-resize",
                    n: "-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize",
                    s: "-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize",
                    e: "top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize",
                    w: "top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize",
                  };
                  return (
                    <div
                      key={h}
                      onPointerDown={startCropDrag(h)}
                      className={`absolute h-3.5 w-3.5 rounded-full bg-white border-2 border-violet-500 shadow ${pos[h]}`}
                    />
                  );
                })}
              </div>

              <div className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-2xl border border-white/15 bg-black/85 backdrop-blur-xl px-3 py-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onApplyCrop();
                  }}
                  className="spring-btn rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3.5 py-1.5 text-xs font-bold text-white shadow hover:brightness-110 cursor-pointer"
                >
                  ✓ Apply Crop & Center
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onResetCrop();
                  }}
                  className="spring-btn rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/20 cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
          )}

          {/* Text Overlays */}
          {overlayClips
            .filter((tc) => tc.kind === "text" && tc.textProps)
            .map((tc) => {
              const tp = tc.textProps!;
              const dur = clipTimelineDuration(tc);
              const tLocal = currentTime - tc.timelineStart;
              const anim = textAnimStyle(tp.animIn, tp.animOut, tLocal, dur);
              const displayedText =
                tp.animIn === "typewriter" && tLocal < Math.min(1.0, dur * 0.5)
                  ? tp.text.slice(0, Math.max(1, Math.ceil((tLocal / Math.min(1.0, dur * 0.5)) * tp.text.length)))
                  : tp.text;
              const isSel = selectedClip?.id === tc.id;
              return (
                <div
                  key={tc.id}
                  onPointerDown={startOverlayDrag(tc)}
                  style={{
                    left: `${50 + tc.transform.x}%`,
                    top: `${50 + tc.transform.y}%`,
                    fontFamily: tp.font,
                    fontSize: `${Math.max(14, Math.round(tp.fontSize * 0.45))}px`,
                    fontWeight: tp.bold ? 800 : 400,
                    fontStyle: tp.italic ? "italic" : "normal",
                    textDecoration: tp.underline ? "underline" : "none",
                    color: tp.color,
                    textAlign: tp.align,
                    backgroundColor:
                      tp.bgOpacity > 0
                        ? `${tp.bgColor}${Math.round((tp.bgOpacity / 100) * 255)
                            .toString(16)
                            .padStart(2, "0")}`
                        : "transparent",
                    WebkitTextStroke: tp.outlineWidth > 0 ? `${tp.outlineWidth * 0.45}px ${tp.outlineColor}` : undefined,
                    opacity: (tc.opacity / 100) * (Number(anim.opacity) || 1),
                    transform: `translate(-50%, -50%) rotate(${tc.transform.rotation}deg) scale(${tc.transform.scale / 100}) ${anim.transform || ""}`,
                  }}
                  className={`absolute z-35 px-3 py-1 rounded-lg cursor-grab active:cursor-grabbing whitespace-nowrap ${
                    isSel ? "ring-2 ring-sky-400" : ""
                  }`}
                >
                  {displayedText}
                </div>
              );
            })}

          {/* Image / Sticker / Shape Overlays */}
          {overlayClips
            .filter((oc) => oc.kind === "image" || oc.kind === "sticker")
            .map((oc) => {
              const isSel = selectedClip?.id === oc.id;
              return (
                <div
                  key={oc.id}
                  onPointerDown={startOverlayDrag(oc)}
                  style={{
                    left: `${50 + oc.transform.x}%`,
                    top: `${50 + oc.transform.y}%`,
                    opacity: oc.opacity / 100,
                    transform: `translate(-50%, -50%) rotate(${oc.transform.rotation}deg) scale(${oc.transform.scale / 100})`,
                  }}
                  className={`absolute z-35 cursor-grab active:cursor-grabbing ${
                    isSel ? "ring-2 ring-sky-400 rounded-xl" : ""
                  }`}
                >
                  {oc.kind === "image" ? (
                    <img src={oc.sourceUrl} alt={oc.label} className="max-h-40 max-w-56 rounded-lg pointer-events-none shadow-xl" />
                  ) : oc.shapeKind ? (
                    <div
                      style={{ backgroundColor: oc.shapeColor || "#8b5cf6" }}
                      className={
                        oc.shapeKind === "circle"
                          ? "h-20 w-20 rounded-full"
                          : oc.shapeKind === "pill"
                          ? "h-12 w-36 rounded-full"
                          : oc.shapeKind === "lowerThird"
                          ? "h-12 w-56 rounded-xl border-l-4 border-violet-400"
                          : "h-20 w-28 rounded-xl"
                      }
                    />
                  ) : (
                    <span className="text-4xl drop-shadow-lg">{oc.stickerContent}</span>
                  )}
                </div>
              );
            })}

          {/* Captions */}
          {burnCaptions && activeCaption && (
            <div className="pointer-events-none absolute inset-x-4 bottom-5 z-25 text-center">
              <span className="inline-block rounded-xl bg-black/75 px-3.5 py-1.5 text-base font-extrabold uppercase tracking-tight text-amber-300 caption-stroke backdrop-blur-sm">
                {activeCaption.text}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Viewport Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.07] bg-[#0a0b0e] px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <select
            value={canvasAspect}
            onChange={(e) => onCanvasAspectChange(e.target.value as CanvasAspect)}
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold text-zinc-200 focus:outline-none"
          >
            {(["16:9", "9:16", "1:1", "4:5", "4:3", "21:9"] as CanvasAspect[]).map((r) => (
              <option key={r} value={r} className="bg-zinc-900">
                Ratio {r}
              </option>
            ))}
          </select>
          <select
            value={previewZoom}
            onChange={(e) => setPreviewZoom(e.target.value as typeof previewZoom)}
            className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-mono text-zinc-300 focus:outline-none"
          >
            <option value="fit" className="bg-zinc-900">Fit</option>
            <option value="50" className="bg-zinc-900">50%</option>
            <option value="100" className="bg-zinc-900">100%</option>
            <option value="150" className="bg-zinc-900">150%</option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button type="button" onClick={onJumpStart} title="Jump to Start (Home)" className="spring-btn rounded-lg p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer">
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onPrevCut} title="Previous Cut / Marker (↑)" className="spring-btn rounded-lg px-1.5 py-1 text-[10px] font-mono text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer">
            |◀
          </button>
          <button type="button" onClick={onSkipBack} title="Backward 5s (J)" className="spring-btn rounded-lg p-1.5 text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer">
            <Rewind className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onStepBackFrame} title="Step Back 1 Frame (←)" className="spring-btn rounded-lg p-1 text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
            className="spring-btn mx-1 flex h-8 w-8 items-center justify-center rounded-full bg-white text-zinc-950 hover:bg-zinc-200 cursor-pointer shadow"
          >
            {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current ml-0.5" />}
          </button>
          <button type="button" onClick={onStepForwardFrame} title="Step Forward 1 Frame (→)" className="spring-btn rounded-lg p-1 text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer">
            <ChevronRight className="h-4 w-4" />
          </button>
          <button type="button" onClick={onSkipForward} title="Forward 5s (L)" className="spring-btn rounded-lg p-1.5 text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer">
            <FastForward className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onNextCut} title="Next Cut / Marker (↓)" className="spring-btn rounded-lg px-1.5 py-1 text-[10px] font-mono text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer">
            ▶|
          </button>
          <button type="button" onClick={onJumpEnd} title="Jump to End (End)" className="spring-btn rounded-lg p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer">
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleLoop}
            title="Loop Playback"
            className={`spring-btn rounded-md p-1.5 cursor-pointer ${
              loopEnabled ? "bg-blue-500/20 text-blue-300" : "text-zinc-400 hover:bg-white/10 hover:text-white"
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onSnapshotFrame} title="Snapshot Frame as PNG" className="spring-btn rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer">
            <Camera className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => stageRef.current?.requestFullscreen?.().catch(() => {})}
            title="Fullscreen Preview"
            className="spring-btn rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Maximize className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
