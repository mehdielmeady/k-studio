export interface VodInfo {
  url: string;
  id: string;
  platform: string;
  title: string;
  channel: string;
  duration: number;
  thumbnail: string;
  is_live: boolean;
  upload_date: string;
}

export interface ClipMeta {
  id: string;
  url: string;
  platform: string;
  title: string;
  channel: string;
  vod_start: number;
  vod_end: number;
  created_at: string;
  size_bytes: number;
  width: number;
  height: number;
  fps: number;
  duration: number;
  caption_count?: number;
}

export interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

export interface CaptionItem {
  id: number;
  start: number;
  end: number;
  text: string;
  words: CaptionWord[];
}

export interface CaptionStyle {
  preset: "karaoke" | "bold" | "pill";
  font: string;
  fontSize: number;
  color: string;
  highlightColor: string;
  yPosition: number;
  uppercase: boolean;
}

export interface EditSettings {
  title: string;
  trimStart: number;
  trimEnd: number;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  aspect: "9:16" | "16:9" | "1:1" | "4:5";
  fitMode: "crop" | "blur" | "fit";
  zoom: number;
  speed: number;
  volume: number;
  muted: boolean;
  colorPreset: "none" | "warm" | "cold" | "cinema" | "vibrant" | "bw";
  brightness: number;
  contrast: number;
  saturation: number;
  burnCaptions: boolean;
  captionStyle: CaptionStyle;
  quality: "1080p" | "720p";
  fps: 60 | 30;
  autoDeleteSource: boolean;
  cropBox?: { x: number; y: number; w: number; h: number };
}

export interface StorageStats {
  clips_bytes: number;
  clips_count: number;
  exports_bytes: number;
  exports_count: number;
  total_bytes: number;
}

export interface ExportItem {
  id: string;
  clip_id: string;
  title: string;
  aspect: string;
  quality: string;
  fps: number;
  duration: number;
  width: number;
  height: number;
  size_bytes: number;
  has_srt: boolean;
  created_at: string;
}

export interface LocalModels {
  whisper_models: { id: string; label: string; source: string }[];
  ollama_models: { id: string; label: string }[];
  lmstudio_models: { id: string; label: string }[];
  cached_hf: string[];
}

export interface TaskStatus<T = unknown> {
  id: string;
  status: "running" | "done" | "error";
  pct: number;
  msg: string;
  result: T | null;
  error: string | null;
}

export function formatHMS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function formatShortTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${r.toFixed(1).padStart(4, "0")}`;
}

export function parseHMS(val: string): number {
  const parts = val
    .trim()
    .split(":")
    .map((x) => parseFloat(x) || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function defaultEditSettings(clip: ClipMeta): EditSettings {
  return {
    title: clip.title,
    trimStart: 0,
    trimEnd: clip.duration || 30,
    rotate: 0,
    flipH: false,
    flipV: false,
    aspect: "9:16",
    fitMode: "crop",
    zoom: 1,
    speed: 1,
    volume: 1,
    muted: false,
    colorPreset: "none",
    brightness: 0,
    contrast: 1,
    saturation: 1,
    burnCaptions: true,
    captionStyle: {
      preset: "karaoke",
      font: "Arial Black",
      fontSize: 54,
      color: "#FFFFFF",
      highlightColor: "#FACC15",
      yPosition: 76,
      uppercase: true,
    },
    quality: "1080p",
    fps: 60,
    autoDeleteSource: true,
  };
}
