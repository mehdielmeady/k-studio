# K STUDIO.

Local VOD clipper and multi-track video editor built with FastAPI, React, Tailwind CSS, and native FFmpeg.

Paste a Kick, Twitch, or YouTube VOD link, download only the exact timestamps you want, edit on a 6-track timeline, and export MP4 files locally at full native speed.

## What It Does

- Pulls only the `From -> To` timestamp range you pick from Kick, Twitch, and YouTube VODs using `yt-dlp` and FFmpeg stream copy (`-c copy`), with 1080p, 720p, and 480p options.
- Edits across 6 tracks (`TXT`, `V3`, `V2`, `V1`, `A1`, `A2`) with per-track lock, hide, mute, and solo toggles, waveforms, select/blade tools, split, split all, top/tail trim (`Q`/`W`), ripple delete, magnetic snap, markers (`M`), and In/Out loop ranges (`I`/`O`).
- Supports multi-clip selection (`Ctrl`/`Shift` + click or click any track header to select the whole track) for group dragging, batch deletion, and merging. Merging different `.mp4` files concatenates them into one clip with local FFmpeg.
- Includes a 9:16 streamer split-screen layout (`Layout -> 9:16 Streamer Top + Content` or bottom cam) with webcam corner presets, draggable blue `CAM` and green `CONTENT` crop boxes over the 16:9 source, an adjustable split ratio slider, and an optional seam tag.
- Renders the full timeline natively with local FFmpeg matching your preview aspect ratio, zoom, X/Y offset, crop, rotation, flip, color adjustments, speed, reverse, pasted screenshots, text overlays, split-screen, and captions. Small clips can also export in-browser with `FFmpeg.wasm`.
- Transcribes captions offline with `faster-whisper` and exports SRT files or burns ASS subtitles directly into the video.
- Pastes clipboard screenshots or images onto the timeline with `Ctrl+V`, auto-saves edits per clip, and exports/imports project `.json` backups.

## Requirements

- Python 3.10 or newer
- Node.js 18 or newer
- `ffmpeg` and `ffprobe` available on your system `PATH`

## Quick Start

### 1. Clone the repo

```bash
git clone https://github.com/madirealmadridd-max/k-studio.git
cd k-studio
```

### 2. Set up the Python backend

Windows (PowerShell):

```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
```

macOS / Linux:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

### 3. Build the frontend

```bash
cd frontend
npm install
npm run build
cd ..
```

### 4. Start K STUDIO.

Windows:

```powershell
.\start.ps1
```

macOS / Linux:

```bash
chmod +x start.sh
./start.sh
```

Open `http://localhost:8899` in your browser.

## Plugging In Your AI Agent

K STUDIO. ships with an [`AGENTS.md`](./AGENTS.md) file at the repo root so coding agents (Antigravity, Claude Code, Cursor, Codex, Windsurf) can understand the codebase, add features, or drive the editor through its local HTTP API.

### Extending the editor with an agent

Open the cloned repo in your agent tool of choice. Most agents read `AGENTS.md` automatically. If yours uses a different filename, point it to `AGENTS.md` in your first prompt, for example:

```text
Read AGENTS.md first. Add a 1:1 square preset to the split-screen layout and verify with tsc, vite build, and a 2-second test export.
```

### Automating clips through the local API

While K STUDIO. is running on `http://127.0.0.1:8899`, any agent or script can probe VODs, download slices, run Whisper, merge clips, or render timelines over HTTP:

```bash
# 1. Probe a VOD
curl -X POST http://127.0.0.1:8899/api/vod/probe \
  -H "Content-Type: application/json" \
  -d '{"url": "https://kick.com/..."}'

# 2. Download a 45-second slice (returns a task_id)
curl -X POST http://127.0.0.1:8899/api/vod/download \
  -H "Content-Type: application/json" \
  -d '{"url": "https://kick.com/...", "start_sec": 120, "end_sec": 165, "title": "Highlight", "channel": "streamer", "platform": "kick", "max_height": 720}'

# 3. Poll task status until status == "done"
curl http://127.0.0.1:8899/api/tasks/<task_id>
```

Full endpoint list and file map are in [`AGENTS.md`](./AGENTS.md).

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / pause |
| `V` / `C` | Select / blade tool |
| `S` / `Ctrl+B` | Split clip at playhead |
| `Ctrl+Shift+B` | Split all unlocked tracks |
| `Q` / `W` | Trim left / right of playhead |
| `Delete` / `Shift+Delete` | Delete / ripple delete selected clip(s) |
| `Ctrl+Click` / `Shift+Click` | Toggle multi-clip selection |
| `Ctrl+A` / `Esc` | Select all unlocked clips / clear selection |
| `Ctrl+V` | Paste screenshot, image, or copied clip |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo |
| `M` / `N` | Add marker / toggle magnetic snap |
| `I` / `O` | Set In / Out loop range |
| `J` / `K` / `L` | Back 5s / pause / forward 5s |
| `Left` / `Right` | Step 1 frame (`Shift` for 1s) |
| `Ctrl+Scroll` | Zoom timeline |

## Deploying the Frontend to Vercel

`frontend/vercel.json` is preconfigured with Vite build settings and `COOP`/`COEP` headers for `FFmpeg.wasm`:

```bash
cd frontend
npx vercel deploy --prod
```

Vercel runs the frontend only. Local file uploads, timeline editing, split-screen preview, project save/import, and in-browser `FFmpeg.wasm` export work on Vercel without a backend. VOD range downloads, native FFmpeg export/merge, and local Whisper captions require the Python backend running locally or on a VPS.

## License

MIT — see [`LICENSE`](./LICENSE).
