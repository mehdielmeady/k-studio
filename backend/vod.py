import json
import os
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Callable, Optional

ROOT = Path(__file__).resolve().parents[1]
WORKSPACE = ROOT / "workspace"
CLIPS_DIR = WORKSPACE / "clips"
EXPORTS_DIR = WORKSPACE / "exports"
CLIPS_DIR.mkdir(parents=True, exist_ok=True)
EXPORTS_DIR.mkdir(parents=True, exist_ok=True)


def _bin(name: str) -> str:
    """Resolve executables including venv Scripts and updated Windows User/Machine PATH."""
    venv_bin = ROOT / ".venv" / "Scripts" / f"{name}.exe"
    if venv_bin.exists():
        return str(venv_bin)
    found = shutil.which(name)
    if found:
        return found
    # Refresh PATH from Windows registry if needed
    if os.name == "nt":
        try:
            import winreg
            paths = []
            for root_key, sub in ((winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
                                  (winreg.HKEY_CURRENT_USER, r"Environment")):
                with winreg.OpenKey(root_key, sub) as k:
                    val, _ = winreg.QueryValueEx(k, "Path")
                    paths.append(val)
            merged = ";".join(paths)
            os.environ["PATH"] = merged + ";" + os.environ.get("PATH", "")
            found = shutil.which(name)
            if found:
                return found
        except Exception:
            pass
    return name


def detect_platform(url: str) -> str:
    u = url.lower()
    if "twitch.tv" in u:
        return "twitch"
    if "kick.com" in u:
        return "kick"
    if "youtube.com" in u or "youtu.be" in u:
        return "youtube"
    return "web"


def fmt_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:05.2f}"
    return f"{m:02d}:{s:05.2f}"


def fmt_hms(sec: float) -> str:
    sec = max(0, int(round(float(sec))))
    h = sec // 3600
    m = (sec % 3600) // 60
    s = sec % 60
    return f"{h:02d}:{m:02d}:{s:02d}"


def probe_vod(url: str, cookies_browser: Optional[str] = None) -> dict:
    """Fetch VOD metadata (title, duration, thumbnail, channel) without downloading video."""
    cmd = [_bin("yt-dlp"), "-J", "--no-warnings", "--skip-download", "--no-playlist", url]
    if cookies_browser:
        cmd[1:1] = ["--cookies-from-browser", cookies_browser]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    if p.returncode != 0:
        err = (p.stderr or p.stdout or "Failed to read VOD URL").strip()
        raise RuntimeError(err.splitlines()[-1] if err else "Failed to read VOD URL")
    data = json.loads(p.stdout)
    duration = float(data.get("duration") or 0)
    thumb = data.get("thumbnail") or ""
    if not thumb and data.get("thumbnails"):
        thumb = data["thumbnails"][-1].get("url") or ""
    return {
        "url": url,
        "id": str(data.get("id") or uuid.uuid4().hex[:8]),
        "platform": detect_platform(url),
        "title": data.get("title") or "Untitled Stream",
        "channel": data.get("channel") or data.get("uploader") or "Unknown",
        "duration": duration,
        "thumbnail": thumb,
        "is_live": bool(data.get("is_live")),
        "upload_date": data.get("upload_date") or "",
    }


def probe_media(path: Path) -> dict:
    cmd = [
        _bin("ffprobe"), "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate:format=duration",
        "-of", "json", str(path),
    ]
    p = subprocess.run(cmd, capture_output=True, text=True, check=True)
    j = json.loads(p.stdout)
    st = (j.get("streams") or [{}])[0]
    dur = float((j.get("format") or {}).get("duration") or 0)
    fps_raw = st.get("r_frame_rate") or "30/1"
    if "/" in fps_raw:
        num, den = fps_raw.split("/", 1)
        fps = round(float(num) / max(1.0, float(den)), 2)
    else:
        fps = round(float(fps_raw), 2)
    return {
        "width": int(st.get("width") or 1920),
        "height": int(st.get("height") or 1080),
        "fps": fps,
        "duration": round(dur, 3),
    }


def download_range(
    url: str,
    start_sec: float,
    end_sec: float,
    title: str = "",
    channel: str = "",
    platform: str = "web",
    cookies_browser: Optional[str] = None,
    max_height: int = 1080,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> dict:
    """Download ONLY the selected [start_sec, end_sec] time range from the VOD."""
    start_sec = max(0.0, float(start_sec))
    end_sec = max(start_sec + 1.0, float(end_sec))
    max_height = max(360, min(1080, int(max_height or 1080)))
    clip_id = f"clip-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    cdir = CLIPS_DIR / clip_id
    cdir.mkdir(parents=True, exist_ok=True)

    def _prog(pct: int, msg: str):
        if progress_cb:
            progress_cb(pct, msg)

    _prog(5, f"Resolving {max_height}p stream for {fmt_hms(start_sec)} -> {fmt_hms(end_sec)}...")

    slice_dur = max(1.0, end_sec - start_sec)
    src_mp4 = cdir / "source.mp4"

    # Fast path: resolve direct stream URL(s) via yt-dlp -g and stream-copy with ffmpeg + real-time progress!
    # This avoids re-encoding (10x-30x faster on Kick/Twitch HLS VODs) and streams smooth 1% progress updates.
    fmt_spec = f"bv*[height<={max_height}][ext=mp4]+ba[ext=m4a]/bv*[height<={max_height}]+ba/b[height<={max_height}]/best"
    g_cmd = [_bin("yt-dlp"), "--no-warnings", "--no-playlist", "-f", fmt_spec, "-g", url]
    if cookies_browser:
        g_cmd[1:1] = ["--cookies-from-browser", cookies_browser]
    gp = subprocess.run(g_cmd, capture_output=True, text=True, timeout=45)
    stream_urls = [line.strip() for line in (gp.stdout or "").splitlines() if line.strip().startswith("http")]

    used_fast_ffmpeg = False
    if gp.returncode == 0 and 1 <= len(stream_urls) <= 2:
        _prog(10, f"Fast-fetching {fmt_hms(start_sec)} -> {fmt_hms(end_sec)} (0:00 / {fmt_hms(slice_dur)})")
        ff_cmd = [_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error"]
        for su in stream_urls:
            ff_cmd += [
                "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5",
                "-ss", f"{start_sec:.2f}", "-t", f"{slice_dur:.2f}",
                "-i", su,
            ]
        if len(stream_urls) == 2:
            ff_cmd += ["-map", "0:v:0", "-map", "1:a:0?"]
        ff_cmd += [
            "-c:v", "copy", "-c:a", "copy",
            "-bsf:a", "aac_adtstoasc",
            "-movflags", "+faststart",
            "-progress", "pipe:1",
            "-nostats",
            str(src_mp4),
        ]
        # Only use aac_adtstoasc for HLS/m3u8 inputs
        if not any(".m3u8" in u for u in stream_urls):
            ff_cmd = [x for x in ff_cmd if x not in ("-bsf:a", "aac_adtstoasc")]

        proc = subprocess.Popen(ff_cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        time_re = re.compile(r"out_time_us=(\d+)")
        speed_re = re.compile(r"speed=\s*([\d.]+x)")
        last_speed = ""
        if proc.stdout:
            for line in proc.stdout:
                sm = speed_re.search(line)
                if sm:
                    last_speed = sm.group(1)
                tm = time_re.search(line)
                if tm:
                    cur = int(tm.group(1)) / 1_000_000.0
                    pct = min(90, max(10, int(10 + 80 * (cur / slice_dur))))
                    spd = f" • {last_speed}" if last_speed else ""
                    _prog(pct, f"Downloading {fmt_hms(cur)} / {fmt_hms(slice_dur)}{spd}")
        proc.wait()
        if proc.returncode == 0 and src_mp4.exists() and src_mp4.stat().st_size > 10_000:
            used_fast_ffmpeg = True
        else:
            src_mp4.unlink(missing_ok=True)

    if not used_fast_ffmpeg:
        _prog(12, f"Downloading range {fmt_hms(start_sec)} -> {fmt_hms(end_sec)}...")
        section = f"*{start_sec:.2f}-{end_sec:.2f}"
        out_tpl = str(cdir / "raw.%(ext)s")
        cmd = [
            _bin("yt-dlp"),
            "--no-warnings",
            "--no-playlist",
            "--newline",
            "--download-sections", section,
            "-f", fmt_spec,
            "--merge-output-format", "mp4",
            "-o", out_tpl,
            url,
        ]
        if cookies_browser:
            cmd[1:1] = ["--cookies-from-browser", cookies_browser]

        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        pct_re = re.compile(r"(\d+(?:\.\d+)?)%")
        hms_re = re.compile(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)")
        last_err = ""
        if proc.stdout:
            for line in proc.stdout:
                s = line.strip()
                if s:
                    last_err = s
                hm = hms_re.search(s)
                if hm:
                    cur = int(hm.group(1)) * 3600 + int(hm.group(2)) * 60 + float(hm.group(3))
                    pct = min(85, max(12, int(12 + 73 * (cur / slice_dur))))
                    _prog(pct, f"Downloading {fmt_hms(cur)} / {fmt_hms(slice_dur)}")
                else:
                    pm = pct_re.search(s)
                    if pm:
                        val = float(pm.group(1))
                        pct = min(85, max(12, int(12 + 0.73 * val)))
                        _prog(pct, f"Downloading slice... {val:.0f}%")
        proc.wait()
        if proc.returncode != 0:
            shutil.rmtree(cdir, ignore_errors=True)
            raise RuntimeError(last_err or "Download failed")

        raw_files = sorted(cdir.glob("raw.*"))
        if not raw_files:
            shutil.rmtree(cdir, ignore_errors=True)
            raise RuntimeError("No video file was produced for that time range.")

        _prog(88, "Optimizing clip for smooth studio playback...")
        ff = subprocess.run(
            [
                _bin("ffmpeg"), "-v", "error", "-y",
                "-i", str(raw_files[0]),
                "-c", "copy",
                "-movflags", "+faststart",
                str(src_mp4),
            ],
            capture_output=True, text=True,
        )
        if ff.returncode != 0:
            shutil.move(str(raw_files[0]), str(src_mp4))
        for rf in raw_files:
            if rf != src_mp4 and rf.exists():
                rf.unlink(missing_ok=True)

    _prog(93, "Generating thumbnail & reading video info...")
    info = probe_media(src_mp4)
    thumb = cdir / "thumb.jpg"
    mid = min(max(0.5, info["duration"] * 0.25), max(0.5, info["duration"] - 0.5))
    subprocess.run(
        [
            _bin("ffmpeg"), "-v", "error", "-y",
            "-ss", f"{mid:.2f}", "-i", str(src_mp4),
            "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "3",
            str(thumb),
        ],
        capture_output=True,
    )

    meta = {
        "id": clip_id,
        "url": url,
        "platform": platform or detect_platform(url),
        "title": title or f"Clip {fmt_hms(start_sec)}-{fmt_hms(end_sec)}",
        "channel": channel or "",
        "vod_start": start_sec,
        "vod_end": end_sec,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "size_bytes": src_mp4.stat().st_size,
        **info,
    }
    (cdir / "clip.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (cdir / "captions.json").write_text("[]", encoding="utf-8")
    _prog(100, "Clip ready in Studio!")
    return meta


def list_clips() -> list[dict]:
    items = []
    for d in sorted(CLIPS_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        meta_file = d / "clip.json"
        if d.is_dir() and meta_file.exists():
            try:
                m = json.loads(meta_file.read_text(encoding="utf-8"))
                caps_file = d / "captions.json"
                caps = json.loads(caps_file.read_text(encoding="utf-8")) if caps_file.exists() else []
                m["caption_count"] = len(caps)
                items.append(m)
            except Exception:
                continue
    return items


def _dir_bytes(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for root, _, files in os.walk(path):
        for fn in files:
            try:
                total += os.path.getsize(os.path.join(root, fn))
            except OSError:
                pass
    return total


def get_storage_stats() -> dict:
    clips_bytes = _dir_bytes(CLIPS_DIR)
    exports_bytes = _dir_bytes(EXPORTS_DIR)
    clips_count = sum(1 for d in CLIPS_DIR.iterdir() if d.is_dir() and (d / "clip.json").exists())
    exports_count = sum(1 for f in EXPORTS_DIR.glob("*.mp4"))
    return {
        "clips_bytes": clips_bytes,
        "clips_count": clips_count,
        "exports_bytes": exports_bytes,
        "exports_count": exports_count,
        "total_bytes": clips_bytes + exports_bytes,
    }


def clear_raw_clips() -> dict:
    freed = _dir_bytes(CLIPS_DIR)
    removed = 0
    for d in list(CLIPS_DIR.iterdir()):
        if d.is_dir():
            shutil.rmtree(d, ignore_errors=True)
            removed += 1
    return {"removed": removed, "freed_bytes": freed}
