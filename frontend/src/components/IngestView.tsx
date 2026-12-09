import React, { useRef, useState } from "react";
import {
  Clock,
  Download,
  Film,
  Link2,
  Loader2,
  Play,
  Scissors,
  Trash2,
} from "lucide-react";
import { api, pollTask } from "../api";
import { ClipMeta, VodInfo, formatBytes, formatHMS, parseHMS } from "../types";

interface Props {
  clips: ClipMeta[];
  onClipReady: (clip: ClipMeta) => void;
  onSelectClip: (clip: ClipMeta) => void;
  onRefreshClips: () => void;
}

export const IngestView: React.FC<Props> = ({
  clips,
  onClipReady,
  onSelectClip,
  onRefreshClips,
}) => {
  const [url, setUrl] = useState("");
  const [cookies, setCookies] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState("");
  const [vod, setVod] = useState<VodInfo | null>(null);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(60);
  const [fromInput, setFromInput] = useState("00:00:00");
  const [toInput, setToInput] = useState("00:01:00");
  const [maxHeight, setMaxHeight] = useState(720);

  const [downloading, setDownloading] = useState(false);
  const [dlPct, setDlPct] = useState(0);
  const [dlMsg, setDlMsg] = useState("");
  const [dlError, setDlError] = useState("");

  const trackRef = useRef<HTMLDivElement>(null);

  const syncRange = (s: number, e: number, maxDur: number) => {
    const clampedS = Math.max(0, Math.min(s, Math.max(0, maxDur - 1)));
    const clampedE = Math.max(clampedS + 1, Math.min(e, maxDur || e));
    setStartSec(clampedS);
    setEndSec(clampedE);
    setFromInput(formatHMS(clampedS));
    setToInput(formatHMS(clampedE));
  };

  const handleProbe = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!url.trim()) return;
    setProbing(true);
    setProbeError("");
    setDlError("");
    try {
      const info = await api.probeVod(url.trim(), cookies || undefined);
      setVod(info);
      const dur = info.duration || 3600;
      const defEnd = Math.min(dur, 60);
      syncRange(0, defEnd, dur);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "Could not load VOD");
      setVod(null);
    } finally {
      setProbing(false);
    }
  };

  const startDrag = (handle: "start" | "end") => (ev: React.PointerEvent) => {
    if (!vod || !trackRef.current) return;
    ev.preventDefault();
    const rect = trackRef.current.getBoundingClientRect();
    const maxDur = vod.duration || 3600;

    const onMove = (m: PointerEvent) => {
      const ratio = Math.max(0, Math.min(1, (m.clientX - rect.left) / rect.width));
      const sec = Math.round(ratio * maxDur);
      if (handle === "start") {
        syncRange(Math.min(sec, endSec - 1), endSec, maxDur);
      } else {
        syncRange(startSec, Math.max(sec, startSec + 1), maxDur);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const applyPreset = (lenSec: number) => {
    if (!vod) return;
    syncRange(startSec, startSec + lenSec, vod.duration || 3600);
  };

  const handleDownloadSlice = async () => {
    if (!vod) return;
    setDownloading(true);
    setDlError("");
    setDlPct(5);
    setDlMsg("Starting slice download...");
    try {
      const { task_id } = await api.downloadVodRange({
        url: vod.url,
        start_sec: startSec,
        end_sec: endSec,
        title: vod.title,
        channel: vod.channel,
        platform: vod.platform,
        cookies_browser: cookies || undefined,
        max_height: maxHeight,
      });
      const clip = await pollTask<ClipMeta>(task_id, (t) => {
        setDlPct(t.pct);
        setDlMsg(t.msg);
      });
      onRefreshClips();
      onClipReady(clip);
    } catch (err) {
      setDlError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteClip = async (ev: React.MouseEvent, id: string) => {
    ev.stopPropagation();
    await api.deleteClip(id);
    onRefreshClips();
  };

  const maxDur = vod?.duration || 1;
  const leftPct = Math.min(100, (startSec / maxDur) * 100);
  const widthPct = Math.max(1, Math.min(100 - leftPct, ((endSec - startSec) / maxDur) * 100));
  const sliceDuration = Math.max(1, Math.round(endSec - startSec));

  return (
    <div className="w-full px-6 py-6 space-y-6">
      {/* Direct VOD Segment Input */}
      <div className="glass-panel rounded-lg p-5 md:p-6">
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              Download a VOD segment
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              Paste a Kick, Twitch, or YouTube URL, set your From → To timestamps, and pull only that range.
            </p>
          </div>

          <form onSubmit={handleProbe} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://kick.com/... or https://twitch.tv/videos/... or https://youtube.com/watch?v=..."
                className="w-full rounded-md border border-white/10 bg-[#0a0b0e] pl-9 pr-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-500/70 focus:outline-none transition"
              />
            </div>

            <select
              value={cookies}
              onChange={(e) => setCookies(e.target.value)}
              title="Optional browser cookies for age-gated/sub-only VODs"
              className="rounded-md border border-white/10 bg-[#0a0b0e] px-3 py-2.5 text-xs font-medium text-zinc-300 focus:border-blue-500/70 focus:outline-none"
            >
              <option value="">No Cookies</option>
              <option value="chrome">Chrome</option>
              <option value="edge">Edge</option>
              <option value="brave">Brave</option>
              <option value="firefox">Firefox</option>
            </select>

            <button
              type="submit"
              disabled={probing || !url.trim()}
              className="spring-btn inline-flex items-center justify-center gap-2 rounded-md bg-zinc-100 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-40 cursor-pointer"
            >
              {probing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading...
                </>
              ) : (
                <>
                  <Scissors className="h-3.5 w-3.5" />
                  Load VOD
                </>
              )}
            </button>
          </form>

          {probeError && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {probeError}
            </div>
          )}
        </div>
      </div>

      {/* VOD Time-Range Selector Card */}
      {vod && (
        <div className="glass-panel rounded-lg p-5 space-y-5">
          <div className="flex flex-col md:flex-row gap-5 items-start">
            {vod.thumbnail ? (
              <img
                src={vod.thumbnail}
                alt={vod.title}
                className="w-full md:w-56 aspect-video rounded-md object-cover border border-white/10 shrink-0"
              />
            ) : (
              <div className="w-full md:w-56 aspect-video rounded-md bg-[#0a0b0e] border border-white/10 flex items-center justify-center shrink-0">
                <Film className="h-7 w-7 text-zinc-600" />
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#1b1d24] border border-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-200">
                  {vod.platform}
                </span>
                <span className="text-xs font-medium text-zinc-400">{vod.channel}</span>
                <span className="text-zinc-600">•</span>
                <span className="inline-flex items-center gap-1 font-mono text-xs text-zinc-300">
                  <Clock className="h-3.5 w-3.5 text-zinc-500" />
                  Total {formatHMS(vod.duration)}
                </span>
              </div>
              <h2 className="text-base font-semibold text-white leading-snug line-clamp-2">
                {vod.title}
              </h2>
              <p className="text-xs text-zinc-400">
                Drag the handles below or enter exact <span className="font-mono text-zinc-200">HH:MM:SS</span> timestamps to download only that slice.
              </p>
            </div>
          </div>

          {/* Dual-Handle Time Range Scrubber */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
              <span>00:00:00</span>
              <span className="rounded bg-[#1b1d24] border border-white/10 px-2.5 py-0.5 text-zinc-200 font-medium">
                Selected: {formatHMS(sliceDuration)} ({sliceDuration}s)
              </span>
              <span>{formatHMS(vod.duration)}</span>
            </div>

            <div
              ref={trackRef}
              className="relative h-11 rounded-md bg-[#0a0b0e] border border-white/10 select-none overflow-visible"
            >
              {/* Subtle ruler ticks */}
              <div className="absolute inset-0 flex justify-between px-3 items-center opacity-20 pointer-events-none">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div key={i} className={`w-px ${i % 4 === 0 ? "h-5 bg-white" : "h-2.5 bg-zinc-400"}`} />
                ))}
              </div>

              {/* Selected window */}
              <div
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className="absolute top-1 bottom-1 rounded bg-blue-500/25 border border-blue-400/80"
              />

              {/* Start handle */}
              <button
                type="button"
                onPointerDown={startDrag("start")}
                style={{ left: `${leftPct}%` }}
                title="Drag Start Time"
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-8 w-2.5 rounded-sm bg-zinc-100 border border-zinc-900 cursor-ew-resize"
              />

              {/* End handle */}
              <button
                type="button"
                onPointerDown={startDrag("end")}
                style={{ left: `${leftPct + widthPct}%` }}
                title="Drag End Time"
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-8 w-2.5 rounded-sm bg-zinc-100 border border-zinc-900 cursor-ew-resize"
              />
            </div>

            {/* Exact From / To Inputs + Quick Length Presets */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 items-end">
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-1">
                  From (HH:MM:SS)
                </label>
                <input
                  type="text"
                  value={fromInput}
                  onChange={(e) => setFromInput(e.target.value)}
                  onBlur={() => syncRange(parseHMS(fromInput), endSec, vod.duration || 3600)}
                  onKeyDown={(e) => e.key === "Enter" && syncRange(parseHMS(fromInput), endSec, vod.duration || 3600)}
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-3 py-2 font-mono text-sm text-white focus:border-blue-500/70 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-1">
                  To (HH:MM:SS)
                </label>
                <input
                  type="text"
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  onBlur={() => syncRange(startSec, parseHMS(toInput), vod.duration || 3600)}
                  onKeyDown={(e) => e.key === "Enter" && syncRange(startSec, parseHMS(toInput), vod.duration || 3600)}
                  className="w-full rounded-md border border-white/10 bg-[#0a0b0e] px-3 py-2 font-mono text-sm text-white focus:border-blue-500/70 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-1">
                  Quick Length
                </label>
                <div className="flex gap-1.5">
                  {[
                    { label: "15s", s: 15 },
                    { label: "30s", s: 30 },
                    { label: "60s", s: 60 },
                    { label: "2m", s: 120 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applyPreset(p.s)}
                      className="spring-btn flex-1 rounded-md border border-white/10 bg-[#1a1c22] py-2 text-xs font-medium text-zinc-200 hover:bg-[#242730] cursor-pointer"
                    >
                      +{p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Download Slice Button & Progress */}
          <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/[0.07]">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs text-zinc-400">
                Range <span className="font-mono text-zinc-200">{formatHMS(startSec)} → {formatHMS(endSec)}</span>
              </span>
              <select
                value={maxHeight}
                onChange={(e) => setMaxHeight(parseInt(e.target.value, 10))}
                title="Lower quality saves 60-80% disk space"
                className="rounded-md border border-white/10 bg-[#0a0b0e] px-2.5 py-1.5 text-xs font-medium text-zinc-200 focus:border-blue-500/70 focus:outline-none"
              >
                <option value={1080}>1080p (Best)</option>
                <option value={720}>720p (Light • Recommended)</option>
                <option value={480}>480p (Ultra-Light)</option>
              </select>
            </div>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadSlice}
              className="spring-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-md bg-zinc-100 px-5 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50 cursor-pointer"
            >
              {downloading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {dlPct}% — {dlMsg}
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  Download Range & Open Studio
                </>
              )}
            </button>
          </div>

          {downloading && (
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                style={{ width: `${dlPct}%` }}
                className="h-full rounded-full bg-blue-500 transition-all duration-300"
              />
            </div>
          )}

          {dlError && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {dlError}
            </div>
          )}
        </div>
      )}

      {/* Recent Clips Library */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Downloaded Clips ({clips.length})
          </h3>
        </div>

        {clips.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center">
            <Film className="h-8 w-8 text-zinc-600 mx-auto mb-2.5" />
            <p className="text-sm text-zinc-400">No clips downloaded yet. Paste a VOD link above to grab your first slice.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {clips.map((c) => (
              <div
                key={c.id}
                onClick={() => onSelectClip(c)}
                className="group glass-panel rounded-lg overflow-hidden cursor-pointer hover:border-white/20 transition-colors"
              >
                <div className="relative aspect-video bg-black overflow-hidden">
                  <img
                    src={`/api/clips/${c.id}/thumb`}
                    alt={c.title}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                  <div className="absolute top-2 left-2 rounded bg-black/75 px-2 py-0.5 text-[10px] font-medium uppercase text-zinc-200 border border-white/10">
                    {c.platform}
                  </div>
                  <div className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
                    {c.duration.toFixed(1)}s
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/25">
                    <div className="rounded-full bg-white/95 p-2.5 text-zinc-950 shadow">
                      <Play className="h-4 w-4 fill-current ml-0.5" />
                    </div>
                  </div>
                </div>
                <div className="p-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{c.title}</div>
                    <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                      {formatHMS(c.vod_start)}–{formatHMS(c.vod_end)} • {formatBytes(c.size_bytes)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(ev) => handleDeleteClip(ev, c.id)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400 transition cursor-pointer"
                    title="Delete clip"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
