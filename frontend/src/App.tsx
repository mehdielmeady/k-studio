import React, { useCallback, useEffect, useState } from "react";
import { Download, Film, HardDrive, Sliders, Trash2 } from "lucide-react";
import { api } from "./api";
import { DownloadsView } from "./components/DownloadsView";
import { IngestView } from "./components/IngestView";
import { StudioEditor } from "./components/StudioEditor";
import { CaptionItem, ClipMeta, ExportItem, StorageStats, formatBytes } from "./types";

type Tab = "ingest" | "studio" | "downloads";

export default function App() {
  const [tab, setTab] = useState<Tab>("ingest");
  const [clips, setClips] = useState<ClipMeta[]>([]);
  const [exportsList, setExportsList] = useState<ExportItem[]>([]);
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [activeClip, setActiveClip] = useState<ClipMeta | null>(null);
  const [activeCaptions, setActiveCaptions] = useState<CaptionItem[]>([]);

  const refreshStorage = useCallback(async () => {
    try {
      setStorage(await api.getStorage());
    } catch {
      /* ignore */
    }
  }, []);

  const refreshClips = useCallback(async () => {
    try {
      const { clips: list } = await api.listClips();
      setClips(list);
      refreshStorage();
    } catch {
      /* ignore */
    }
  }, [refreshStorage]);

  const refreshExports = useCallback(async () => {
    try {
      const { exports: list } = await api.listExports();
      setExportsList(list);
      refreshStorage();
    } catch {
      /* ignore */
    }
  }, [refreshStorage]);

  const handleClearRaw = async () => {
    await api.clearRawClips();
    setActiveClip(null);
    if (tab === "studio") setTab("ingest");
    refreshClips();
  };

  useEffect(() => {
    refreshClips();
    refreshExports();
  }, [refreshClips, refreshExports]);

  const openInStudio = async (clip: ClipMeta) => {
    try {
      const data = await api.getClip(clip.id);
      setActiveClip(data.clip);
      setActiveCaptions(data.captions || []);
      setTab("studio");
    } catch {
      setActiveClip(clip);
      setActiveCaptions([]);
      setTab("studio");
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#0c0d10]">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#111318]">
        <div className="w-full px-4 h-12 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setTab("ingest")}
            className="flex items-center gap-2.5 group cursor-pointer focus:outline-none"
            title="K STUDIO."
          >
            <img
              src="/kstudio-logo.png"
              alt="K STUDIO."
              className="h-6 w-auto object-contain select-none transition-opacity duration-150 group-hover:opacity-85"
            />
          </button>

          {/* Center Segmented Navigation */}
          <nav className="flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#0a0b0e] p-0.5">
            {[
              { id: "ingest" as const, label: "VOD Range", icon: Film },
              { id: "studio" as const, label: "Studio Editor", icon: Sliders, disabled: false },
              {
                id: "downloads" as const,
                label: `Downloads${exportsList.length ? ` (${exportsList.length})` : ""}`,
                icon: Download,
              },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => setTab(item.id)}
                  className={`spring-btn inline-flex items-center gap-1.5 rounded-md px-3.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                    isActive
                      ? "bg-[#22252d] text-white border border-white/[0.08]"
                      : "text-zinc-400 hover:text-zinc-100 border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2">
            {storage && (
              <div
                title={`Raw slices: ${formatBytes(storage.clips_bytes)} • Exports: ${formatBytes(storage.exports_bytes)}`}
                className="inline-flex items-center gap-2 rounded-md border border-white/[0.08] bg-[#0a0b0e] px-2.5 py-1 text-[11px] font-mono text-zinc-300"
              >
                <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
                <span>{formatBytes(storage.total_bytes)}</span>
                {storage.clips_count > 0 && (
                  <button
                    type="button"
                    onClick={handleClearRaw}
                    title={`Delete ${storage.clips_count} raw slice(s) (${formatBytes(storage.clips_bytes)})`}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-sans font-medium text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear Raw
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">
        {tab === "ingest" && (
          <IngestView
            clips={clips}
            onClipReady={openInStudio}
            onSelectClip={openInStudio}
            onRefreshClips={refreshClips}
          />
        )}
        {tab === "studio" && (
          <StudioEditor
            clip={activeClip}
            initialCaptions={activeCaptions}
            onExportComplete={() => {
              refreshClips();
              refreshExports();
              setTab("downloads");
            }}
          />
        )}
        {tab === "downloads" && (
          <DownloadsView exportsList={exportsList} onRefresh={refreshExports} />
        )}
      </main>
    </div>
  );
}
