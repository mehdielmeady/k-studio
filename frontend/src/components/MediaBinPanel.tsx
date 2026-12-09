import React, { useRef, useState } from "react";
import {
  Film,
  FolderOpen,
  Image as ImageIcon,
  LayoutTemplate as LayoutIcon,
  Mic,
  Music,
  Plus,
  Smile,
  Square,
  Upload,
} from "lucide-react";
import type { CanvasAspect, LayoutTemplate, MediaAsset, SplitScreenConfig } from "../types/editorTypes";

interface Props {
  assets: MediaAsset[];
  canvasAspect: CanvasAspect;
  layoutTemplate: LayoutTemplate;
  splitConfig: SplitScreenConfig;
  editingSplitBoxes: boolean;
  onUploadAssets: (files: FileList) => void;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onAddSticker: (emoji: string, label: string) => void;
  onAddShape: (shape: "rect" | "circle" | "pill" | "lowerThird", color: string) => void;
  onVoiceoverRecorded: (blobUrl: string, duration: number) => void;
  onSelectTemplate: (tpl: LayoutTemplate, aspect?: CanvasAspect) => void;
  onUpdateSplitConfig: (patch: Partial<SplitScreenConfig>) => void;
  onToggleEditSplitBoxes: () => void;
}

const STICKERS = [
  { emoji: "🔥", label: "Fire" },
  { emoji: "💀", label: "Skull" },
  { emoji: "😂", label: "Laugh" },
  { emoji: "⚡", label: "Zap" },
  { emoji: "👀", label: "Eyes" },
  { emoji: "💯", label: "100" },
  { emoji: "🚀", label: "Rocket" },
  { emoji: "👑", label: "Crown" },
  { emoji: "🎯", label: "Target" },
  { emoji: "💥", label: "Boom" },
  { emoji: "😱", label: "Shock" },
  { emoji: "🔴 LIVE", label: "Live Badge" },
];

export const MediaBinPanel: React.FC<Props> = React.memo(({
  assets,
  canvasAspect,
  layoutTemplate,
  splitConfig,
  editingSplitBoxes,
  onUploadAssets,
  onAddAssetToTimeline,
  onAddSticker,
  onAddShape,
  onVoiceoverRecorded,
  onSelectTemplate,
  onUpdateSplitConfig,
  onToggleEditSplitBoxes,
}) => {
  const [subTab, setSubTab] = useState<"media" | "stickers" | "voice" | "templates">("media");
  const fileRef = useRef<HTMLInputElement>(null);

  // In-browser Voiceover Recorder
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [recErr, setRecErr] = useState("");
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);

  const toggleVoiceover = async () => {
    setRecErr("");
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecording(false);
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      startMsRef.current = Date.now();
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(blob);
        const dur = Math.max(0.5, (Date.now() - startMsRef.current) / 1000);
        onVoiceoverRecorded(url, Number(dur.toFixed(2)));
        setRecSec(0);
      };
      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
      setRecSec(0);
      timerRef.current = window.setInterval(() => {
        setRecSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      setRecErr(err instanceof Error ? err.message : "Microphone access denied");
    }
  };

  return (
    <div className="glass-panel rounded-lg p-2.5 flex flex-col gap-2.5 max-h-[540px]">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="video/*,audio/*,image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onUploadAssets(e.target.files);
          e.target.value = "";
        }}
      />

      {/* 4-Tab Asset Switcher */}
      <div className="grid grid-cols-4 gap-0.5 rounded-md bg-[#0a0b0e] p-0.5 border border-white/[0.07]">
        {(
          [
            { id: "media", label: "Media", icon: FolderOpen },
            { id: "stickers", label: "Stickers", icon: Smile },
            { id: "voice", label: "Voice", icon: Mic },
            { id: "templates", label: "Layout", icon: LayoutIcon },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`spring-btn flex flex-col items-center gap-0.5 rounded py-1.5 text-[10px] font-medium cursor-pointer ${
                active ? "bg-[#22252d] text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto pr-0.5 space-y-2.5 text-xs">
        {/* MEDIA BIN */}
        {subTab === "media" && (
          <>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="spring-btn w-full flex items-center justify-center gap-1.5 rounded-md border border-dashed border-white/15 bg-[#0e1014] py-2.5 text-[11px] font-medium text-zinc-200 hover:border-white/30 hover:bg-[#191c23] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-zinc-400" />
              Import Video, Audio, or Image
            </button>

            {assets.length === 0 ? (
              <p className="text-[11px] text-zinc-500 text-center py-6">
                Import B-roll, music, SFX, or memes and click <strong>+</strong> to drop onto your timeline.
              </p>
            ) : (
              <div className="space-y-1.5">
                {assets.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/45 p-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {a.kind === "video" ? (
                        <Film className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                      ) : a.kind === "audio" ? (
                        <Music className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-white truncate">{a.name}</div>
                        <div className="text-[9px] font-mono text-zinc-500 uppercase">
                          {a.kind} • {a.duration.toFixed(1)}s
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAddAssetToTimeline(a)}
                      title="Add to timeline at playhead"
                      className="spring-btn rounded-lg bg-white/10 p-1.5 text-white hover:bg-violet-600 cursor-pointer shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* STICKERS & VECTOR SHAPES */}
        {subTab === "stickers" && (
          <div className="space-y-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Reaction Stickers
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STICKERS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => onAddSticker(s.emoji, s.label)}
                    className="spring-btn rounded-xl border border-white/8 bg-black/45 py-2 text-center hover:border-violet-400 hover:bg-violet-500/15 cursor-pointer"
                  >
                    <div className="text-base leading-none">{s.emoji}</div>
                    <div className="text-[9px] text-zinc-400 mt-1">{s.label}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/8">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Vector Shapes & Lower-Thirds
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: "rect", label: "Rectangle", col: "#8b5cf6" },
                    { id: "circle", label: "Circle", col: "#ec4899" },
                    { id: "pill", label: "Pill Card", col: "#0ea5e9" },
                    { id: "lowerThird", label: "Lower Third", col: "#18181b" },
                  ] as const
                ).map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => onAddShape(sh.id, sh.col)}
                    className="spring-btn rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
                  >
                    + {sh.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* VOICEOVER RECORDER */}
        {subTab === "voice" && (
          <div className="space-y-3 text-center py-2">
            <div className="text-[11px] text-zinc-400">
              Record commentary straight onto your <strong>Audio Track</strong> at the current playhead.
            </div>
            <button
              type="button"
              onClick={toggleVoiceover}
              className={`spring-btn mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 shadow-xl cursor-pointer ${
                recording
                  ? "bg-rose-600 border-rose-300 text-white animate-pulse"
                  : "bg-violet-600 border-violet-300 text-white hover:brightness-110"
              }`}
            >
              {recording ? <Square className="h-6 w-6 fill-current" /> : <Mic className="h-6 w-6" />}
            </button>
            <div className="font-mono text-xs text-white">
              {recording ? `Recording... 00:${String(recSec).padStart(2, "0")}` : "Click to start recording"}
            </div>
            {recErr && <p className="text-[11px] text-rose-400">{recErr}</p>}
          </div>
        )}

        {/* STREAMLADDER / REELS SPLIT-SCREEN LAYOUT TEMPLATES */}
        {subTab === "templates" && (
          <div className="space-y-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Streamer / Reels Layouts ({canvasAspect})
            </div>
            {(
              [
                { id: "full", label: "Standard Full Frame", desc: "Clean full-canvas video", aspect: "16:9" as CanvasAspect },
                { id: "blurBg", label: "9:16 Blur Background", desc: "Vertical frame with blurred BG", aspect: "9:16" as CanvasAspect },
                { id: "splitTop", label: "9:16 Streamer Top + Content", desc: "Cam on top (42%), content below (58%)", aspect: "9:16" as CanvasAspect },
                { id: "splitBottom", label: "9:16 Content Top + Cam Bottom", desc: "Content on top, streamer cam below", aspect: "9:16" as CanvasAspect },
              ] as const
            ).map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl.id, tpl.aspect)}
                className={`spring-btn w-full text-left rounded-md border p-2 cursor-pointer ${
                  layoutTemplate === tpl.id
                    ? "border-blue-500/70 bg-blue-500/15 text-white"
                    : "border-white/[0.08] bg-[#0e1014] text-zinc-300 hover:bg-[#191c23]"
                }`}
              >
                <div className="text-[11px] font-semibold">{tpl.label}</div>
                <div className="text-[10px] text-zinc-400 mt-0.5">{tpl.desc}</div>
              </button>
            ))}

            {(layoutTemplate === "splitTop" || layoutTemplate === "splitBottom") && (
              <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                <button
                  type="button"
                  onClick={onToggleEditSplitBoxes}
                  className={`spring-btn w-full rounded-md py-2 text-[11px] font-semibold cursor-pointer border ${
                    editingSplitBoxes
                      ? "bg-emerald-500 text-zinc-950 border-emerald-400"
                      : "bg-zinc-100 text-zinc-950 border-white hover:bg-white"
                  }`}
                >
                  {editingSplitBoxes ? "Done — Back to 9:16 Preview" : "Adjust Cam & Content Boxes"}
                </button>

                {/* Quick Webcam Corner Presets */}
                <div>
                  <div className="text-[10px] font-medium text-zinc-400 mb-1">Webcam Position Preset</div>
                  <div className="grid grid-cols-2 gap-1">
                    {[
                      { label: "Top-Right", box: { x: 0.72, y: 0.02, w: 0.27, h: 0.36 } },
                      { label: "Bottom-Right", box: { x: 0.72, y: 0.62, w: 0.27, h: 0.36 } },
                      { label: "Top-Left", box: { x: 0.01, y: 0.02, w: 0.27, h: 0.36 } },
                      { label: "Bottom-Left", box: { x: 0.01, y: 0.62, w: 0.27, h: 0.36 } },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => onUpdateSplitConfig({ camBox: p.box })}
                        className="spring-btn rounded border border-white/[0.08] bg-[#1a1c22] py-1 text-[10px] font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Split Height Ratio */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px]">
                    <span className="text-zinc-400">Top / Bottom Split</span>
                    <span className="font-mono text-zinc-200">
                      {Math.round(splitConfig.splitRatio * 100)}% / {Math.round((1 - splitConfig.splitRatio) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={65}
                    value={Math.round(splitConfig.splitRatio * 100)}
                    onChange={(e) => onUpdateSplitConfig({ splitRatio: parseInt(e.target.value, 10) / 100 })}
                    className="studio-slider w-full"
                  />
                </div>

                {/* Optional Seam Channel Label (like the IG reel!) */}
                <div className="space-y-1">
                  <label className="block text-[10px] text-zinc-400">Seam Tag / Watermark (optional)</label>
                  <input
                    type="text"
                    value={splitConfig.watermarkText}
                    onChange={(e) => onUpdateSplitConfig({ watermarkText: e.target.value })}
                    placeholder="e.g. K STUDIO"
                    className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-1.5 text-[11px] text-white placeholder:text-zinc-500 focus:border-blue-500/70 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
