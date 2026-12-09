import json
import os
import shutil
import subprocess
import threading
import uuid
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .captions import detect_local_models, generate_captions
from .editor import list_exports, render_export, render_timeline_export
from .vod import (
    CLIPS_DIR,
    EXPORTS_DIR,
    ROOT,
    clear_raw_clips,
    download_range,
    get_storage_stats,
    list_clips,
    probe_vod,
)

app = FastAPI(title="ClipStudio API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

TASKS: dict[str, dict[str, Any]] = {}


def _run_task(fn, *args, **kwargs) -> str:
    tid = uuid.uuid4().hex[:12]
    TASKS[tid] = {"id": tid, "status": "running", "pct": 5, "msg": "Starting...", "result": None, "error": None}

    def _cb(pct: int, msg: str):
        TASKS[tid]["pct"] = pct
        TASKS[tid]["msg"] = msg

    def _worker():
        try:
            res = fn(*args, progress_cb=_cb, **kwargs)
            TASKS[tid].update({"status": "done", "pct": 100, "result": res})
        except Exception as e:
            TASKS[tid].update({"status": "error", "error": str(e), "msg": str(e)})

    threading.Thread(target=_worker, daemon=True).start()
    return tid


class ProbeReq(BaseModel):
    url: str
    cookies_browser: Optional[str] = None


class DownloadReq(BaseModel):
    url: str
    start_sec: float
    end_sec: float
    title: str = ""
    channel: str = ""
    platform: str = "web"
    cookies_browser: Optional[str] = None
    max_height: int = 1080


class CaptionGenReq(BaseModel):
    model_id: str = "base"
    language: Optional[str] = "auto"
    ollama_model: Optional[str] = None


class ExportReq(BaseModel):
    settings: dict[str, Any]


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/tasks/{task_id}")
def get_task(task_id: str):
    t = TASKS.get(task_id)
    if not t:
        raise HTTPException(404, "Task not found")
    return t


@app.post("/api/vod/probe")
def api_probe_vod(req: ProbeReq):
    try:
        return probe_vod(req.url.strip(), cookies_browser=req.cookies_browser or None)
    except Exception as e:
        raise HTTPException(400, str(e))


@app.post("/api/vod/download")
def api_download_vod(req: DownloadReq):
    tid = _run_task(
        download_range,
        req.url.strip(),
        req.start_sec,
        req.end_sec,
        title=req.title,
        channel=req.channel,
        platform=req.platform,
        cookies_browser=req.cookies_browser or None,
        max_height=req.max_height,
    )
    return {"task_id": tid}


@app.get("/api/storage")
def api_storage():
    return get_storage_stats()


@app.post("/api/storage/clear-clips")
def api_clear_clips():
    return clear_raw_clips()


@app.get("/api/clips")
def api_list_clips():
    return {"clips": list_clips()}


@app.get("/api/clips/{clip_id}")
def api_get_clip(clip_id: str):
    cdir = CLIPS_DIR / clip_id
    meta_f = cdir / "clip.json"
    if not meta_f.exists():
        raise HTTPException(404, "Clip not found")
    meta = json.loads(meta_f.read_text(encoding="utf-8"))
    caps_f = cdir / "captions.json"
    caps = json.loads(caps_f.read_text(encoding="utf-8")) if caps_f.exists() else []
    return {"clip": meta, "captions": caps}


@app.delete("/api/clips/{clip_id}")
def api_delete_clip(clip_id: str):
    cdir = CLIPS_DIR / clip_id
    if cdir.exists() and cdir.parent == CLIPS_DIR:
        shutil.rmtree(cdir, ignore_errors=True)
    return {"ok": True}


@app.get("/api/clips/{clip_id}/video")
def api_clip_video(clip_id: str):
    f = CLIPS_DIR / clip_id / "source.mp4"
    if not f.exists():
        raise HTTPException(404, "Video not found")
    return FileResponse(f, media_type="video/mp4")


@app.get("/api/clips/{clip_id}/thumb")
def api_clip_thumb(clip_id: str):
    f = CLIPS_DIR / clip_id / "thumb.jpg"
    if not f.exists():
        raise HTTPException(404, "Thumbnail not found")
    return FileResponse(f, media_type="image/jpeg")


@app.post("/api/media/upload")
async def api_upload_media(request: Request):
    """Persist an imported local video/audio file into workspace/clips so native FFmpeg can merge/export it."""
    data = await request.body()
    if not data:
        raise HTTPException(400, "Empty file body")
    mid = f"media_{uuid.uuid4().hex[:10]}"
    cdir = CLIPS_DIR / mid
    cdir.mkdir(parents=True, exist_ok=True)
    out_f = cdir / "source.mp4"
    out_f.write_bytes(data)
    return {"id": mid, "url": f"/api/clips/{mid}/video", "size_bytes": len(data)}


def _probe_video_info(path: Path) -> tuple[int, int, bool, float]:
    """Return (width, height, has_audio, duration) via ffprobe."""
    w, h, has_audio, dur = 1280, 720, False, 0.0
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,width,height:format=duration",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        info = json.loads(res.stdout or "{}")
        for st in info.get("streams", []):
            if st.get("codec_type") == "video" and st.get("width") and st.get("height"):
                w, h = int(st["width"]), int(st["height"])
            elif st.get("codec_type") == "audio":
                has_audio = True
        if info.get("format", {}).get("duration"):
            dur = float(info["format"]["duration"])
    except Exception:
        pass
    return w, h, has_audio, dur


@app.post("/api/clips/merge")
def api_merge_clips(payload: dict[str, Any]):
    """Merge 2+ video segments (even from completely different MP4 files) into ONE seamless MP4 clip."""
    segments = payload.get("segments") or []
    if len(segments) < 2:
        raise HTTPException(400, "At least 2 segments are required to merge")

    resolved: list[tuple[Path, float, float, float, bool]] = []
    target_w, target_h = 0, 0
    for seg in segments:
        src_url = str(seg.get("sourceUrl") or "")
        if "/api/clips/" not in src_url:
            raise HTTPException(400, f"Unsupported clip URL for merge: {src_url}")
        cid = src_url.split("/api/clips/")[1].split("/")[0]
        src_path = CLIPS_DIR / cid / "source.mp4"
        if not src_path.exists():
            raise HTTPException(404, f"Source video not found for clip {cid}")
        w, h, has_audio, _ = _probe_video_info(src_path)
        if target_w == 0:
            target_w = w - (w % 2)
            target_h = h - (h % 2)
        s_start = max(0.0, float(seg.get("sourceStart", 0.0)))
        s_end = max(s_start + 0.1, float(seg.get("sourceEnd", s_start + 5.0)))
        speed = max(0.25, min(4.0, float(seg.get("speed", 1.0))))
        resolved.append((src_path, s_start, s_end, speed, has_audio))

    target_w = max(320, target_w or 1280)
    target_h = max(240, target_h or 720)

    merged_id = f"merged_{uuid.uuid4().hex[:10]}"
    out_dir = CLIPS_DIR / merged_id
    out_dir.mkdir(parents=True, exist_ok=True)
    out_mp4 = out_dir / "source.mp4"

    cmd = ["ffmpeg", "-y"]
    for src_path, s_start, s_end, _, _ in resolved:
        cmd += ["-ss", f"{s_start:.3f}", "-to", f"{s_end:.3f}", "-i", str(src_path)]

    filter_parts: list[str] = []
    concat_inputs = ""
    for i, (_, s_start, s_end, speed, has_audio) in enumerate(resolved):
        seg_dur = max(0.1, (s_end - s_start) / speed)
        v_speed = f",setpts=PTS/{speed:.3f}" if abs(speed - 1.0) > 0.01 else ""
        filter_parts.append(
            f"[{i}:v]scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p{v_speed}[v{i}]"
        )
        if has_audio:
            a_speed = f",atempo={speed:.3f}" if abs(speed - 1.0) > 0.01 else ""
            filter_parts.append(
                f"[{i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo{a_speed}[a{i}]"
            )
        else:
            filter_parts.append(
                f"anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:{seg_dur:.3f}[a{i}]"
            )
        concat_inputs += f"[v{i}][a{i}]"

    filter_parts.append(f"{concat_inputs}concat=n={len(resolved)}:v=1:a=1[outv][outa]")
    cmd += [
        "-filter_complex",
        ";".join(filter_parts),
        "-map",
        "[outv]",
        "-map",
        "[outa]",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        str(out_mp4),
    ]

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if proc.returncode != 0 or not out_mp4.exists():
        shutil.rmtree(out_dir, ignore_errors=True)
        raise HTTPException(500, f"FFmpeg merge failed: {(proc.stderr or '')[-300:]}")

    _, _, _, final_dur = _probe_video_info(out_mp4)
    return {
        "id": merged_id,
        "url": f"/api/clips/{merged_id}/video",
        "duration": round(final_dur, 2),
    }


@app.get("/api/models")
def api_models():
    return detect_local_models()


@app.post("/api/clips/{clip_id}/captions/generate")
def api_gen_captions(clip_id: str, req: CaptionGenReq):
    tid = _run_task(
        generate_captions,
        clip_id,
        model_id=req.model_id,
        language=req.language,
        ollama_model=req.ollama_model or None,
    )
    return {"task_id": tid}


@app.put("/api/clips/{clip_id}/captions")
def api_save_captions(clip_id: str, payload: dict[str, Any]):
    cdir = CLIPS_DIR / clip_id
    if not cdir.exists():
        raise HTTPException(404, "Clip not found")
    caps = payload.get("captions", [])
    (cdir / "captions.json").write_text(json.dumps(caps, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"ok": True, "count": len(caps)}


@app.post("/api/clips/{clip_id}/export")
def api_export_clip(clip_id: str, req: ExportReq):
    tid = _run_task(render_export, clip_id, req.settings)
    return {"task_id": tid}


@app.post("/api/clips/{clip_id}/export-timeline")
def api_export_timeline(clip_id: str, payload: dict[str, Any]):
    tid = _run_task(render_timeline_export, clip_id, payload)
    return {"task_id": tid}


@app.get("/api/clips/{clip_id}/project")
def api_get_project(clip_id: str):
    f = CLIPS_DIR / clip_id / "project.json"
    if not f.exists():
        return {"project": None}
    return {"project": json.loads(f.read_text(encoding="utf-8"))}


@app.put("/api/clips/{clip_id}/project")
def api_save_project(clip_id: str, payload: dict[str, Any]):
    cdir = CLIPS_DIR / clip_id
    if not cdir.exists():
        raise HTTPException(404, "Clip not found")
    (cdir / "project.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return {"ok": True}


@app.get("/api/exports")
def api_list_exports():
    return {"exports": list_exports()}


@app.get("/api/exports/{export_id}/video")
def api_export_video(export_id: str):
    f = EXPORTS_DIR / f"{export_id}.mp4"
    if not f.exists():
        raise HTTPException(404, "Export not found")
    return FileResponse(f, media_type="video/mp4")


@app.get("/api/exports/{export_id}/download")
def api_export_download(export_id: str):
    f = EXPORTS_DIR / f"{export_id}.mp4"
    if not f.exists():
        raise HTTPException(404, "Export not found")
    return FileResponse(f, media_type="video/mp4", filename=f"{export_id}.mp4")


@app.get("/api/exports/{export_id}/srt")
def api_export_srt(export_id: str):
    f = EXPORTS_DIR / f"{export_id}.srt"
    if not f.exists():
        raise HTTPException(404, "SRT not found")
    return FileResponse(f, media_type="text/plain", filename=f"{export_id}.srt")


@app.get("/api/exports/{export_id}/thumb")
def api_export_thumb(export_id: str):
    f = EXPORTS_DIR / f"{export_id}.jpg"
    if not f.exists():
        raise HTTPException(404, "Thumbnail not found")
    return FileResponse(f, media_type="image/jpeg")


@app.post("/api/exports/{export_id}/reveal")
def api_export_reveal(export_id: str):
    f = EXPORTS_DIR / f"{export_id}.mp4"
    if not f.exists():
        raise HTTPException(404, "Export not found")
    if os.name == "nt":
        subprocess.Popen(["explorer", "/select,", str(f.resolve())])
    return {"ok": True}


@app.delete("/api/exports/{export_id}")
def api_delete_export(export_id: str):
    for ext in ("mp4", "srt", "jpg", "json", "ass"):
        (EXPORTS_DIR / f"{export_id}.{ext}").unlink(missing_ok=True)
    return {"ok": True}


# Serve built React frontend if present
DIST = ROOT / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(DIST), html=True), name="static")
