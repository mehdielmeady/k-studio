import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";
import type { CaptionItem } from "../types";
import {
  clipTimelineDuration,
  type ExportConfig,
  type TextClipProps,
  type TimelineClip,
} from "../types/editorTypes";

let ffmpegInstance: FFmpeg | null = null;

async function loadFFmpeg(onProgress?: (pct: number, msg: string) => void): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) return ffmpegInstance;
  onProgress?.(5, "Loading FFmpeg.wasm engine in browser...");
  const ff = new FFmpeg();
  const baseURL = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";
  await ff.load({
    coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript"),
    wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm"),
  });
  ffmpegInstance = ff;
  return ff;
}

function buildAtempoChain(speed: number): string {
  let s = Math.max(0.1, Math.min(100, speed));
  const parts: string[] = [];
  while (s > 2.0) {
    parts.push("atempo=2.0");
    s /= 2.0;
  }
  while (s < 0.5) {
    parts.push("atempo=0.5");
    s /= 0.5;
  }
  parts.push(`atempo=${s.toFixed(4)}`);
  return parts.join(",");
}

function colorFilterExpr(c: TimelineClip["color"]): string[] {
  const filters: string[] = [];
  const k = c.presetIntensity / 100;
  if (c.preset === "vivid") {
    filters.push(`eq=saturation=${(1 + 0.45 * k).toFixed(2)}:contrast=${(1 + 0.12 * k).toFixed(2)}`);
  } else if (c.preset === "cinematic") {
    filters.push(`eq=contrast=${(1 + 0.18 * k).toFixed(2)}:saturation=${(1 - 0.14 * k).toFixed(2)}:brightness=${(-0.03 * k).toFixed(3)}`);
  } else if (c.preset === "bw") {
    filters.push(`hue=s=${(1 - k).toFixed(2)},eq=contrast=${(1 + 0.18 * k).toFixed(2)}`);
  } else if (c.preset === "warm") {
    filters.push(`colorbalance=rs=${(0.08 * k).toFixed(3)}:bs=${(-0.07 * k).toFixed(3)}`);
  } else if (c.preset === "cold") {
    filters.push(`colorbalance=rs=${(-0.07 * k).toFixed(3)}:bs=${(0.09 * k).toFixed(3)}`);
  } else if (c.preset === "faded") {
    filters.push(`eq=contrast=${(1 - 0.15 * k).toFixed(2)}:brightness=${(0.06 * k).toFixed(3)}:saturation=${(1 - 0.2 * k).toFixed(2)}`);
  }

  const br = (c.brightness + c.exposure * 0.6 + c.shadows * 0.25 + c.highlights * 0.2) / 200;
  const ct = 1 + c.contrast / 100;
  const sat = 1 + c.saturation / 100;
  if (Math.abs(br) > 0.005 || Math.abs(ct - 1) > 0.005 || Math.abs(sat - 1) > 0.005) {
    filters.push(`eq=brightness=${br.toFixed(3)}:contrast=${Math.max(0.2, ct).toFixed(3)}:saturation=${Math.max(0, sat).toFixed(3)}`);
  }
  if (Math.abs(c.temperature) > 2 || Math.abs(c.tint) > 2) {
    const rs = (c.temperature / 100) * 0.12;
    const bs = -(c.temperature / 100) * 0.12;
    const gs = (c.tint / 100) * 0.1;
    filters.push(`colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}`);
  }
  if (c.sharpen > 2) {
    filters.push(`unsharp=5:5:${((c.sharpen / 100) * 2.5).toFixed(2)}:5:5:0.0`);
  }
  if (c.vignette > 2) {
    const angle = (Math.PI / 5) * (0.4 + (c.vignette / 100) * 1.4);
    filters.push(`vignette=angle=${angle.toFixed(3)}`);
  }
  return filters;
}

async function renderTextClipPng(tp: TextClipProps, canvasW = 1080, canvasH = 260): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvasW, canvasH);

  const weight = tp.bold ? "800" : "500";
  const style = tp.italic ? "italic" : "normal";
  ctx.font = `${style} ${weight} ${tp.fontSize}px ${tp.font}, sans-serif`;
  ctx.textAlign = tp.align;
  ctx.textBaseline = "middle";

  const x = tp.align === "left" ? 60 : tp.align === "right" ? canvasW - 60 : canvasW / 2;
  const y = canvasH / 2;

  if (tp.bgOpacity > 0) {
    const m = ctx.measureText(tp.text);
    const padX = 28;
    const padY = 16;
    const bw = Math.min(canvasW - 40, m.width + padX * 2);
    const bh = tp.fontSize + padY * 2;
    const rx = tp.align === "left" ? x - padX : tp.align === "right" ? x - bw + padX : x - bw / 2;
    ctx.save();
    ctx.globalAlpha = tp.bgOpacity / 100;
    ctx.fillStyle = tp.bgColor;
    ctx.beginPath();
    ctx.roundRect(rx, y - bh / 2, bw, bh, 16);
    ctx.fill();
    ctx.restore();
  }

  if (tp.outlineWidth > 0) {
    ctx.lineWidth = tp.outlineWidth * 2;
    ctx.strokeStyle = tp.outlineColor;
    ctx.lineJoin = "round";
    ctx.strokeText(tp.text, x, y, canvasW - 80);
  }
  ctx.fillStyle = tp.color;
  ctx.fillText(tp.text, x, y, canvasW - 80);

  if (tp.underline) {
    const m = ctx.measureText(tp.text);
    const ux = tp.align === "left" ? x : tp.align === "right" ? x - m.width : x - m.width / 2;
    ctx.fillRect(ux, y + tp.fontSize * 0.52, m.width, Math.max(3, tp.fontSize * 0.06));
  }

  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

const RES_HEIGHT: Record<ExportConfig["resolution"], number> = {
  "480p": 480,
  "720p": 720,
  "1080p": 1080,
  "4K": 2160,
};

const QUALITY_CRF: Record<ExportConfig["quality"], string> = {
  low: "28",
  medium: "22",
  high: "17",
};

export async function exportTimelineWithFFmpegWasm(
  clips: TimelineClip[],
  captions: CaptionItem[],
  burnCaptions: boolean,
  config: ExportConfig,
  onProgress?: (pct: number, msg: string) => void
): Promise<{ blob: Blob; url: string; sizeBytes: number }> {
  const mainVideoClips = clips
    .filter((c) => c.kind === "video" && c.track === 3)
    .sort((a, b) => a.timelineStart - b.timelineStart);
  const videoClips =
    mainVideoClips.length > 0
      ? mainVideoClips
      : clips.filter((c) => c.kind === "video").sort((a, b) => a.timelineStart - b.timelineStart);
  const overlayVideoClips =
    mainVideoClips.length > 0
      ? clips.filter((c) => c.kind === "video" && c.track < 3).sort((a, b) => b.track - a.track)
      : [];
  if (videoClips.length === 0) {
    throw new Error("Add at least one video clip to export.");
  }

  const ff = await loadFFmpeg(onProgress);
  ff.on("progress", ({ progress }) => {
    const pct = Math.min(96, Math.max(18, Math.round(18 + progress * 78)));
    onProgress?.(pct, `Rendering ${config.resolution} ${config.fps}fps MP4 in browser... ${pct}%`);
  });

  // Deduplicate source URLs into input files
  const urlToIdx = new Map<string, number>();
  const inputs: string[] = [];
  const tempFiles: string[] = [];

  onProgress?.(10, "Loading media into FFmpeg.wasm...");
  for (const c of [...videoClips, ...overlayVideoClips]) {
    if (!urlToIdx.has(c.sourceUrl)) {
      const idx = urlToIdx.size;
      const fname = `in_${idx}.mp4`;
      await ff.writeFile(fname, await fetchFile(c.sourceUrl));
      urlToIdx.set(c.sourceUrl, idx);
      inputs.push("-i", fname);
      tempFiles.push(fname);
    }
  }

  const targetH = RES_HEIGHT[config.resolution] || 1080;
  const filterParts: string[] = [];
  const concatLabels: string[] = [];

  videoClips.forEach((c, idx) => {
    const inIdx = urlToIdx.get(c.sourceUrl)!;
    const s = Math.max(0, c.sourceStart).toFixed(3);
    const e = Math.max(c.sourceStart + 0.1, c.sourceEnd).toFixed(3);
    const vChain: string[] = [`trim=start=${s}:end=${e}`, "setpts=PTS-STARTPTS"];

    if (c.reverse) vChain.push("reverse");
    if (c.crop.w < 0.99 || c.crop.h < 0.99 || c.crop.x > 0.01 || c.crop.y > 0.01) {
      vChain.push(
        `crop=trunc(iw*${c.crop.w.toFixed(4)}/2)*2:trunc(ih*${c.crop.h.toFixed(4)}/2)*2:trunc(iw*${c.crop.x.toFixed(4)}):trunc(ih*${c.crop.y.toFixed(4)})`
      );
    }
    if (c.transform.flipH) vChain.push("hflip");
    if (c.transform.flipV) vChain.push("vflip");
    if (Math.abs(c.transform.rotation) > 0.5) {
      const rad = ((c.transform.rotation * Math.PI) / 180).toFixed(4);
      vChain.push(`rotate=${rad}:fillcolor=black`);
    }
    vChain.push(...colorFilterExpr(c.color));
    if (c.chromaKey?.enabled) {
      const hex = c.chromaKey.color.replace("#", "0x");
      const sim = Math.max(0.01, Math.min(0.6, (c.chromaKey.similarity / 100) * 0.5)).toFixed(2);
      vChain.push(`colorkey=${hex}:${sim}:0.1`);
    }
    if (c.effects.some((ef) => ef.type === "blur" && ef.intensity > 5)) {
      const b = c.effects.find((ef) => ef.type === "blur")!;
      vChain.push(`boxblur=${Math.max(1, Math.round((b.intensity / 100) * 12))}:1`);
    }
    if (Math.abs(c.speed - 1) > 0.005) {
      vChain.push(`setpts=PTS/${c.speed.toFixed(4)}`);
    }
    vChain.push(`scale=-2:${targetH}`, "scale=trunc(iw/2)*2:trunc(ih/2)*2");

    filterParts.push(`[${inIdx}:v]${vChain.join(",")}[v${idx}]`);

    // Audio chain
    const aChain: string[] = [`atrim=start=${s}:end=${e}`, "asetpts=PTS-STARTPTS"];
    if (c.reverse) aChain.push("areverse");
    if (Math.abs(c.speed - 1) > 0.005) aChain.push(buildAtempoChain(c.speed));
    const vol = c.muted ? 0 : Math.max(0, Math.min(2, c.volume / 100));
    aChain.push(`volume=${vol.toFixed(3)}`);
    const segDur = clipTimelineDuration(c);
    if (c.fadeIn > 0.05) aChain.push(`afade=t=in:st=0:d=${c.fadeIn.toFixed(2)}`);
    if (c.fadeOut > 0.05) aChain.push(`afade=t=out:st=${Math.max(0, segDur - c.fadeOut).toFixed(2)}:d=${c.fadeOut.toFixed(2)}`);
    filterParts.push(`[${inIdx}:a]${aChain.join(",")}[a${idx}]`);
    concatLabels.push(`[v${idx}][a${idx}]`);
  });

  if (videoClips.length > 1) {
    filterParts.push(`${concatLabels.join("")}concat=n=${videoClips.length}:v=1:a=1[vcat][acat]`);
  } else {
    filterParts.push("[v0]copy[vcat]");
    filterParts.push("[a0]acopy[acat]");
  }

  // Render Text Clips + Captions as transparent PNG overlays
  const overlayJobs: Array<{ idx: number; x: number; y: number; start: number; end: number }> = [];
  const textClips = clips.filter((c) => c.kind === "text" && c.textProps);
  for (let i = 0; i < Math.min(20, textClips.length); i++) {
    const tc = textClips[i];
    const fname = `txt_${i}.png`;
    await ff.writeFile(fname, await renderTextClipPng(tc.textProps!));
    const inputIdx = inputs.length / 2;
    inputs.push("-i", fname);
    tempFiles.push(fname);
    overlayJobs.push({
      idx: inputIdx,
      x: 0.5 + tc.transform.x / 100,
      y: 0.5 + tc.transform.y / 100,
      start: tc.timelineStart,
      end: tc.timelineStart + clipTimelineDuration(tc),
    });
  }

  if (burnCaptions && captions.length > 0) {
    for (let i = 0; i < Math.min(20, captions.length); i++) {
      const cap = captions[i];
      const fname = `cap_${i}.png`;
      await ff.writeFile(
        fname,
        await renderTextClipPng({
          text: cap.text.toUpperCase(),
          font: "Inter",
          fontSize: 48,
          bold: true,
          italic: false,
          underline: false,
          color: "#FACC15",
          outlineColor: "#000000",
          outlineWidth: 4,
          bgColor: "#000000",
          bgOpacity: 65,
          align: "center",
          animIn: "none",
          animOut: "none",
        })
      );
      const inputIdx = inputs.length / 2;
      inputs.push("-i", fname);
      tempFiles.push(fname);
      overlayJobs.push({ idx: inputIdx, x: 0.5, y: 0.84, start: cap.start, end: cap.end });
    }
  }

  let lastV = "[vcat]";
  // Composite upper video overlay tracks (V2 / V3) on top of V1!
  overlayVideoClips.forEach((ov, i) => {
    const inIdx = urlToIdx.get(ov.sourceUrl)!;
    const s = Math.max(0, ov.sourceStart).toFixed(3);
    const e = Math.max(ov.sourceStart + 0.1, ov.sourceEnd).toFixed(3);
    const ovDur = clipTimelineDuration(ov);
    const ovStart = ov.timelineStart.toFixed(2);
    const ovEnd = (ov.timelineStart + ovDur).toFixed(2);
    const ovScale = Math.max(0.1, Math.min(2.0, ov.transform.scale / 100));
    const ovH = Math.max(64, Math.round((targetH * ovScale) / 2) * 2);
    const ovChain: string[] = [`trim=start=${s}:end=${e}`, `setpts=PTS-STARTPTS+${ovStart}/TB`];
    if (ov.crop.w < 0.99 || ov.crop.h < 0.99 || ov.crop.x > 0.01 || ov.crop.y > 0.01) {
      ovChain.push(
        `crop=trunc(iw*${ov.crop.w.toFixed(4)}/2)*2:trunc(ih*${ov.crop.h.toFixed(4)}/2)*2:trunc(iw*${ov.crop.x.toFixed(4)}):trunc(ih*${ov.crop.y.toFixed(4)})`
      );
    }
    ovChain.push(`scale=-2:${ovH}`);
    const prepLabel = `[ovp${i}]`;
    const nextV = `[vpip${i}]`;
    filterParts.push(`[${inIdx}:v]${ovChain.join(",")}${prepLabel}`);
    filterParts.push(
      `${lastV}${prepLabel}overlay=x=(W-w)/2+${Math.round(ov.transform.x)}:y=(H-h)/2+${Math.round(ov.transform.y)}:enable='between(t,${ovStart},${ovEnd})'${nextV}`
    );
    lastV = nextV;
  });

  overlayJobs.forEach((ov, i) => {
    const nextV = `[vov${i}]`;
    filterParts.push(
      `${lastV}[${ov.idx}:v]overlay=x=(W*${ov.x.toFixed(3)}-w/2):y=(H*${ov.y.toFixed(3)}-h/2):enable='between(t,${ov.start.toFixed(2)},${ov.end.toFixed(2)})'${nextV}`
    );
    lastV = nextV;
  });
  filterParts.push(`${lastV}format=yuv420p[vfinal]`);

  onProgress?.(18, `Encoding ${config.resolution} ${config.fps}fps MP4...`);
  await ff.exec([
    ...inputs,
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[vfinal]",
    "-map",
    "[acat]",
    "-r",
    String(config.fps),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    QUALITY_CRF[config.quality],
    "-c:a",
    "aac",
    "-b:a",
    config.quality === "high" ? "192k" : "128k",
    "-movflags",
    "+faststart",
    "output.mp4",
  ]);

  onProgress?.(98, "Finalizing MP4...");
  const data = await ff.readFile("output.mp4");
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array();
  const blob = new Blob([bytes.buffer], { type: "video/mp4" });
  const url = URL.createObjectURL(blob);

  for (const f of [...tempFiles, "output.mp4"]) {
    await ff.deleteFile(f).catch(() => {});
  }
  onProgress?.(100, "Export complete!");
  return { blob, url, sizeBytes: blob.size };
}
