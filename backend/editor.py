import base64
import json
import os
import re
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Callable, Optional

from .captions import write_ass, write_srt
from .vod import CLIPS_DIR, EXPORTS_DIR, _bin, probe_media

ASPECT_SIZES = {
    "9:16": (1080, 1920),
    "16:9": (1920, 1080),
    "1:1": (1080, 1080),
    "4:5": (1080, 1350),
}

COLOR_PRESETS = {
    "none": "",
    "warm": "eq=saturation=1.18:contrast=1.06:brightness=0.02,colorbalance=rs=0.06:gs=0.02:bs=-0.05",
    "cold": "eq=saturation=1.12:contrast=1.08,colorbalance=rs=-0.05:gs=0.01:bs=0.07",
    "cinema": "eq=contrast=1.15:saturation=0.92:brightness=-0.02,colorbalance=rs=0.03:bs=0.04",
    "vibrant": "eq=saturation=1.35:contrast=1.10:brightness=0.02",
    "bw": "hue=s=0,eq=contrast=1.15",
}


def _atempo_chain(speed: float) -> str:
    """Build valid FFmpeg atempo filter chain for speeds outside [0.5, 2.0]."""
    speed = max(0.25, min(4.0, float(speed)))
    parts = []
    while speed > 2.0:
        parts.append("atempo=2.0")
        speed /= 2.0
    while speed < 0.5:
        parts.append("atempo=0.5")
        speed /= 0.5
    parts.append(f"atempo={speed:.4f}")
    return ",".join(parts)


def _escape_ffmpeg_path(p: Path) -> str:
    """Escape Windows path for FFmpeg libass filter."""
    s = str(p.resolve()).replace("\\", "/")
    s = s.replace(":", "\\:")
    s = s.replace("'", "\\'")
    return s


def render_export(
    clip_id: str,
    settings: dict,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> dict:
    cdir = CLIPS_DIR / clip_id
    src = cdir / "source.mp4"
    if not src.exists():
        raise FileNotFoundError(f"Clip {clip_id} not found")

    meta = json.loads((cdir / "clip.json").read_text(encoding="utf-8"))
    caps_file = cdir / "captions.json"
    captions = json.loads(caps_file.read_text(encoding="utf-8")) if caps_file.exists() else []

    def _prog(pct: int, msg: str):
        if progress_cb:
            progress_cb(pct, msg)

    export_id = f"export-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    out_mp4 = EXPORTS_DIR / f"{export_id}.mp4"
    out_srt = EXPORTS_DIR / f"{export_id}.srt"
    out_ass = EXPORTS_DIR / f"{export_id}.ass"
    out_thumb = EXPORTS_DIR / f"{export_id}.jpg"
    out_meta = EXPORTS_DIR / f"{export_id}.json"

    dur_src = float(meta.get("duration") or 10.0)
    trim_start = max(0.0, float(settings.get("trimStart", 0.0)))
    trim_end = min(dur_src, float(settings.get("trimEnd", dur_src)))
    if trim_end <= trim_start + 0.2:
        trim_end = dur_src

    rotate = int(settings.get("rotate", 0)) % 360
    flip_h = bool(settings.get("flipH", False))
    flip_v = bool(settings.get("flipV", False))
    aspect = settings.get("aspect", "9:16")
    fit_mode = settings.get("fitMode", "crop")  # crop | blur | fit
    zoom = max(1.0, min(2.5, float(settings.get("zoom", 1.0))))
    speed = max(0.5, min(2.0, float(settings.get("speed", 1.0))))
    volume = max(0.0, min(2.0, float(settings.get("volume", 1.0))))
    muted = bool(settings.get("muted", False))
    color_preset = settings.get("colorPreset", "none")
    brightness = float(settings.get("brightness", 0.0))  # -0.3 to 0.3
    contrast = float(settings.get("contrast", 1.0))      # 0.5 to 1.5
    saturation = float(settings.get("saturation", 1.0))  # 0.0 to 2.0
    burn_captions = bool(settings.get("burnCaptions", True)) and len(captions) > 0
    caption_style = settings.get("captionStyle") or {}
    quality = settings.get("quality", "1080p")
    fps = int(settings.get("fps", 60))

    target_w, target_h = ASPECT_SIZES.get(aspect, (1080, 1920))
    if quality == "720p":
        scale_factor = 720.0 / min(target_w, target_h)
        target_w = int(round(target_w * scale_factor / 2) * 2)
        target_h = int(round(target_h * scale_factor / 2) * 2)

    _prog(8, "Preparing captions and filter graph...")
    if captions:
        write_srt(captions, out_srt, trim_start=trim_start, speed=speed)
    if burn_captions:
        write_ass(
            captions, out_ass, caption_style, target_w, target_h,
            trim_start=trim_start, trim_end=trim_end, speed=speed,
        )

    # Build FFmpeg video filter chain
    pre = []
    crop_box = settings.get("cropBox")
    if isinstance(crop_box, dict):
        cx = max(0.0, min(0.95, float(crop_box.get("x", 0))))
        cy = max(0.0, min(0.95, float(crop_box.get("y", 0))))
        cw = max(0.05, min(1.0 - cx, float(crop_box.get("w", 1))))
        ch = max(0.05, min(1.0 - cy, float(crop_box.get("h", 1))))
        if cw < 0.99 or ch < 0.99 or cx > 0.01 or cy > 0.01:
            pre.append(f"crop=trunc(iw*{cw:.4f}/2)*2:trunc(ih*{ch:.4f}/2)*2:trunc(iw*{cx:.4f}):trunc(ih*{cy:.4f})")
    if rotate == 90:
        pre.append("transpose=1")
    elif rotate == 180:
        pre.append("transpose=1,transpose=1")
    elif rotate == 270:
        pre.append("transpose=2")
    if flip_h:
        pre.append("hflip")
    if flip_v:
        pre.append("vflip")

    if color_preset in COLOR_PRESETS and COLOR_PRESETS[color_preset]:
        pre.append(COLOR_PRESETS[color_preset])
    if abs(brightness) > 0.005 or abs(contrast - 1.0) > 0.005 or abs(saturation - 1.0) > 0.005:
        pre.append(f"eq=brightness={brightness:.3f}:contrast={contrast:.3f}:saturation={saturation:.3f}")

    if abs(speed - 1.0) > 0.005:
        pre.append(f"setpts=PTS/{speed:.4f}")

    pre_str = ",".join(pre)

    # Framing / aspect ratio
    post = []
    if burn_captions:
        post.append(f"ass='{_escape_ffmpeg_path(out_ass)}'")
    post.append("format=yuv420p")
    post_str = ",".join(post)

    zoom_w = int(round(target_w * zoom / 2) * 2)
    zoom_h = int(round(target_h * zoom / 2) * 2)

    if fit_mode == "blur":
        base_in = f"[0:v]{pre_str},split=2[bg][fg]" if pre_str else "[0:v]split=2[bg][fg]"
        v_filter = (
            f"{base_in};"
            f"[bg]scale={target_w}:{target_h}:force_original_aspect_ratio=increase,"
            f"crop={target_w}:{target_h},boxblur=24:4[bgb];"
            f"[fg]scale={zoom_w}:{zoom_h}:force_original_aspect_ratio=decrease[fgz];"
            f"[bgb][fgz]overlay=(W-w)/2:(H-h)/2,{post_str}[vout]"
        )
    elif fit_mode == "fit":
        chain = [x for x in [
            pre_str,
            f"scale={zoom_w}:{zoom_h}:force_original_aspect_ratio=decrease",
            f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black",
            post_str,
        ] if x]
        v_filter = f"[0:v]{','.join(chain)}[vout]"
    else:  # crop (fill)
        chain = [x for x in [
            pre_str,
            f"scale={zoom_w}:{zoom_h}:force_original_aspect_ratio=increase",
            f"crop={target_w}:{target_h}",
            post_str,
        ] if x]
        v_filter = f"[0:v]{','.join(chain)}[vout]"

    # Audio filter
    a_filters = []
    if abs(speed - 1.0) > 0.005:
        a_filters.append(_atempo_chain(speed))
    if muted or volume <= 0.001:
        a_filters.append("volume=0")
    elif abs(volume - 1.0) > 0.005:
        a_filters.append(f"volume={volume:.3f}")

    expected_dur = max(0.5, (trim_end - trim_start) / speed)
    cmd = [
        _bin("ffmpeg"), "-y",
        "-ss", f"{trim_start:.3f}",
        "-to", f"{trim_end:.3f}",
        "-i", str(src),
        "-filter_complex", v_filter,
        "-map", "[vout]",
        "-map", "0:a?",
        "-r", str(fps),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        "-progress", "pipe:1",
        "-nostats",
    ]
    if a_filters:
        cmd += ["-af", ",".join(a_filters)]
    cmd.append(str(out_mp4))

    _prog(15, "Rendering edited video with FFmpeg...")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time_re = re.compile(r"out_time_us=(\d+)")
    if proc.stdout:
        for line in proc.stdout:
            m = time_re.search(line)
            if m:
                cur_sec = int(m.group(1)) / 1_000_000.0
                pct = min(94, max(15, int(15 + 79 * (cur_sec / expected_dur))))
                _prog(pct, f"Rendering... {pct}%")
    stderr = proc.stderr.read() if proc.stderr else ""
    proc.wait()
    out_ass.unlink(missing_ok=True)
    if proc.returncode != 0 or not out_mp4.exists():
        raise RuntimeError((stderr or "FFmpeg render failed").strip().splitlines()[-1])

    _prog(96, "Creating export thumbnail...")
    info = probe_media(out_mp4)
    subprocess.run(
        [
            _bin("ffmpeg"), "-v", "error", "-y",
            "-ss", f"{min(1.0, info['duration'] * 0.3):.2f}",
            "-i", str(out_mp4),
            "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "3",
            str(out_thumb),
        ],
        capture_output=True,
    )

    record = {
        "id": export_id,
        "clip_id": clip_id,
        "title": settings.get("title") or meta.get("title") or export_id,
        "aspect": aspect,
        "quality": quality,
        "fps": fps,
        "duration": info["duration"],
        "width": info["width"],
        "height": info["height"],
        "size_bytes": out_mp4.stat().st_size,
        "has_srt": out_srt.exists(),
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    out_meta.write_text(json.dumps(record, indent=2), encoding="utf-8")

    # Optional: auto-delete heavy raw VOD slice after finished Short is safely saved
    if settings.get("autoDeleteSource") and cdir.exists() and cdir.parent == CLIPS_DIR:
        import shutil
        shutil.rmtree(cdir, ignore_errors=True)
        record["source_deleted"] = True

    _prog(100, "Export complete! Ready in Downloads.")
    return record


def list_exports() -> list[dict]:
    items = []
    for f in sorted(EXPORTS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            if (EXPORTS_DIR / f"{data['id']}.mp4").exists():
                items.append(data)
        except Exception:
            continue
    return items


def render_timeline_export(
    clip_id: str,
    payload: dict,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> dict:
    """True WYSIWYG native FFmpeg exporter for the full multi-track timeline:
    - Exact canvasAspect (9:16, 16:9, 1:1, 4:5, 4:3, 21:9)
    - Resolves EACH clip's own sourceUrl (works across multiple different MP4 files!)
    - Applies exact Scale (Zoom), Position X/Y, Crop, Rotate, Flip, Color, Speed, Reverse on EVERY clip
    - Supports V2/V3 video overlays, pasted PNG screenshots/images with scale, text overlays, and captions."""
    cdir = CLIPS_DIR / clip_id
    src = cdir / "source.mp4"
    if not src.exists():
        raise FileNotFoundError(f"Clip {clip_id} not found")

    meta = json.loads((cdir / "clip.json").read_text(encoding="utf-8"))
    clips = payload.get("clips") or []
    captions = payload.get("captions") or []
    burn_captions = bool(payload.get("burnCaptions", True)) and len(captions) > 0
    config = payload.get("config") or {}
    overlay_pngs = payload.get("overlayPngs") or []
    canvas_aspect = str(payload.get("canvasAspect") or "16:9")
    layout_template = str(payload.get("layoutTemplate") or "full")
    split_cfg = payload.get("splitConfig") or {}
    stage_size = payload.get("stageSize") or {}
    stage_w = max(100.0, float(stage_size.get("width") or 0))
    stage_h = max(100.0, float(stage_size.get("height") or 0))

    def _prog(pct: int, msg: str):
        if progress_cb:
            progress_cb(pct, msg)

    export_id = f"export-{int(time.time())}-{uuid.uuid4().hex[:6]}"
    out_mp4 = EXPORTS_DIR / f"{export_id}.mp4"
    out_srt = EXPORTS_DIR / f"{export_id}.srt"
    out_ass = EXPORTS_DIR / f"{export_id}.ass"
    out_thumb = EXPORTS_DIR / f"{export_id}.jpg"
    out_meta = EXPORTS_DIR / f"{export_id}.json"
    tmp_dir = EXPORTS_DIR / f"_tmp_{export_id}"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    # Exact output dimensions matching canvasAspect + resolution
    res_key = str(config.get("resolution", "1080p"))
    short_side_map = {"480p": 480, "720p": 720, "1080p": 1080, "4K": 2160}
    short_side = short_side_map.get(res_key, 1080)
    aspect_ratios = {
        "16:9": (16, 9),
        "9:16": (9, 16),
        "1:1": (1, 1),
        "4:5": (4, 5),
        "4:3": (4, 3),
        "21:9": (21, 9),
    }
    ar_w, ar_h = aspect_ratios.get(canvas_aspect, (16, 9))
    if ar_w >= ar_h:
        out_h = short_side
        out_w = int(round(short_side * ar_w / ar_h / 2) * 2)
    else:
        out_w = short_side
        out_h = int(round(short_side * ar_h / ar_w / 2) * 2)

    # If frontend didn't send stageSize, infer proportional default stage (~330px tall)
    if not stage_size.get("height"):
        stage_h = 330.0
        stage_w = stage_h * (out_w / out_h)

    px_scale_x = out_w / max(1.0, stage_w)
    px_scale_y = out_h / max(1.0, stage_h)

    crf_map = {"low": "28", "medium": "21", "high": "17"}
    fps = int(config.get("fps", 60))
    crf = crf_map.get(config.get("quality", "medium"), "21")

    def _resolve_clip_path(c: dict) -> Path:
        u = str(c.get("sourceUrl") or "")
        if "/api/clips/" in u:
            cid = u.split("/api/clips/")[1].split("/")[0]
            candidate = CLIPS_DIR / cid / "source.mp4"
            if candidate.exists():
                return candidate
        return src

    def _has_audio_stream(p: Path) -> bool:
        try:
            r = subprocess.run(
                [_bin("ffprobe"), "-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(p)],
                capture_output=True, text=True, timeout=10,
            )
            return bool((r.stdout or "").strip())
        except Exception:
            return True

    main_clips = sorted(
        [c for c in clips if c.get("kind") == "video" and c.get("track") == 3],
        key=lambda c: float(c.get("timelineStart", 0)),
    )
    if not main_clips:
        main_clips = sorted(
            [c for c in clips if c.get("kind") == "video"],
            key=lambda c: float(c.get("timelineStart", 0)),
        )
    if not main_clips:
        raise RuntimeError("No video clips on timeline to export.")

    overlay_videos = sorted(
        [c for c in clips if c.get("kind") == "video" and c.get("track", 3) < 3],
        key=lambda c: -int(c.get("track", 2)),
    )

    _prog(8, f"Building {out_w}×{out_h} ({canvas_aspect}) WYSIWYG FFmpeg graph...")

    # Helper to build per-clip pre-transform filter chain (crop, flip, rotate, color, chromaKey, speed)
    def _clip_pre_vf(c: dict) -> list[str]:
        chain = []
        if c.get("reverse"):
            chain.append("reverse")
        crop = c.get("crop") or {}
        cx, cy = float(crop.get("x", 0)), float(crop.get("y", 0))
        cw, ch = float(crop.get("w", 1)), float(crop.get("h", 1))
        if cw < 0.99 or ch < 0.99 or cx > 0.01 or cy > 0.01:
            chain.append(f"crop=trunc(iw*{cw:.4f}/2)*2:trunc(ih*{ch:.4f}/2)*2:trunc(iw*{cx:.4f}):trunc(ih*{cy:.4f})")
        tr = c.get("transform") or {}
        if tr.get("flipH"):
            chain.append("hflip")
        if tr.get("flipV"):
            chain.append("vflip")
        rot = float(tr.get("rotation", 0))
        if abs(rot) > 0.5:
            chain.append(f"rotate={(rot * 3.14159265 / 180):.4f}:fillcolor=black@0")

        col = c.get("color") or {}
        br = (float(col.get("brightness", 0)) + float(col.get("exposure", 0)) * 0.6) / 200.0
        ct = 1.0 + float(col.get("contrast", 0)) / 100.0
        sat = 1.0 + float(col.get("saturation", 0)) / 100.0
        if abs(br) > 0.005 or abs(ct - 1.0) > 0.005 or abs(sat - 1.0) > 0.005:
            chain.append(f"eq=brightness={br:.3f}:contrast={max(0.2, ct):.3f}:saturation={max(0.0, sat):.3f}")
        if float(col.get("sharpen", 0)) > 2:
            chain.append(f"unsharp=5:5:{(float(col['sharpen']) / 100.0 * 2.5):.2f}:5:5:0.0")
        if float(col.get("vignette", 0)) > 2:
            ang = 0.628 * (0.4 + float(col["vignette"]) / 100.0 * 1.4)
            chain.append(f"vignette=angle={ang:.3f}")
        ck = c.get("chromaKey") or {}
        if ck.get("enabled"):
            hx = str(ck.get("color", "#00ff00")).replace("#", "0x")
            sim = max(0.01, min(0.6, float(ck.get("similarity", 35)) / 100.0 * 0.5))
            chain.append(f"colorkey={hx}:{sim:.2f}:0.1")

        spd = max(0.1, min(100.0, float(c.get("speed", 1.0))))
        if abs(spd - 1.0) > 0.005:
            chain.append(f"setpts=PTS/{spd:.4f}")
        return chain

    cmd = [_bin("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error"]
    filter_parts = []
    concat_labels = []
    expected_dur = 0.0

    # Each main clip uses ITS OWN sourceUrl, composited onto an exact (out_w x out_h) canvas
    # with exact Scale (Zoom) and Position X/Y matching the browser preview!
    input_idx = 0
    for idx, c in enumerate(main_clips):
        clip_path = _resolve_clip_path(c)
        has_aud = _has_audio_stream(clip_path)
        ss = max(0.0, float(c.get("sourceStart", 0)))
        ee = max(ss + 0.1, float(c.get("sourceEnd", ss + 1)))
        spd = max(0.1, min(100.0, float(c.get("speed", 1.0))))
        seg_dur = (ee - ss) / spd
        expected_dur += seg_dur

        tr = c.get("transform") or {}
        sc = max(0.05, min(6.0, float(tr.get("scale", 100)) / 100.0))
        dx = int(round(float(tr.get("x", 0)) * px_scale_x))
        dy = int(round(float(tr.get("y", 0)) * px_scale_y))
        scaled_w = max(16, int(round(out_w * sc / 2) * 2))
        scaled_h = max(16, int(round(out_h * sc / 2) * 2))

        cmd += ["-ss", f"{ss:.3f}", "-to", f"{ee:.3f}", "-i", str(clip_path)]
        if layout_template in ("splitTop", "splitBottom"):
            ratio = max(0.2, min(0.75, float(split_cfg.get("splitRatio", 0.42))))
            top_h = max(64, int(round(out_h * ratio / 2) * 2))
            bot_h = max(64, out_h - top_h)
            cam_b = split_cfg.get("camBox") or {"x": 0.72, "y": 0.02, "w": 0.27, "h": 0.36}
            cnt_b = split_cfg.get("contentBox") or {"x": 0.08, "y": 0.06, "w": 0.62, "h": 0.88}
            top_b = cam_b if layout_template == "splitTop" else cnt_b
            bot_b = cnt_b if layout_template == "splitTop" else cam_b

            def _box_norm(b: dict) -> tuple[float, float, float, float]:
                bx = max(0.0, min(0.92, float(b.get("x", 0))))
                by = max(0.0, min(0.92, float(b.get("y", 0))))
                bw = max(0.08, min(1.0 - bx, float(b.get("w", 0.5))))
                bh = max(0.08, min(1.0 - by, float(b.get("h", 0.5))))
                return bx, by, bw, bh

            tx, ty, tw, th = _box_norm(top_b)
            bx, by, bw, bh = _box_norm(bot_b)
            base_pre = ["setpts=PTS-STARTPTS"] + _clip_pre_vf(c) + [f"fps={fps}"]
            filter_parts.append(f"[{input_idx}:v]{','.join(base_pre)},split=2[st{idx}][sb{idx}]")
            filter_parts.append(
                f"[st{idx}]crop=trunc(iw*{tw:.4f}/2)*2:trunc(ih*{th:.4f}/2)*2:trunc(iw*{tx:.4f}):trunc(ih*{ty:.4f}),"
                f"scale={out_w}:{top_h}:force_original_aspect_ratio=increase,crop={out_w}:{top_h},setsar=1[tp{idx}]"
            )
            filter_parts.append(
                f"[sb{idx}]crop=trunc(iw*{bw:.4f}/2)*2:trunc(ih*{bh:.4f}/2)*2:trunc(iw*{bx:.4f}):trunc(ih*{by:.4f}),"
                f"scale={out_w}:{bot_h}:force_original_aspect_ratio=increase,crop={out_w}:{bot_h},setsar=1[bp{idx}]"
            )
            filter_parts.append(f"[tp{idx}][bp{idx}]vstack=inputs=2,format=yuv420p[v{idx}]")
        else:
            pre_vf = ["setpts=PTS-STARTPTS"] + _clip_pre_vf(c) + [
                f"scale={scaled_w}:{scaled_h}:force_original_aspect_ratio=decrease",
                "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                f"fps={fps}",
                "setsar=1",
            ]
            filter_parts.append(f"[{input_idx}:v]{','.join(pre_vf)}[fg{idx}]")
            filter_parts.append(f"color=c=black:s={out_w}x{out_h}:d={seg_dur + 1.0:.3f}:r={fps}[bg{idx}]")
            filter_parts.append(
                f"[bg{idx}][fg{idx}]overlay=x=(W-w)/2+({dx}):y=(H-h)/2+({dy}):shortest=1,format=yuv420p[v{idx}]"
            )

        if has_aud:
            af = ["asetpts=PTS-STARTPTS"]
            if c.get("reverse"):
                af.append("areverse")
            if abs(spd - 1.0) > 0.005:
                af.append(_atempo_chain(spd))
            vol = 0.0 if c.get("muted") else max(0.0, min(2.0, float(c.get("volume", 100)) / 100.0))
            af.append(f"volume={vol:.3f}")
            fi = float(c.get("fadeIn", 0))
            fo = float(c.get("fadeOut", 0))
            if fi > 0.05:
                af.append(f"afade=t=in:st=0:d={fi:.2f}")
            if fo > 0.05:
                af.append(f"afade=t=out:st={max(0.0, seg_dur - fo):.2f}:d={fo:.2f}")
            af.append("aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo")
            filter_parts.append(f"[{input_idx}:a]{','.join(af)}[a{idx}]")
        else:
            filter_parts.append(
                f"anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:{seg_dur:.3f}[a{idx}]"
            )
        concat_labels.append(f"[v{idx}][a{idx}]")
        input_idx += 1

    if len(main_clips) > 1:
        filter_parts.append(f"{''.join(concat_labels)}concat=n={len(main_clips)}:v=1:a=1[vcat][acat]")
    else:
        filter_parts.append("[v0]copy[vcat]")
        filter_parts.append("[a0]acopy[acat]")

    last_v = "[vcat]"

    # Upper video overlay tracks (V2 / V3) — also using each clip's own sourceUrl + exact scale/x/y
    for i, ov in enumerate(overlay_videos):
        ov_path = _resolve_clip_path(ov)
        ss = max(0.0, float(ov.get("sourceStart", 0)))
        ee = max(ss + 0.1, float(ov.get("sourceEnd", ss + 1)))
        spd = max(0.1, min(100.0, float(ov.get("speed", 1.0))))
        ov_start = max(0.0, float(ov.get("timelineStart", 0)))
        ov_end = ov_start + (ee - ss) / spd
        tr = ov.get("transform") or {}
        sc = max(0.05, min(6.0, float(tr.get("scale", 100)) / 100.0))
        dx = int(round(float(tr.get("x", 0)) * px_scale_x))
        dy = int(round(float(tr.get("y", 0)) * px_scale_y))
        ov_w = max(16, int(round(out_w * sc / 2) * 2))
        ov_h = max(16, int(round(out_h * sc / 2) * 2))

        cmd += ["-ss", f"{ss:.3f}", "-to", f"{ee:.3f}", "-i", str(ov_path)]
        vf = [f"setpts=PTS-STARTPTS+{ov_start:.2f}/TB"] + _clip_pre_vf(ov) + [
            f"scale={ov_w}:{ov_h}:force_original_aspect_ratio=decrease",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        ]
        prep = f"[ovp{i}]"
        nxt = f"[vpip{i}]"
        filter_parts.append(f"[{input_idx}:v]{','.join(vf)}{prep}")
        filter_parts.append(
            f"{last_v}{prep}overlay=x=(W-w)/2+({dx}):y=(H-h)/2+({dy}):enable='between(t,{ov_start:.2f},{ov_end:.2f})'{nxt}"
        )
        last_v = nxt
        input_idx += 1

    # Pasted screenshots / images / text PNG overlays sent from browser Canvas (with exact scale!)
    for i, ov in enumerate(overlay_pngs[:30]):
        data_url = ov.get("dataUrl") or ""
        if "," not in data_url:
            continue
        raw_b64 = data_url.split(",", 1)[1]
        png_path = tmp_dir / f"ov_{i}.png"
        png_path.write_bytes(base64.b64decode(raw_b64))
        cmd += ["-i", str(png_path)]
        ov_start = max(0.0, float(ov.get("start", 0)))
        ov_end = max(ov_start + 0.1, float(ov.get("end", ov_start + 3)))
        ox = float(ov.get("x", 0.5))
        oy = float(ov.get("y", 0.5))
        ov_scale = max(0.05, min(5.0, float(ov.get("scale", 1.0))))
        ov_kind = str(ov.get("kind", "image"))
        # In preview, images use max-w-56 (224px) & max-h-40 (160px) inside stage, scaled by transform.scale
        if ov_kind == "image":
            box_w = max(32, int(round(224 * px_scale_x * ov_scale / 2) * 2))
            box_h = max(32, int(round(160 * px_scale_y * ov_scale / 2) * 2))
        else:
            box_w = max(64, int(round(out_w * 0.92 * ov_scale / 2) * 2))
            box_h = max(32, int(round(out_h * 0.35 * ov_scale / 2) * 2))
        prep = f"[imgp{i}]"
        nxt = f"[vimg{i}]"
        filter_parts.append(
            f"[{input_idx}:v]scale={box_w}:{box_h}:force_original_aspect_ratio=decrease{prep}"
        )
        filter_parts.append(
            f"{last_v}{prep}overlay=x=(W*{ox:.3f}-w/2):y=(H*{oy:.3f}-h/2):enable='between(t,{ov_start:.2f},{ov_end:.2f})'{nxt}"
        )
        last_v = nxt
        input_idx += 1

    if captions:
        write_srt(captions, out_srt, trim_start=0.0, speed=1.0)
    if burn_captions:
        write_ass(captions, out_ass, {"preset": "karaoke", "fontSize": 54, "yPosition": 80}, out_w, out_h)
        filter_parts.append(f"{last_v}ass='{_escape_ffmpeg_path(out_ass)}',format=yuv420p[vfinal]")
    else:
        filter_parts.append(f"{last_v}format=yuv420p[vfinal]")

    cmd += [
        "-filter_complex", ";".join(filter_parts),
        "-map", "[vfinal]",
        "-map", "[acat]",
        "-r", str(fps),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", crf,
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        "-progress", "pipe:1",
        "-nostats",
        str(out_mp4),
    ]

    expected_dur = max(0.5, expected_dur)
    _prog(15, f"Encoding {config.get('resolution', '1080p')} {fps}fps MP4...")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    time_re = re.compile(r"out_time_us=(\d+)")
    if proc.stdout:
        for line in proc.stdout:
            m = time_re.search(line)
            if m:
                cur_sec = int(m.group(1)) / 1_000_000.0
                pct = min(94, max(15, int(15 + 79 * (cur_sec / expected_dur))))
                _prog(pct, f"Encoding... {pct}%")
    stderr = proc.stderr.read() if proc.stderr else ""
    proc.wait()
    out_ass.unlink(missing_ok=True)
    shutil.rmtree(tmp_dir, ignore_errors=True)
    if proc.returncode != 0 or not out_mp4.exists():
        raise RuntimeError((stderr or "FFmpeg render failed").strip().splitlines()[-1])

    _prog(96, "Creating thumbnail...")
    info = probe_media(out_mp4)
    subprocess.run(
        [
            _bin("ffmpeg"), "-v", "error", "-y",
            "-ss", f"{min(1.0, info['duration'] * 0.3):.2f}",
            "-i", str(out_mp4),
            "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "3",
            str(out_thumb),
        ],
        capture_output=True,
    )

    record = {
        "id": export_id,
        "clip_id": clip_id,
        "title": payload.get("title") or meta.get("title") or export_id,
        "aspect": payload.get("canvasAspect") or "16:9",
        "quality": config.get("resolution", "1080p"),
        "fps": fps,
        "duration": info["duration"],
        "width": info["width"],
        "height": info["height"],
        "size_bytes": out_mp4.stat().st_size,
        "has_srt": out_srt.exists(),
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    out_meta.write_text(json.dumps(record, indent=2), encoding="utf-8")
    _prog(100, "Export complete! Ready in Downloads.")
    return record
