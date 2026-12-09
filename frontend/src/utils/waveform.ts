export interface ClipSegment {
  id: string;
  start: number; // source seconds
  end: number;   // source seconds
}

export interface CropBox {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0.05..1
  h: number; // 0.05..1
}

export interface TextOverlayItem {
  id: string;
  text: string;
  font: string;
  fontSize: number;
  color: string;
  bgColor: string;
  x: number; // 0..1 center X
  y: number; // 0..1 center Y
  start: number; // seconds
  end: number;   // seconds
}

export interface BrowserEditState {
  segments: ClipSegment[];
  speed: number; // 0.1 -> 4.0
  volume: number; // 0 -> 100
  muted: boolean;
  aspect: "free" | "16:9" | "9:16" | "1:1" | "4:3" | "21:9";
  crop: CropBox;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  filterPreset: "none" | "vivid" | "cinematic" | "bw" | "warm" | "cool";
  brightness: number; // -0.5 -> 0.5
  contrast: number;   // 0.5 -> 2.0
  saturation: number; // 0 -> 2.5
  sharpness: number;  // 0 -> 1.0
  textOverlays: TextOverlayItem[];
}

export async function extractWaveformPeaks(videoUrl: string, barCount = 120): Promise<number[]> {
  try {
    const res = await fetch(videoUrl);
    const buf = await res.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const audio = await ctx.decodeAudioData(buf);
    const channel = audio.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;
    for (let i = 0; i < barCount; i++) {
      let sum = 0;
      const offset = i * step;
      for (let j = 0; j < step && offset + j < channel.length; j += 8) {
        sum = Math.max(sum, Math.abs(channel[offset + j]));
      }
      peaks.push(sum);
      if (sum > maxPeak) maxPeak = sum;
    }
    ctx.close().catch(() => {});
    return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
  } catch {
    // Graceful fallback waveform if codec isn't decodable by Web Audio
    return Array.from({ length: barCount }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.45) * Math.cos(i * 0.17)));
  }
}
