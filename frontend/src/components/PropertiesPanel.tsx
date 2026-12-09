import React, { useState } from "react";
import {
  Captions,
  Crop,
  Diamond,
  FlipHorizontal2,
  FlipVertical2,
  Gauge,
  Loader2,
  Lock,
  Move,
  Music,
  Plus,
  RotateCcw,
  RotateCw,
  Sliders,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  Wand2,
} from "lucide-react";
import { CaptionItem, LocalModels, formatShortTime } from "../types";
import {
  clipTimelineDuration,
  type AspectPreset,
  type BlendMode,
  type ClipTransition,
  type ColorPresetId,
  type EffectType,
  type KeyframeProperty,
  type MaskShape,
  type SpeedCurvePreset,
  type TextAnimation,
  type TimelineClip,
  type TransitionType,
} from "../types/editorTypes";

export type InspectorTab = "transform" | "speed" | "crop" | "color" | "fx" | "text" | "audio";

interface Props {
  tab: InspectorTab;
  onTabChange: (t: InspectorTab) => void;
  selectedClip: TimelineClip | null;
  selectedTransition: ClipTransition | null;
  selectedTransitionAfterId: string | null;
  currentTime: number;
  captions: CaptionItem[];
  burnCaptions: boolean;
  models: LocalModels | null;
  genBusy: boolean;
  genMsg: string;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onApplyCrop: () => void;
  onFreezeFrame: () => void;
  onDetachAudio: (id: string) => void;
  onAddTextClip: () => void;
  onAddKeyframe: (clipId: string, prop: KeyframeProperty, value: number) => void;
  onDeleteKeyframe: (clipId: string, kfId: string) => void;
  onUpdateTransition: (afterClipId: string, type: TransitionType, duration: number) => void;
  onRemoveTransition: (afterClipId: string) => void;
  onAddManualCaption: (text: string, dur: number) => void;
  onUpdateCaption: (id: number, text: string) => void;
  onDeleteCaption: (id: number) => void;
  onToggleBurnCaptions: (b: boolean) => void;
  onRunWhisper: (model: string, lang: string) => void;
  onSeek: (t: number) => void;
}

const ASPECTS: Array<{ id: AspectPreset; label: string; ratio: number | null }> = [
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "9:16", label: "9:16", ratio: 9 / 16 },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "21:9", label: "21:9", ratio: 21 / 9 },
  { id: "free", label: "Free", ratio: null },
];

const COLOR_PRESETS: Array<{ id: ColorPresetId; label: string }> = [
  { id: "none", label: "None" },
  { id: "vivid", label: "Vivid" },
  { id: "cinematic", label: "Cinematic" },
  { id: "bw", label: "B&W" },
  { id: "warm", label: "Warm" },
  { id: "cold", label: "Cold" },
  { id: "faded", label: "Faded" },
];

const TRANSITIONS: TransitionType[] = ["cut", "fade", "dissolve", "wipe", "zoom", "slide", "spin", "glitch"];
const EFFECTS: Array<{ id: EffectType; label: string }> = [
  { id: "blur", label: "Blur" },
  { id: "zoomPulse", label: "Zoom Pulse" },
  { id: "shake", label: "Shake" },
  { id: "chromatic", label: "Chromatic" },
  { id: "vhs", label: "VHS / Grain" },
  { id: "flash", label: "Flash" },
];
const MASKS: Array<{ id: MaskShape; label: string }> = [
  { id: "none", label: "None" },
  { id: "rect", label: "Rect" },
  { id: "circle", label: "Circle" },
  { id: "heart", label: "Heart" },
  { id: "star", label: "Star" },
  { id: "linear", label: "Linear" },
];
const ANIMS: TextAnimation[] = ["none", "fade", "pop", "slide", "typewriter"];
const FONTS = ["Inter", "Impact", "Georgia", "JetBrains Mono", "Trebuchet MS"];

export const PropertiesPanel: React.FC<Props> = ({
  tab,
  onTabChange,
  selectedClip,
  selectedTransition,
  selectedTransitionAfterId,
  currentTime,
  captions,
  burnCaptions,
  models,
  genBusy,
  genMsg,
  onUpdateClip,
  onApplyCrop,
  onFreezeFrame,
  onDetachAudio,
  onAddTextClip,
  onAddKeyframe,
  onDeleteKeyframe,
  onUpdateTransition,
  onRemoveTransition,
  onAddManualCaption,
  onUpdateCaption,
  onDeleteCaption,
  onToggleBurnCaptions,
  onRunWhisper,
  onSeek,
}) => {
  const [manualText, setManualText] = useState("");
  const [manualDur, setManualDur] = useState(2.5);
  const [whisperModel, setWhisperModel] = useState("base");
  const [lang, setLang] = useState("auto");

  const c = selectedClip;

  const setAspect = (a: AspectPreset, ratio: number | null) => {
    if (!c) return;
    if (!ratio) {
      onUpdateClip(c.id, { crop: { ...c.crop, aspect: "free", x: 0, y: 0, w: 1, h: 1 } });
      return;
    }
    const srcRatio = 16 / 9;
    let w = 1;
    let h = 1;
    if (srcRatio > ratio) w = ratio / srcRatio;
    else h = srcRatio / ratio;
    onUpdateClip(c.id, {
      crop: {
        ...c.crop,
        aspect: a,
        x: Number(((1 - w) / 2).toFixed(4)),
        y: Number(((1 - h) / 2).toFixed(4)),
        w: Number(w.toFixed(4)),
        h: Number(h.toFixed(4)),
      },
    });
  };

  const addEffect = (type: EffectType) => {
    if (!c) return;
    const dur = clipTimelineDuration(c);
    const local = Math.max(0, Math.min(dur - 0.5, currentTime - c.timelineStart));
    onUpdateClip(c.id, {
      effects: [
        ...c.effects,
        { id: `ef-${Date.now()}`, type, intensity: 60, start: Number(local.toFixed(2)), end: Number(Math.min(dur, local + 2).toFixed(2)) },
      ],
    });
  };

  const SliderRow = ({
    label,
    value,
    min,
    max,
    step = 1,
    unit = "",
    onChange,
    kfProp,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    onChange: (v: number) => void;
    kfProp?: KeyframeProperty;
  }) => (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-zinc-400">{label}</span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-zinc-200">
            {value}
            {unit}
          </span>
          {kfProp && c && (
            <button
              type="button"
              onClick={() => onAddKeyframe(c.id, kfProp, value)}
              title={`Add ${label} keyframe at playhead`}
              className="text-amber-400/70 hover:text-amber-300 cursor-pointer"
            >
              <Diamond className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="studio-slider w-full"
      />
    </div>
  );

  return (
    <div className="glass-panel rounded-lg p-3 flex flex-col gap-3 max-h-[540px]">
      {/* 7-Tab Properties Bar */}
      <div className="grid grid-cols-7 gap-0.5 rounded-md bg-[#0a0b0e] p-0.5 border border-white/[0.07]">
        {(
          [
            { id: "transform", label: "Move", icon: Move },
            { id: "speed", label: "Speed", icon: Gauge },
            { id: "crop", label: "Crop", icon: Crop },
            { id: "color", label: "Color", icon: Sliders },
            { id: "fx", label: "FX", icon: Sparkles },
            { id: "text", label: "Text", icon: Type },
            { id: "audio", label: "Audio", icon: Music },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`spring-btn flex flex-col items-center justify-center gap-0.5 rounded py-1.5 text-[10px] font-medium cursor-pointer ${
                active ? "bg-[#22252d] text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto pr-1 space-y-4 text-xs">
        {/* TRANSFORM & OPACITY & KEYFRAMES */}
        {tab === "transform" &&
          (c ? (
            <>
              <SliderRow
                label="Scale (Zoom)"
                value={c.transform.scale}
                min={1}
                max={500}
                unit="%"
                kfProp="scale"
                onChange={(v) => onUpdateClip(c.id, { transform: { ...c.transform, scale: v } }, false)}
              />
              <div className="grid grid-cols-2 gap-2">
                <SliderRow
                  label="Position X"
                  value={c.transform.x}
                  min={-300}
                  max={300}
                  kfProp="posX"
                  onChange={(v) => onUpdateClip(c.id, { transform: { ...c.transform, x: v } }, false)}
                />
                <SliderRow
                  label="Position Y"
                  value={c.transform.y}
                  min={-300}
                  max={300}
                  kfProp="posY"
                  onChange={(v) => onUpdateClip(c.id, { transform: { ...c.transform, y: v } }, false)}
                />
              </div>
              <SliderRow
                label="Rotation"
                value={c.transform.rotation}
                min={-180}
                max={180}
                unit="°"
                kfProp="rotation"
                onChange={(v) => onUpdateClip(c.id, { transform: { ...c.transform, rotation: v } }, false)}
              />
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(c.id, {
                      transform: { ...c.transform, rotation: Math.max(-180, c.transform.rotation - 90) },
                    })
                  }
                  className="spring-btn flex flex-col items-center gap-0.5 rounded-xl border border-white/10 bg-white/5 py-2 text-[10px] text-zinc-200 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  -90°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateClip(c.id, {
                      transform: { ...c.transform, rotation: Math.min(180, c.transform.rotation + 90) },
                    })
                  }
                  className="spring-btn flex flex-col items-center gap-0.5 rounded-xl border border-white/10 bg-white/5 py-2 text-[10px] text-zinc-200 cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  +90°
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateClip(c.id, { transform: { ...c.transform, flipH: !c.transform.flipH } })}
                  className={`spring-btn flex flex-col items-center gap-0.5 rounded-xl border py-2 text-[10px] cursor-pointer ${
                    c.transform.flipH ? "border-violet-500 bg-violet-500/20 text-white" : "border-white/10 bg-white/5 text-zinc-300"
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  Flip H
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateClip(c.id, { transform: { ...c.transform, flipV: !c.transform.flipV } })}
                  className={`spring-btn flex flex-col items-center gap-0.5 rounded-xl border py-2 text-[10px] cursor-pointer ${
                    c.transform.flipV ? "border-violet-500 bg-violet-500/20 text-white" : "border-white/10 bg-white/5 text-zinc-300"
                  }`}
                >
                  <FlipVertical2 className="h-3.5 w-3.5" />
                  Flip V
                </button>
              </div>
              <div className="pt-2 border-t border-white/8 space-y-2.5">
                <SliderRow
                  label="Opacity"
                  value={c.opacity}
                  min={0}
                  max={100}
                  unit="%"
                  kfProp="opacity"
                  onChange={(v) => onUpdateClip(c.id, { opacity: v }, false)}
                />
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                    Blend Mode
                  </label>
                  <select
                    value={c.blendMode}
                    onChange={(e) => onUpdateClip(c.id, { blendMode: e.target.value as BlendMode })}
                    className="w-full rounded-xl border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-white capitalize"
                  >
                    {(["normal", "screen", "multiply", "overlay", "soft-light", "hard-light", "lighten", "darken"] as BlendMode[]).map((bm) => (
                      <option key={bm} value={bm}>{bm}</option>
                    ))}
                  </select>
                </div>
              </div>

              {c.keyframes.length > 0 && (
                <div className="pt-2 border-t border-white/8 space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    Keyframes ({c.keyframes.length})
                  </div>
                  {c.keyframes.map((kf) => (
                    <div key={kf.id} className="flex items-center justify-between rounded-lg bg-black/45 px-2.5 py-1 text-[11px]">
                      <span className="font-mono text-zinc-300">
                        {kf.property}: {kf.value} @ {kf.time.toFixed(1)}s
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteKeyframe(c.id, kf.id)}
                        className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-zinc-500 text-center py-8">Select a clip on the timeline to edit Transform & Opacity.</p>
          ))}

        {/* SPEED & TIME (0.1x -> 100x, Reverse, Freeze Frame) */}
        {tab === "speed" &&
          (c ? (
            <div className="space-y-4">
              <SliderRow
                label="Speed (0.1x – 100x)"
                value={c.speed}
                min={0.1}
                max={100}
                step={0.1}
                unit="x"
                onChange={(v) => onUpdateClip(c.id, { speed: v }, false)}
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[0.25, 0.5, 1, 1.5, 2, 4, 8].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => onUpdateClip(c.id, { speed: sp })}
                    className={`spring-btn rounded-xl border py-2 font-mono text-[11px] font-semibold cursor-pointer ${
                      Math.abs(c.speed - sp) < 0.05
                        ? "border-violet-500 bg-violet-500/20 text-white"
                        : "border-white/10 bg-white/5 text-zinc-300"
                    }`}
                  >
                    {sp}x
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-white/8">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Speed Curve Presets
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {(["none", "montage", "hero", "bullet", "jumpCut", "flashIn", "flashOut"] as SpeedCurvePreset[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => onUpdateClip(c.id, { speedCurve: sc })}
                      className={`rounded-lg border py-1.5 text-[10px] font-semibold capitalize cursor-pointer ${
                        c.speedCurve === sc
                          ? "border-violet-500 bg-violet-500/20 text-white"
                          : "border-white/10 bg-white/5 text-zinc-300"
                      }`}
                    >
                      {sc}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-white/10 bg-black/40 p-3 cursor-pointer">
                <span className="font-semibold text-zinc-200">Reverse Clip</span>
                <input
                  type="checkbox"
                  checked={c.reverse}
                  onChange={(e) => onUpdateClip(c.id, { reverse: e.target.checked })}
                  className="accent-violet-500"
                />
              </label>

              <button
                type="button"
                onClick={onFreezeFrame}
                className="spring-btn w-full inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
              >
                <Snowflake className="h-3.5 w-3.5" />
                Insert 3s Freeze Frame at Playhead
              </button>
            </div>
          ) : (
            <p className="text-zinc-500 text-center py-8">Select a clip to adjust Speed, Reverse, or Freeze Frame.</p>
          ))}

        {/* CROP & MASK */}
        {tab === "crop" &&
          (c ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Aspect Presets</span>
                  <button
                    type="button"
                    onClick={() => onUpdateClip(c.id, { crop: { ...c.crop, lockAspect: !c.crop.lockAspect } })}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] cursor-pointer ${
                      c.crop.lockAspect ? "bg-violet-500/25 text-violet-200" : "bg-white/5 text-zinc-400"
                    }`}
                  >
                    {c.crop.lockAspect ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    Lock Ratio
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ASPECTS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAspect(a.id, a.ratio)}
                      className={`spring-btn rounded-xl border py-2 text-[11px] font-semibold cursor-pointer ${
                        c.crop.aspect === a.id
                          ? "border-violet-500 bg-violet-500/20 text-white"
                          : "border-white/10 bg-white/5 text-zinc-300"
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={onApplyCrop}
                    className="spring-btn rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 py-2 text-[11px] font-bold text-white shadow hover:brightness-110 cursor-pointer"
                  >
                    ✓ Apply Crop
                  </button>
                  <button
                    type="button"
                    onClick={() => setAspect("free", null)}
                    className="spring-btn rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-semibold text-zinc-300 hover:bg-white/10 cursor-pointer"
                  >
                    Reset Crop
                  </button>
                </div>
              </div>

              {/* Shape Mask */}
              <div className="space-y-2.5 pt-3 border-t border-white/8">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Shape Mask</span>
                  <label className="inline-flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.mask.invert}
                      onChange={(e) => onUpdateClip(c.id, { mask: { ...c.mask, invert: e.target.checked } })}
                      className="accent-violet-500"
                    />
                    Invert
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MASKS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateClip(c.id, { mask: { ...c.mask, shape: m.id } })}
                      className={`spring-btn rounded-xl border py-1.5 text-[11px] font-semibold cursor-pointer ${
                        c.mask.shape === m.id
                          ? "border-violet-500 bg-violet-500/20 text-white"
                          : "border-white/10 bg-white/5 text-zinc-300"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <SliderRow
                  label="Mask Feather"
                  value={c.mask.feather}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) => onUpdateClip(c.id, { mask: { ...c.mask, feather: v } }, false)}
                />
              </div>

              {/* Chroma Key (Green / Blue Screen) */}
              <div className="space-y-2.5 pt-3 border-t border-white/8">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    Chroma Key (Green Screen)
                  </span>
                  <input
                    type="checkbox"
                    checked={c.chromaKey.enabled}
                    onChange={(e) =>
                      onUpdateClip(c.id, { chromaKey: { ...c.chromaKey, enabled: e.target.checked } })
                    }
                    className="accent-emerald-500"
                  />
                </div>
                {c.chromaKey.enabled && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-300">
                      <span>Key Color</span>
                      <input
                        type="color"
                        value={c.chromaKey.color}
                        onChange={(e) =>
                          onUpdateClip(c.id, { chromaKey: { ...c.chromaKey, color: e.target.value } }, false)
                        }
                        className="h-6 w-10 bg-transparent cursor-pointer"
                      />
                    </div>
                    <SliderRow
                      label="Tolerance / Strength"
                      value={c.chromaKey.similarity}
                      min={1}
                      max={100}
                      unit="%"
                      onChange={(v) =>
                        onUpdateClip(c.id, { chromaKey: { ...c.chromaKey, similarity: v } }, false)
                      }
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-zinc-500 text-center py-8">Select a clip to edit Crop & Mask.</p>
          ))}

        {/* COLOR & FILTERS */}
        {tab === "color" &&
          (c ? (
            <div className="space-y-3">
              <div className="grid grid-cols-4 gap-1">
                {COLOR_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onUpdateClip(c.id, { color: { ...c.color, preset: p.id } })}
                    className={`spring-btn rounded-lg border py-1.5 text-[10px] font-semibold cursor-pointer ${
                      c.color.preset === p.id
                        ? "border-violet-500 bg-violet-500/20 text-white"
                        : "border-white/10 bg-white/5 text-zinc-300"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {c.color.preset !== "none" && (
                <SliderRow
                  label={`${c.color.preset.toUpperCase()} Intensity`}
                  value={c.color.presetIntensity}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, presetIntensity: v } }, false)}
                />
              )}
              <SliderRow label="Brightness" value={c.color.brightness} min={-100} max={100} kfProp="brightness" onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, brightness: v } }, false)} />
              <SliderRow label="Contrast" value={c.color.contrast} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, contrast: v } }, false)} />
              <SliderRow label="Saturation" value={c.color.saturation} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, saturation: v } }, false)} />
              <SliderRow label="Exposure" value={c.color.exposure} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, exposure: v } }, false)} />
              <SliderRow label="Highlights" value={c.color.highlights} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, highlights: v } }, false)} />
              <SliderRow label="Shadows" value={c.color.shadows} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, shadows: v } }, false)} />
              <SliderRow label="Temperature (Cool / Warm)" value={c.color.temperature} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, temperature: v } }, false)} />
              <SliderRow label="Tint" value={c.color.tint} min={-100} max={100} onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, tint: v } }, false)} />
              <SliderRow label="Vignette" value={c.color.vignette} min={0} max={100} unit="%" onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, vignette: v } }, false)} />
              <SliderRow label="Sharpen" value={c.color.sharpen} min={0} max={100} unit="%" onChange={(v) => onUpdateClip(c.id, { color: { ...c.color, sharpen: v } }, false)} />
            </div>
          ) : (
            <p className="text-zinc-500 text-center py-8">Select a clip to adjust Color & Filters.</p>
          ))}

        {/* EFFECTS & TRANSITIONS */}
        {tab === "fx" && (
          <div className="space-y-4">
            {(selectedTransitionAfterId || c) && (
              <div className="rounded-2xl border border-fuchsia-500/25 bg-fuchsia-500/[0.07] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-fuchsia-200">
                    Transition (Optional)
                  </span>
                  {selectedTransition && selectedTransition.type !== "cut" && (
                    <button
                      type="button"
                      onClick={() => onRemoveTransition(selectedTransition.afterClipId)}
                      className="rounded-lg bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {TRANSITIONS.map((tr) => {
                    const targetId = selectedTransitionAfterId || c!.id;
                    return (
                      <button
                        key={tr}
                        type="button"
                        onClick={() =>
                          tr === "cut"
                            ? onRemoveTransition(targetId)
                            : onUpdateTransition(targetId, tr, selectedTransition?.duration ?? 0.5)
                        }
                        className={`rounded-lg border py-1 text-[10px] capitalize cursor-pointer ${
                          (selectedTransition?.type || "cut") === tr
                            ? "border-fuchsia-400 bg-fuchsia-500/30 text-white"
                            : "border-white/10 bg-black/40 text-zinc-300"
                        }`}
                      >
                        {tr === "cut" ? "None" : tr}
                      </button>
                    );
                  })}
                </div>
                {selectedTransition && selectedTransition.type !== "cut" && (
                  <SliderRow
                    label="Duration"
                    value={selectedTransition.duration}
                    min={0.1}
                    max={3}
                    step={0.1}
                    unit="s"
                    onChange={(v) =>
                      onUpdateTransition(selectedTransition.afterClipId, selectedTransition.type, v)
                    }
                  />
                )}
              </div>
            )}

            {c ? (
              <div className="space-y-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Add Per-Clip Video Effect
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {EFFECTS.map((ef) => (
                    <button
                      key={ef.id}
                      type="button"
                      onClick={() => addEffect(ef.id)}
                      className="spring-btn rounded-xl border border-white/10 bg-white/5 py-2 text-[11px] font-semibold text-zinc-200 hover:bg-violet-500/20 hover:border-violet-400 cursor-pointer"
                    >
                      + {ef.label}
                    </button>
                  ))}
                </div>

                {c.effects.map((ef) => (
                  <div key={ef.id} className="rounded-xl border border-white/10 bg-black/45 p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-violet-200 capitalize">{ef.type}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateClip(c.id, { effects: c.effects.filter((x) => x.id !== ef.id) })}
                        className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <SliderRow
                      label="Intensity"
                      value={ef.intensity}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(v) =>
                        onUpdateClip(
                          c.id,
                          { effects: c.effects.map((x) => (x.id === ef.id ? { ...x, intensity: v } : x)) },
                          false
                        )
                      }
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step={0.1}
                        value={ef.start}
                        onChange={(e) =>
                          onUpdateClip(c.id, {
                            effects: c.effects.map((x) =>
                              x.id === ef.id ? { ...x, start: parseFloat(e.target.value) || 0 } : x
                            ),
                          })
                        }
                        className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 font-mono text-[11px] text-white"
                        title="Start (s)"
                      />
                      <input
                        type="number"
                        step={0.1}
                        value={ef.end}
                        onChange={(e) =>
                          onUpdateClip(c.id, {
                            effects: c.effects.map((x) =>
                              x.id === ef.id ? { ...x, end: parseFloat(e.target.value) || 2 } : x
                            ),
                          })
                        }
                        className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 font-mono text-[11px] text-white"
                        title="End (s)"
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-zinc-500 text-center py-4">Select a clip or click a transition icon between clips.</p>
            )}
          </div>
        )}

        {/* TEXT & CAPTIONS */}
        {tab === "text" && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={onAddTextClip}
              className="spring-btn w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Text Overlay on Track
            </button>

            {c && c.kind === "text" && c.textProps && (
              <div className="rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-3 space-y-2.5">
                <input
                  type="text"
                  value={c.textProps.text}
                  onChange={(e) => onUpdateClip(c.id, { label: e.target.value || "Text", textProps: { ...c.textProps!, text: e.target.value } }, false)}
                  className="w-full rounded-xl border border-white/10 bg-black/60 px-3 py-1.5 text-xs text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={c.textProps.font}
                    onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, font: e.target.value } })}
                    className="rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-white"
                  >
                    {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <div className="flex gap-1">
                    {(["bold", "italic", "underline"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => onUpdateClip(c.id, { textProps: { ...c.textProps!, [k]: !c.textProps![k] } })}
                        className={`flex-1 rounded-lg border text-[11px] font-bold uppercase cursor-pointer ${
                          c.textProps![k] ? "border-sky-400 bg-sky-500/30 text-white" : "border-white/10 bg-black/40 text-zinc-400"
                        }`}
                      >
                        {k[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <SliderRow label="Font Size" value={c.textProps.fontSize} min={16} max={120} unit="px" onChange={(v) => onUpdateClip(c.id, { textProps: { ...c.textProps!, fontSize: v } }, false)} />
                <div className="grid grid-cols-3 gap-1.5 items-center">
                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                    Text <input type="color" value={c.textProps.color} onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, color: e.target.value } }, false)} className="h-5 w-6 bg-transparent" />
                  </label>
                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                    Out <input type="color" value={c.textProps.outlineColor} onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, outlineColor: e.target.value } }, false)} className="h-5 w-6 bg-transparent" />
                  </label>
                  <label className="text-[10px] text-zinc-400 flex items-center gap-1">
                    BG <input type="color" value={c.textProps.bgColor} onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, bgColor: e.target.value } }, false)} className="h-5 w-6 bg-transparent" />
                  </label>
                </div>
                <SliderRow label="Outline Width" value={c.textProps.outlineWidth} min={0} max={14} unit="px" onChange={(v) => onUpdateClip(c.id, { textProps: { ...c.textProps!, outlineWidth: v } }, false)} />
                <SliderRow label="BG Opacity" value={c.textProps.bgOpacity} min={0} max={100} unit="%" onChange={(v) => onUpdateClip(c.id, { textProps: { ...c.textProps!, bgOpacity: v } }, false)} />
                <div className="grid grid-cols-3 gap-1">
                  {(["left", "center", "right"] as const).map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() => onUpdateClip(c.id, { textProps: { ...c.textProps!, align: al } })}
                      className={`rounded-lg border py-1 text-[10px] capitalize cursor-pointer ${
                        c.textProps!.align === al ? "border-sky-400 bg-sky-500/25 text-white" : "border-white/10 bg-black/40 text-zinc-400"
                      }`}
                    >
                      {al}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Anim In</label>
                    <select
                      value={c.textProps.animIn}
                      onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, animIn: e.target.value as TextAnimation } })}
                      className="w-full rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-white"
                    >
                      {ANIMS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Anim Out</label>
                    <select
                      value={c.textProps.animOut}
                      onChange={(e) => onUpdateClip(c.id, { textProps: { ...c.textProps!, animOut: e.target.value as TextAnimation } })}
                      className="w-full rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-white"
                    >
                      {ANIMS.map((a) => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Captions & Whisper AI */}
            <div className="pt-3 border-t border-white/8 space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200">
                  <Captions className="h-3.5 w-3.5" />
                  Captions ({captions.length})
                </span>
                <label className="inline-flex items-center gap-1 text-[11px] text-zinc-300 cursor-pointer">
                  <input type="checkbox" checked={burnCaptions} onChange={(e) => onToggleBurnCaptions(e.target.checked)} className="accent-violet-500" />
                  Show
                </label>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && manualText.trim()) {
                      onAddManualCaption(manualText, manualDur);
                      setManualText("");
                    }
                  }}
                  placeholder={`Caption @ ${formatShortTime(currentTime)}`}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="number"
                  step={0.5}
                  value={manualDur}
                  onChange={(e) => setManualDur(parseFloat(e.target.value) || 2)}
                  className="w-11 shrink-0 rounded-xl border border-white/10 bg-black/60 px-1 py-1.5 font-mono text-xs text-white text-center"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (manualText.trim()) {
                      onAddManualCaption(manualText, manualDur);
                      setManualText("");
                    }
                  }}
                  className="shrink-0 rounded-xl bg-white px-2.5 text-xs font-semibold text-zinc-950 cursor-pointer"
                >
                  Add
                </button>
              </div>

              <div className="flex gap-1.5">
                <select value={whisperModel} onChange={(e) => setWhisperModel(e.target.value)} className="flex-1 rounded-lg border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-white">
                  {(models?.whisper_models || [{ id: "base", label: "Whisper Base" }]).map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
                <select value={lang} onChange={(e) => setLang(e.target.value)} className="w-20 rounded-lg border border-white/10 bg-black/60 px-1.5 py-1 text-[11px] text-white">
                  <option value="auto">Auto</option>
                  <option value="en">EN</option>
                  <option value="ar">AR</option>
                  <option value="fr">FR</option>
                </select>
                <button
                  type="button"
                  disabled={genBusy}
                  onClick={() => onRunWhisper(whisperModel, lang)}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {genBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                  AI
                </button>
              </div>
              {genMsg && <p className="text-[10px] text-violet-300">{genMsg}</p>}

              <div className="space-y-1 max-h-36 overflow-y-auto">
                {captions.map((cap) => (
                  <div key={cap.id} className="flex items-center gap-1.5 rounded-lg bg-black/40 px-2 py-1">
                    <button type="button" onClick={() => onSeek(cap.start)} className="font-mono text-[10px] text-amber-300 cursor-pointer">
                      {formatShortTime(cap.start)}
                    </button>
                    <input
                      type="text"
                      value={cap.text}
                      onChange={(e) => onUpdateCaption(cap.id, e.target.value)}
                      className="flex-1 bg-transparent text-[11px] text-white focus:outline-none"
                    />
                    <button type="button" onClick={() => onDeleteCaption(cap.id)} className="text-zinc-500 hover:text-rose-400 cursor-pointer">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* AUDIO (0-200%, Mute, Fade In/Out, Detach Audio) */}
        {tab === "audio" &&
          (c ? (
            <div className="space-y-4">
              <SliderRow
                label="Clip Volume"
                value={c.muted ? 0 : c.volume}
                min={0}
                max={200}
                unit="%"
                kfProp="volume"
                onChange={(v) => onUpdateClip(c.id, { volume: v, muted: v === 0 }, false)}
              />
              <SliderRow
                label="Fade In"
                value={c.fadeIn}
                min={0}
                max={5}
                step={0.1}
                unit="s"
                onChange={(v) => onUpdateClip(c.id, { fadeIn: v }, false)}
              />
              <SliderRow
                label="Fade Out"
                value={c.fadeOut}
                min={0}
                max={5}
                step={0.1}
                unit="s"
                onChange={(v) => onUpdateClip(c.id, { fadeOut: v }, false)}
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateClip(c.id, { muted: !c.muted })}
                  className={`spring-btn rounded-xl border py-2 text-xs font-semibold cursor-pointer ${
                    c.muted ? "border-rose-500/40 bg-rose-500/15 text-rose-200" : "border-white/10 bg-white/5 text-zinc-200"
                  }`}
                >
                  {c.muted ? "Unmute Clip" : "Mute Clip"}
                </button>
                {c.kind === "video" && (
                  <button
                    type="button"
                    onClick={() => onDetachAudio(c.id)}
                    className="spring-btn inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                  >
                    <Music className="h-3.5 w-3.5" />
                    Detach Audio
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-zinc-500 text-center py-8">Select a clip to edit Audio settings.</p>
          ))}
      </div>
    </div>
  );
};
