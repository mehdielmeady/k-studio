import json
import os
import subprocess
from pathlib import Path
from typing import Callable, Optional

import httpx

from .vod import CLIPS_DIR, _bin

_WHISPER_CACHE: dict[str, object] = {}


def detect_local_models() -> dict:
    """Discover local Whisper / HuggingFace models and running Ollama / LM Studio models."""
    whisper_models = [
        {"id": "tiny", "label": "Whisper Tiny (Fastest, ~75 MB)", "source": "faster-whisper"},
        {"id": "base", "label": "Whisper Base (Balanced, ~145 MB)", "source": "faster-whisper"},
        {"id": "small", "label": "Whisper Small (Accurate, ~465 MB)", "source": "faster-whisper"},
        {"id": "medium", "label": "Whisper Medium (High Accuracy)", "source": "faster-whisper"},
        {"id": "large-v3-turbo", "label": "Whisper Large v3 Turbo (Best)", "source": "faster-whisper"},
    ]

    # Check HuggingFace cache for any already-downloaded whisper / faster-whisper models
    hf_hub = Path.home() / ".cache" / "huggingface" / "hub"
    cached_hf = []
    if hf_hub.is_dir():
        for d in sorted(hf_hub.iterdir()):
            if d.is_dir() and d.name.startswith("models--"):
                name = d.name.replace("models--", "").replace("--", "/")
                cached_hf.append(name)
                if "whisper" in name.lower():
                    whisper_models.insert(0, {
                        "id": name,
                        "label": f"{name} (Cached locally)",
                        "source": "huggingface-local",
                    })

    # Check local Ollama server (if running)
    ollama_models = []
    try:
        r = httpx.get("http://127.0.0.1:11434/api/tags", timeout=1.2)
        if r.status_code == 200:
            for m in r.json().get("models", []):
                ollama_models.append({"id": m["name"], "label": f"Ollama: {m['name']}"})
    except Exception:
        pass

    # Also check LM Studio local server
    lmstudio_models = []
    try:
        r = httpx.get("http://127.0.0.1:1234/v1/models", timeout=1.0)
        if r.status_code == 200:
            for m in r.json().get("data", []):
                lmstudio_models.append({"id": m["id"], "label": f"LM Studio: {m['id']}"})
    except Exception:
        pass

    return {
        "whisper_models": whisper_models,
        "ollama_models": ollama_models,
        "lmstudio_models": lmstudio_models,
        "cached_hf": cached_hf,
    }


def _get_whisper(model_id: str):
    if model_id not in _WHISPER_CACHE:
        from faster_whisper import WhisperModel
        _WHISPER_CACHE[model_id] = WhisperModel(model_id, device="auto", compute_type="int8")
    return _WHISPER_CACHE[model_id]


def _polish_with_ollama(segments: list[dict], ollama_model: str, target_lang: Optional[str] = None) -> list[dict]:
    """Optional local LLM pass to fix punctuation/casing or translate captions via local Ollama."""
    if not segments or not ollama_model:
        return segments
    lines = [f"{i}: {s['text']}" for i, s in enumerate(segments)]
    instruction = (
        f"Translate each numbered caption line to {target_lang}, keeping punchy short-form video style. "
        if target_lang and target_lang != "auto"
        else "Fix capitalization, spelling, and punchy short-form punctuation for each numbered caption line. "
    )
    prompt = (
        instruction
        + "Return ONLY a JSON object mapping line index (string) to the cleaned text. No markdown.\n\n"
        + "\n".join(lines)
    )
    try:
        r = httpx.post(
            "http://127.0.0.1:11434/api/generate",
            json={"model": ollama_model, "prompt": prompt, "stream": False, "format": "json"},
            timeout=60,
        )
        if r.status_code == 200:
            mapping = json.loads(r.json().get("response", "{}"))
            for i, seg in enumerate(segments):
                updated = mapping.get(str(i))
                if isinstance(updated, str) and updated.strip():
                    seg["text"] = updated.strip()
    except Exception:
        pass
    return segments


def generate_captions(
    clip_id: str,
    model_id: str = "base",
    language: Optional[str] = None,
    ollama_model: Optional[str] = None,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> list[dict]:
    cdir = CLIPS_DIR / clip_id
    src = cdir / "source.mp4"
    if not src.exists():
        raise FileNotFoundError(f"Clip {clip_id} not found")

    def _prog(pct: int, msg: str):
        if progress_cb:
            progress_cb(pct, msg)

    _prog(15, "Extracting audio track...")
    wav = cdir / "audio_16k.wav"
    subprocess.run(
        [
            _bin("ffmpeg"), "-v", "error", "-y",
            "-i", str(src), "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", str(wav),
        ],
        check=True, capture_output=True,
    )

    _prog(35, f"Loading local AI model ({model_id})...")
    model = _get_whisper(model_id)

    _prog(55, "Transcribing speech with word-level timestamps...")
    lang_arg = None if not language or language == "auto" else language
    segs_iter, _info = model.transcribe(str(wav), language=lang_arg, word_timestamps=True, vad_filter=True)

    captions = []
    idx = 1
    for seg in segs_iter:
        words = []
        for w in (seg.words or []):
            t = (w.word or "").strip()
            if t:
                words.append({"word": t, "start": round(float(w.start), 3), "end": round(float(w.end), 3)})
        # Split long segments into snappy CapCut-style 3-5 word chunks
        if words:
            chunk: list[dict] = []
            for w in words:
                chunk.append(w)
                if len(chunk) >= 4 or (chunk[-1]["end"] - chunk[0]["start"] >= 2.2):
                    captions.append({
                        "id": idx,
                        "start": chunk[0]["start"],
                        "end": chunk[-1]["end"],
                        "text": " ".join(x["word"] for x in chunk),
                        "words": chunk,
                    })
                    idx += 1
                    chunk = []
            if chunk:
                captions.append({
                    "id": idx,
                    "start": chunk[0]["start"],
                    "end": chunk[-1]["end"],
                    "text": " ".join(x["word"] for x in chunk),
                    "words": chunk,
                })
                idx += 1
        elif seg.text.strip():
            captions.append({
                "id": idx,
                "start": round(float(seg.start), 3),
                "end": round(float(seg.end), 3),
                "text": seg.text.strip(),
                "words": [],
            })
            idx += 1

    wav.unlink(missing_ok=True)

    if ollama_model:
        _prog(85, f"Polishing captions with local {ollama_model}...")
        captions = _polish_with_ollama(captions, ollama_model)

    (cdir / "captions.json").write_text(json.dumps(captions, indent=2, ensure_ascii=False), encoding="utf-8")
    _prog(100, f"Generated {len(captions)} AI caption blocks!")
    return captions


def _srt_ts(sec: float) -> str:
    sec = max(0.0, float(sec))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms >= 1000:
        s += 1
        ms = 0
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _ass_ts(sec: float) -> str:
    sec = max(0.0, float(sec))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - int(sec)) * 100))
    if cs >= 100:
        s += 1
        cs = 0
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _hex_to_ass(hex_color: str, alpha: int = 0) -> str:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        h = "FFFFFF"
    r, g, b = h[0:2], h[2:4], h[4:6]
    return f"&H{alpha:02X}{b}{g}{r}"


def write_srt(captions: list[dict], out_path: Path, trim_start: float = 0.0, speed: float = 1.0):
    lines = []
    n = 1
    for c in captions:
        st = (float(c["start"]) - trim_start) / speed
        en = (float(c["end"]) - trim_start) / speed
        if en <= 0:
            continue
        st = max(0.0, st)
        lines.append(f"{n}\n{_srt_ts(st)} --> {_srt_ts(en)}\n{c['text']}\n")
        n += 1
    out_path.write_text("\n".join(lines), encoding="utf-8")


def write_ass(
    captions: list[dict],
    out_path: Path,
    style: dict,
    video_w: int,
    video_h: int,
    trim_start: float = 0.0,
    trim_end: Optional[float] = None,
    speed: float = 1.0,
):
    """Generate CapCut-style ASS subtitles with optional word-by-word highlight."""
    font = style.get("font", "Arial Black")
    font_size = int(style.get("fontSize", 54))
    primary = _hex_to_ass(style.get("color", "#FFFFFF"))
    highlight = _hex_to_ass(style.get("highlightColor", "#FACC15"))
    outline_col = _hex_to_ass("#000000")
    back_col = _hex_to_ass("#000000", alpha=110 if style.get("preset") == "pill" else 255)
    border_style = 3 if style.get("preset") == "pill" else 1
    outline = 5 if style.get("preset") != "pill" else 10
    shadow = 2 if style.get("preset") != "pill" else 0
    uppercase = bool(style.get("uppercase", True))
    y_pct = float(style.get("yPosition", 76))
    margin_v = max(20, int(video_h * (100.0 - y_pct) / 100.0))

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {video_w}
PlayResY: {video_h}
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font},{font_size},{primary},{highlight},{outline_col},{back_col},-1,0,0,0,100,100,0,0,{border_style},{outline},{shadow},2,40,40,{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for c in captions:
        c_start = float(c["start"])
        c_end = float(c["end"])
        if trim_end is not None and c_start >= trim_end:
            continue
        if c_end <= trim_start:
            continue
        c_start = max(c_start, trim_start)
        if trim_end is not None:
            c_end = min(c_end, trim_end)
        st = (c_start - trim_start) / speed
        en = (c_end - trim_start) / speed
        if en <= st:
            continue
        words = c.get("words") or []
        if words and style.get("preset") == "karaoke":
            # Emit per-word highlighted lines for crisp CapCut pop effect
            for idx, w in enumerate(words):
                ws = max(c_start, float(w["start"]))
                we = min(c_end, float(w["end"]))
                if we <= ws:
                    continue
                parts = []
                for j, w2 in enumerate(words):
                    txt = w2["word"].upper() if uppercase else w2["word"]
                    txt = txt.replace("{", "").replace("}", "")
                    if j == idx:
                        parts.append(f"{{\\c{highlight}\\fscx112\\fscy112}}{txt}{{\\c{primary}\\fscx100\\fscy100}}")
                    else:
                        parts.append(txt)
                events.append(
                    f"Dialogue: 0,{_ass_ts((ws - trim_start) / speed)},{_ass_ts((we - trim_start) / speed)},Default,,0,0,0,,{' '.join(parts)}"
                )
        else:
            txt = (c["text"].upper() if uppercase else c["text"]).replace("\n", "\\N")
            events.append(f"Dialogue: 0,{_ass_ts(st)},{_ass_ts(en)},Default,,0,0,0,,{txt}")

    out_path.write_text(header + "\n".join(events) + "\n", encoding="utf-8")
