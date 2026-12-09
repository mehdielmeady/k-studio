import type {
  CaptionItem,
  ClipMeta,
  EditSettings,
  ExportItem,
  LocalModels,
  StorageStats,
  TaskStatus,
  VodInfo,
} from "./types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      if (j.detail) msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  probeVod: (url: string, cookies_browser?: string) =>
    req<VodInfo>("/api/vod/probe", {
      method: "POST",
      body: JSON.stringify({ url, cookies_browser: cookies_browser || null }),
    }),

  downloadVodRange: (payload: {
    url: string;
    start_sec: number;
    end_sec: number;
    title: string;
    channel: string;
    platform: string;
    cookies_browser?: string;
    max_height?: number;
  }) =>
    req<{ task_id: string }>("/api/vod/download", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getStorage: () => req<StorageStats>("/api/storage"),
  clearRawClips: () => req<{ removed: number; freed_bytes: number }>("/api/storage/clear-clips", { method: "POST" }),

  getTask: <T = unknown>(taskId: string) => req<TaskStatus<T>>(`/api/tasks/${taskId}`),

  listClips: () => req<{ clips: ClipMeta[] }>("/api/clips"),
  getClip: (clipId: string) => req<{ clip: ClipMeta; captions: CaptionItem[] }>(`/api/clips/${clipId}`),
  deleteClip: (clipId: string) => req<{ ok: boolean }>(`/api/clips/${clipId}`, { method: "DELETE" }),

  getModels: () => req<LocalModels>("/api/models"),

  generateCaptions: (clipId: string, model_id: string, language: string, ollama_model?: string) =>
    req<{ task_id: string }>(`/api/clips/${clipId}/captions/generate`, {
      method: "POST",
      body: JSON.stringify({ model_id, language, ollama_model: ollama_model || null }),
    }),

  saveCaptions: (clipId: string, captions: CaptionItem[]) =>
    req<{ ok: boolean; count: number }>(`/api/clips/${clipId}/captions`, {
      method: "PUT",
      body: JSON.stringify({ captions }),
    }),

  exportClip: (clipId: string, settings: EditSettings) =>
    req<{ task_id: string }>(`/api/clips/${clipId}/export`, {
      method: "POST",
      body: JSON.stringify({ settings }),
    }),

  exportTimeline: (clipId: string, payload: Record<string, unknown>) =>
    req<{ task_id: string }>(`/api/clips/${clipId}/export-timeline`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getProject: (clipId: string) => req<{ project: Record<string, unknown> | null }>(`/api/clips/${clipId}/project`),
  saveProject: (clipId: string, payload: Record<string, unknown>) =>
    req<{ ok: boolean }>(`/api/clips/${clipId}/project`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  listExports: () => req<{ exports: ExportItem[] }>("/api/exports"),
  revealExport: (exportId: string) =>
    req<{ ok: boolean }>(`/api/exports/${exportId}/reveal`, { method: "POST" }),
  deleteExport: (exportId: string) =>
    req<{ ok: boolean }>(`/api/exports/${exportId}`, { method: "DELETE" }),

  uploadMediaBlob: async (blobUrl: string): Promise<{ id: string; url: string }> => {
    const resp = await fetch(blobUrl);
    const blob = await resp.blob();
    const res = await fetch("/api/media/upload", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: blob,
    });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    return res.json();
  },

  mergeClips: (segments: Array<{ sourceUrl: string; sourceStart: number; sourceEnd: number; speed: number }>) =>
    req<{ id: string; url: string; duration: number }>("/api/clips/merge", {
      method: "POST",
      body: JSON.stringify({ segments }),
    }),
};

export async function pollTask<T>(
  taskId: string,
  onProgress: (t: TaskStatus<T>) => void,
  intervalMs = 500
): Promise<T> {
  while (true) {
    const st = await api.getTask<T>(taskId);
    onProgress(st);
    if (st.status === "done") return st.result as T;
    if (st.status === "error") throw new Error(st.error || st.msg || "Task failed");
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
