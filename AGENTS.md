# AGENTS.md — K STUDIO.

Instructions for coding agents (Antigravity, Claude Code, Cursor, Codex, Windsurf) working on or automating K STUDIO.

## Architecture

K STUDIO. is a local-first VOD clipper and multi-track video editor.

- `backend/main.py`: FastAPI server on `127.0.0.1:8899`. Serves REST endpoints under `/api/*` and mounts the built React app from `frontend/dist/`.
- `backend/vod.py`: VOD metadata probing (`yt-dlp`) and direct HLS range downloading (`ffmpeg -c copy`) with live progress polling.
- `backend/editor.py`: Native FFmpeg rendering for single clips (`render_export`) and full multi-track timelines (`render_timeline_export`), including 9:16 split-screen (`vstack`), per-clip transforms (`scale`, `x`, `y`, `crop`, `rotation`, `flip`, `color`, `speed`, `reverse`), overlays, and burned captions.
- `backend/captions.py`: Local `faster-whisper` transcription, optional Ollama transcript cleanup, and SRT/ASS generation.
- `frontend/src/types/editorTypes.ts`: All timeline data models (`TimelineClip`, `TrackIndex`, `SplitScreenConfig`, keyframes, effects, transitions, markers).
- `frontend/src/components/StudioEditor.tsx`: Top-level editor state, undo/redo, keyboard shortcuts, clipboard image paste, auto-save, project JSON save/import, and export orchestration.
- `frontend/src/components/CapCutTimeline.tsx`: 6-track timeline (`TXT`, `V3`, `V2`, `V1`, `A1`, `A2`), multi-select, room-click selection, group drag, razor/split, ripple delete, and merge.
- `frontend/src/components/CropAndTextCanvas.tsx`: Preloaded multi-source video pool, live 9:16 split-screen preview, draggable cam/content crop boxes, and transport bar.
- `frontend/src/components/MediaBinPanel.tsx`: Local media import, stickers/shapes, mic voiceover recorder, and layout templates.
- `frontend/src/components/PropertiesPanel.tsx`: 7-tab clip inspector (Move, Speed, Crop, Color, FX, Text, Audio).

## Build and Verification Commands

Run these after making changes:

```bash
# Backend syntax check
.venv/bin/python -m py_compile backend/main.py backend/editor.py backend/vod.py backend/captions.py

# Frontend typecheck and production build
cd frontend
npx tsc --noEmit
npm run build
```

On Windows PowerShell, use `.venv\Scripts\python.exe`, `npx.cmd`, and `npm.cmd`.

Because FastAPI serves `frontend/dist/` directly from disk, frontend-only rebuilds take effect on browser hard-refresh (`Ctrl+Shift+R`). Backend Python edits require restarting `uvicorn`.

## Controlling K STUDIO. via HTTP API

Agents can drive K STUDIO. headlessly while `uvicorn` is running on `http://127.0.0.1:8899`:

- `POST /api/vod/probe` — `{ "url": "...", "cookies_browser": null }`
- `POST /api/vod/download` — `{ "url": "...", "start_sec": 60, "end_sec": 120, "title": "...", "channel": "...", "platform": "kick", "max_height": 720 }` → returns `{ "task_id": "..." }`
- `GET /api/tasks/{task_id}` — poll progress (`pct`, `status`, `result`, `error`)
- `GET /api/clips` — list downloaded clips
- `POST /api/clips/{clip_id}/captions/generate` — `{ "model_id": "base", "language": "auto" }`
- `POST /api/media/upload` — raw binary body, stores imported video under `workspace/clips/`
- `POST /api/clips/merge` — `{ "segments": [{ "sourceUrl": "/api/clips/.../video", "sourceStart": 0, "sourceEnd": 10, "speed": 1.0 }] }`
- `POST /api/clips/{clip_id}/export-timeline` — render full multi-track timeline JSON to MP4
- `GET/PUT /api/clips/{clip_id}/project` — load or save project state JSON
- `GET /api/exports` — list finished MP4 renders

## Conventions

- Keep `workspace/` out of git; it holds user clips, exports, and local project saves.
- Do not break existing keyboard shortcuts or timeline project JSON compatibility when adding fields to `TimelineClip` or `SplitScreenConfig`. Always provide defaults when restoring saved projects.
- Test new FFmpeg filter graphs against a real 2-second clip before marking export changes done.
