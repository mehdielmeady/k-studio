import React, { useState } from "react";
import { Download, FileText, FolderOpen, Play, Trash2, Video } from "lucide-react";
import { api } from "../api";
import { ExportItem, formatBytes } from "../types";

interface Props {
  exportsList: ExportItem[];
  onRefresh: () => void;
}

export const DownloadsView: React.FC<Props> = ({ exportsList, onRefresh }) => {
  const [preview, setPreview] = useState<ExportItem | null>(null);

  const handleDelete = async (id: string) => {
    await api.deleteExport(id);
    if (preview?.id === id) setPreview(null);
    onRefresh();
  };

  return (
    <div className="w-full px-6 py-7 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Downloads & Exports</h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Your finished renders—download MP4 or SRT subtitles, preview inline, or open directly in Explorer.
          </p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-xs text-zinc-300">
          {exportsList.length} {exportsList.length === 1 ? "file" : "files"}
        </span>
      </div>

      {exportsList.length === 0 ? (
        <div className="glass-panel rounded-3xl p-14 text-center space-y-3">
          <Video className="h-10 w-10 text-zinc-600 mx-auto" />
          <p className="text-sm text-zinc-300 font-medium">No exported videos yet</p>
          <p className="text-xs text-zinc-500">
            Finish editing a clip in Studio and click <strong>Export Video</strong>—it will appear right here ready to download.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {exportsList.map((item) => (
            <div key={item.id} className="glass-panel rounded-lg overflow-hidden flex flex-col">
              <div
                onClick={() => setPreview(item)}
                className="relative aspect-video bg-black cursor-pointer group overflow-hidden"
              >
                <img
                  src={`/api/exports/${item.id}/thumb`}
                  alt={item.title}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <div className="absolute top-2 left-2 flex gap-1.5">
                  <span className="rounded bg-black/80 border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                    {item.aspect}
                  </span>
                  <span className="rounded bg-[#1b1d24]/95 border border-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                    {item.quality} • {item.fps}fps
                  </span>
                </div>
                <div className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[11px] text-white">
                  {item.duration.toFixed(1)}s
                </div>
                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/25">
                  <div className="rounded-full bg-white/95 p-2.5 text-zinc-950 shadow">
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  </div>
                </div>
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white truncate">{item.title}</div>
                  <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                    {formatBytes(item.size_bytes)} • {item.created_at}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <a
                    href={`/api/exports/${item.id}/download`}
                    download
                    className="spring-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-zinc-100 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    MP4
                  </a>
                  {item.has_srt && (
                    <a
                      href={`/api/exports/${item.id}/srt`}
                      download
                      title="Download SRT subtitles"
                      className="spring-btn inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#1a1c22] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[#242730]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      SRT
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => api.revealExport(item.id)}
                    title="Show in Explorer"
                    className="spring-btn rounded-md border border-white/10 bg-[#1a1c22] p-1.5 text-zinc-300 hover:bg-[#242730] cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    title="Delete export"
                    className="spring-btn rounded-md border border-white/10 bg-[#1a1c22] p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inline Video Preview Modal */}
      {preview && (
        <div
          onClick={() => setPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel rounded-3xl p-4 max-w-2xl w-full space-y-3"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-sm font-semibold text-white truncate">{preview.title}</span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <video
              src={`/api/exports/${preview.id}/video`}
              controls
              autoPlay
              className="w-full max-h-[72vh] rounded-2xl bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
