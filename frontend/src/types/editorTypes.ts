export type TrackIndex = 0 | 1 | 2 | 3 | 4 | 5;
// CapCut-style track stack (top renders above bottom):
// 0: TXT (Text & Stickers)
// 1: V3  (Video Layer 3 / Top Overlay)
// 2: V2  (Video Layer 2 / Mid Overlay / Images)
// 3: V1  (Main Video Track)
// 4: A1  (Audio Track 1 / Detached Audio)
// 5: A2  (Audio Track 2 / Music / SFX / Voiceover)

export const ALL_TRACKS: TrackIndex[] = [0, 1, 2, 3, 4, 5];

export const TRACK_META: Record<TrackIndex, { short: string; name: string; color: string }> = {
  0: { short: "TXT", name: "Text & Stickers", color: "text-sky-300" },
  1: { short: "V3", name: "Video 3 (Top)", color: "text-fuchsia-300" },
  2: { short: "V2", name: "Video 2 (Overlay)", color: "text-violet-300" },
  3: { short: "V1", name: "Video 1 (Main)", color: "text-purple-200" },
  4: { short: "A1", name: "Audio 1", color: "text-cyan-300" },
  5: { short: "A2", name: "Music / SFX", color: "text-emerald-300" },
};

export function createInitialTracks(): Record<TrackIndex, TrackState> {
  return {
    0: { locked: false, hidden: false, muted: false, solo: false },
    1: { locked: false, hidden: false, muted: false, solo: false },
    2: { locked: false, hidden: false, muted: false, solo: false },
    3: { locked: false, hidden: false, muted: false, solo: false },
    4: { locked: false, hidden: false, muted: false, solo: false },
    5: { locked: false, hidden: false, muted: false, solo: false },
  };
}

export type CursorTool = "select" | "blade";
export type CanvasAspect = "16:9" | "9:16" | "1:1" | "4:5" | "4:3" | "21:9";
export type LayoutTemplate = "full" | "blurBg" | "splitTop" | "splitBottom";

export interface SplitRegion {
  x: number; // 0..1 normalized left in source frame
  y: number; // 0..1 normalized top in source frame
  w: number; // 0.08..1 normalized width
  h: number; // 0.08..1 normalized height
}

export interface SplitScreenConfig {
  splitRatio: number; // 0.25..0.65 top pane height fraction (0.42 matches IG streamer split)
  camBox: SplitRegion;
  contentBox: SplitRegion;
  watermarkText: string;
}

export function createDefaultSplitConfig(): SplitScreenConfig {
  return {
    splitRatio: 0.42,
    camBox: { x: 0.72, y: 0.02, w: 0.27, h: 0.36 },
    contentBox: { x: 0.08, y: 0.06, w: 0.62, h: 0.88 },
    watermarkText: "",
  };
}

export interface MediaAsset {
  id: string;
  name: string;
  kind: "video" | "audio" | "image";
  url: string;
  duration: number;
}

export interface InOutRange {
  inPoint: number | null;
  outPoint: number | null;
}

export type BlendMode =
  | "normal"
  | "screen"
  | "multiply"
  | "overlay"
  | "soft-light"
  | "hard-light"
  | "lighten"
  | "darken";
export type SpeedCurvePreset = "none" | "montage" | "hero" | "bullet" | "jumpCut" | "flashIn" | "flashOut";

export interface TrackState {
  locked: boolean;
  hidden: boolean;
  muted: boolean;
  solo: boolean;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export type AspectPreset = "free" | "16:9" | "9:16" | "1:1" | "4:3" | "21:9";
export type ColorPresetId = "none" | "vivid" | "cinematic" | "bw" | "warm" | "cold" | "faded";
export type TransitionType = "cut" | "fade" | "dissolve" | "wipe" | "zoom" | "slide" | "spin" | "glitch";
export type EffectType = "blur" | "zoomPulse" | "shake" | "chromatic" | "vhs" | "flash";
export type MaskShape = "none" | "rect" | "circle" | "heart" | "star" | "linear";
export type TextAnimation = "none" | "fade" | "pop" | "slide" | "typewriter";
export type KeyframeProperty = "posX" | "posY" | "scale" | "rotation" | "opacity" | "volume" | "brightness";

export interface ClipEffect {
  id: string;
  type: EffectType;
  intensity: number; // 0..100
  start: number;     // local seconds within clip
  end: number;       // local seconds within clip
}

export interface ClipKeyframe {
  id: string;
  property: KeyframeProperty;
  time: number;  // local seconds within clip
  value: number;
}

export interface TextClipProps {
  text: string;
  font: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  outlineColor: string;
  outlineWidth: number;
  bgColor: string;
  bgOpacity: number; // 0..100
  align: "left" | "center" | "right";
  animIn: TextAnimation;
  animOut: TextAnimation;
}

export interface TimelineClip {
  id: string;
  track: TrackIndex;
  kind: "video" | "audio" | "text" | "freeze" | "image" | "sticker";
  label: string;
  sourceUrl: string;
  freezeImageUrl?: string;
  stickerContent?: string;
  shapeKind?: "rect" | "circle" | "pill" | "lowerThird";
  shapeColor?: string;
  timelineStart: number; // position on timeline in seconds
  sourceStart: number;   // trim in (source seconds)
  sourceEnd: number;     // trim out (source seconds)
  speed: number;         // 0.1..100
  speedCurve: SpeedCurvePreset;
  reverse: boolean;
  volume: number;        // 0..200
  muted: boolean;
  fadeIn: number;        // seconds
  fadeOut: number;       // seconds
  opacity: number;       // 0..100
  blendMode: BlendMode;
  chromaKey: {
    enabled: boolean;
    color: string;
    similarity: number;  // 0..100
  };
  transform: {
    scale: number;       // 1..500 (%)
    x: number;           // -500..500 (px offset %)
    y: number;           // -500..500
    rotation: number;    // -180..180
    flipH: boolean;
    flipV: boolean;
  };
  crop: {
    x: number;           // 0..1
    y: number;           // 0..1
    w: number;           // 0.05..1
    h: number;           // 0.05..1
    aspect: AspectPreset;
    lockAspect: boolean;
  };
  color: {
    brightness: number;      // -100..100
    contrast: number;        // -100..100
    saturation: number;      // -100..100
    exposure: number;        // -100..100
    highlights: number;      // -100..100
    shadows: number;         // -100..100
    temperature: number;     // -100..100
    tint: number;            // -100..100
    vignette: number;        // 0..100
    sharpen: number;         // 0..100
    preset: ColorPresetId;
    presetIntensity: number; // 0..100
  };
  mask: {
    shape: MaskShape;
    invert: boolean;
    feather: number; // 0..100
  };
  effects: ClipEffect[];
  keyframes: ClipKeyframe[];
  textProps?: TextClipProps;
}

export interface ClipTransition {
  id: string;
  afterClipId: string;
  type: TransitionType;
  duration: number; // 0.1..3.0s
}

export interface ExportConfig {
  resolution: "480p" | "720p" | "1080p" | "4K";
  fps: 24 | 30 | 60;
  format: "MP4";
  quality: "low" | "medium" | "high";
}

export function clipTimelineDuration(c: TimelineClip): number {
  const raw = Math.max(0.1, c.sourceEnd - c.sourceStart);
  if (c.kind === "text" || c.kind === "freeze" || c.kind === "image" || c.kind === "sticker") return raw;
  return Math.max(0.1, raw / Math.max(0.1, c.speed));
}

export function createDefaultClip(partial: Partial<TimelineClip> & Pick<TimelineClip, "id" | "track" | "kind" | "label" | "sourceUrl" | "sourceEnd">): TimelineClip {
  return {
    timelineStart: 0,
    sourceStart: 0,
    speed: 1,
    speedCurve: "none",
    reverse: false,
    volume: 100,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    opacity: 100,
    blendMode: "normal",
    chromaKey: { enabled: false, color: "#00ff00", similarity: 35 },
    transform: { scale: 100, x: 0, y: 0, rotation: 0, flipH: false, flipV: false },
    crop: { x: 0, y: 0, w: 1, h: 1, aspect: "free", lockAspect: false },
    color: {
      brightness: 0,
      contrast: 0,
      saturation: 0,
      exposure: 0,
      highlights: 0,
      shadows: 0,
      temperature: 0,
      tint: 0,
      vignette: 0,
      sharpen: 0,
      preset: "none",
      presetIntensity: 100,
    },
    mask: { shape: "none", invert: false, feather: 0 },
    effects: [],
    keyframes: [],
    ...partial,
  };
}

export function createDefaultTextProps(text = "NEW TEXT"): TextClipProps {
  return {
    text,
    font: "Inter",
    fontSize: 56,
    bold: true,
    italic: false,
    underline: false,
    color: "#FFFFFF",
    outlineColor: "#000000",
    outlineWidth: 4,
    bgColor: "#000000",
    bgOpacity: 0,
    align: "center",
    animIn: "pop",
    animOut: "fade",
  };
}

/** Smoothly interpolate a keyframed property at localTime within the clip */
export function evalKeyframe(clip: TimelineClip, prop: KeyframeProperty, localTime: number, fallback: number): number {
  const kfs = clip.keyframes
    .filter((k) => k.property === prop)
    .sort((a, b) => a.time - b.time);
  if (kfs.length === 0) return fallback;
  if (localTime <= kfs[0].time) return kfs[0].value;
  if (localTime >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].value;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const t = (localTime - a.time) / span;
      // Smoothstep easing
      const ease = t * t * (3 - 2 * t);
      return a.value + (b.value - a.value) * ease;
    }
  }
  return fallback;
}
