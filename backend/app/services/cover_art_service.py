from __future__ import annotations

import base64
import hashlib
import logging
import struct
import threading
import time
import urllib.parse
import uuid
import zlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np

from app.config import get_settings
from app.database.db import fetch_track_by_id, get_connection, utc_now_iso

logger = logging.getLogger(__name__)

# Mood -> (deep_bg, primary_glow, secondary_glow, highlight_accent) in 0..1 RGB
_MOOD_PALETTES: Dict[str, Tuple[Tuple[float, ...], ...]] = {
    "Happy": ((0.06, 0.11, 0.28), (0.18, 0.56, 0.94), (0.98, 0.72, 0.22), (1.0, 0.92, 0.56)),
    "Sad": ((0.03, 0.05, 0.14), (0.14, 0.27, 0.58), (0.36, 0.52, 0.78), (0.72, 0.84, 0.98)),
    "Relaxed": ((0.04, 0.12, 0.13), (0.14, 0.48, 0.45), (0.45, 0.76, 0.62), (0.94, 0.88, 0.65)),
    "Energetic": ((0.08, 0.04, 0.20), (0.92, 0.28, 0.52), (0.16, 0.76, 0.96), (1.0, 0.86, 0.34)),
    "Romantic": ((0.11, 0.04, 0.14), (0.68, 0.20, 0.48), (0.96, 0.55, 0.42), (1.0, 0.88, 0.74)),
    "Dreamy": ((0.05, 0.06, 0.20), (0.38, 0.30, 0.84), (0.24, 0.78, 0.88), (0.92, 0.82, 1.0)),
    "Dark": ((0.02, 0.03, 0.07), (0.18, 0.22, 0.46), (0.52, 0.14, 0.32), (0.68, 0.80, 0.96)),
    "Motivational": ((0.05, 0.10, 0.18), (0.18, 0.52, 0.42), (0.95, 0.64, 0.20), (0.98, 0.94, 0.72)),
    "Peaceful": ((0.04, 0.11, 0.10), (0.20, 0.46, 0.38), (0.58, 0.78, 0.66), (0.93, 0.96, 0.88)),
    "Cinematic": ((0.04, 0.06, 0.13), (0.14, 0.42, 0.64), (0.88, 0.58, 0.22), (0.96, 0.84, 0.54)),
}

# Concrete visual scene expansions when a prompt mentions themes or when prompt is brief
_SCENE_DIRECTIVES: List[Tuple[Tuple[str, ...], str]] = [
    (
        ("study", "book", "books", "library", "desk", "read", "homework", "focus", "exam"),
        "cozy wooden desk with open books, warm amber reading lamp, steaming mug near a large rain-kissed window",
    ),
    (
        ("nature", "forest", "trees", "woods", "meadow", "garden", "botanical", "leaf", "mountain"),
        "misty emerald woodland with towering pine trees, soft sunbeams filtering through morning fog",
    ),
    (
        ("ocean", "sea", "beach", "wave", "waves", "water", "rain", "river", "storm"),
        "luminous twilight ocean waves and rain reflections shimmering beneath a moody atmospheric sky",
    ),
    (
        ("city", "cyber", "cyberpunk", "neon", "tokyo", "street", "car", "drive", "highway"),
        "rain-slicked futuristic neon city avenue with glowing reflections and dramatic twilight skyline",
    ),
    (
        ("space", "cosmos", "galaxy", "star", "nebula", "moon", "lunar", "astro", "orbit"),
        "deep space nebula horizon with glowing crescent planet, drifting stardust and celestial light",
    ),
    (
        ("sunset", "sunrise", "golden", "dawn", "dusk", "autumn", "desert"),
        "sweeping golden hour horizon with warm amber clouds, long silhouettes and rich twilight colors",
    ),
    (
        ("love", "romantic", "rose", "candle", "evening", "date"),
        "intimate candlelit conservatory balcony at twilight with soft bokeh lights and warm rose reflections",
    ),
]

_GENRE_VISUAL_FALLBACKS: Dict[str, str] = {
    "Lo-Fi": "cozy midnight studio corner with warm lamp light, vinyl turntable, notebook and rain-streaked window",
    "Ambient": "serene misty fjord and glowing northern sky with tranquil atmospheric light",
    "Classical": "grand sunlit European conservatory hall with wooden grand piano and dust motes in golden light rays",
    "Jazz": "smoky twilight rooftop lounge overlooking glittering city skyline with brass saxophone reflections",
    "Synthwave": "retro-futuristic glowing neon coastal highway under a towering violet sunset horizon",
    "Orchestral": "epic mist-shrouded mountain peaks with dramatic golden storm clouds and cinematic light shafts",
    "EDM": "electric futuristic light pavilion pulsing with laser prisms, holographic aurora and energetic motion",
    "Hip-Hop": "moody urban rooftop at dusk with dramatic city lights, analog sampler and vinyl crates",
    "Rock": "dramatic stormy cliffside amphitheater under electric twilight clouds and amber stage lights",
    "Pop": "vibrant pastel sunset skyline with luminous glass reflections and dreamy modern aesthetic",
}

_PROMPT_KEYWORD_SHIFTS: List[Tuple[Tuple[str, ...], Tuple[float, float, float]]] = [
    (("ocean", "sea", "rain", "water", "river", "wave", "mist"), (0.08, 0.62, 0.88)),
    (("forest", "nature", "garden", "leaf", "trees", "meadow", "botanical"), (0.22, 0.68, 0.42)),
    (("sunset", "sun", "golden", "amber", "fire", "flame", "warm", "study", "book"), (0.98, 0.58, 0.20)),
    (("neon", "cyber", "synth", "laser", "city", "tokyo", "electric"), (0.86, 0.24, 0.92)),
    (("space", "cosmos", "galaxy", "star", "nebula", "lunar", "moon"), (0.42, 0.46, 0.98)),
    (("rose", "love", "heart", "velvet", "blossom"), (0.94, 0.32, 0.56)),
    (("snow", "winter", "ice", "crystal", "frost"), (0.64, 0.88, 0.98)),
]

# Track anonymous Pollinations 45s per-IP cooldown so back-to-back songs rotate cleanly to AI Horde
_pollinations_lock = threading.Lock()
_last_pollinations_public_ts: float = 0.0


def detect_image_format(content: bytes) -> Optional[Tuple[str, str]]:
    """Inspect magic bytes and return (extension, media_type) for valid raster images."""
    if not content or len(content) < 16:
        return None
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp", "image/webp"
    if content[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif", "image/gif"
    return None


def get_cover_media_type(file_path: Path) -> str:
    ext = file_path.suffix.lower()
    return {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
    }.get(ext, "image/png")


def _encode_rgb_png(rgb_uint8: np.ndarray) -> bytes:
    """Encode an HxWx3 uint8 array into a lossless PNG without external dependencies."""
    height, width, _ = rgb_uint8.shape
    row_bytes = np.hstack(
        [np.zeros((height, 1), dtype=np.uint8), rgb_uint8.reshape(height, width * 3)]
    ).tobytes()
    compressed = zlib.compress(row_bytes, level=3)

    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", compressed)
        + _chunk(b"IEND", b"")
    )


class CoverArtService:
    """
    Generates unique, high-resolution AI album cover illustrations directly depicting
    the song's custom prompt, mood, genre, tempo, and instrumentation, saving images permanently.
    """

    def __init__(self) -> None:
        self.settings = get_settings()

    def build_artwork_prompt(
        self, track: Dict[str, Any], variation_seed: Optional[str] = None
    ) -> str:
        """Build a concrete, prompt- and mood-driven visual illustration prompt."""
        prompt = str(track.get("prompt") or "").strip()
        mood = str(track.get("mood") or "Dreamy").strip()
        genre = str(track.get("genre") or "Ambient").strip()
        tempo = int(track.get("tempo") or 90)
        instruments = track.get("instruments") or []
        inst_text = ", ".join(str(i) for i in instruments[:4]) if instruments else "piano"
        structured = track.get("structured_prompt") or {}
        atmosphere = str(structured.get("atmosphere") or "").strip()

        energy_desc = (
            "quiet still atmospheric lighting, gentle pace"
            if tempo < 80
            else "balanced luminous cinematic depth"
            if tempo < 118
            else "vibrant kinetic light and energetic motion"
        )

        # Clean prefix boilerplate added by Studio/Emotion/Evolution modes so subject imagery is sharp
        cleaned_prompt = prompt
        for prefix in (
            "Emotional feeling to translate into instrumental music:",
            "Visual scene soundtrack instrumental:",
        ):
            if cleaned_prompt.lower().startswith(prefix.lower()):
                cleaned_prompt = cleaned_prompt[len(prefix) :].strip()

        if self.settings.groq_configured:
            try:
                from groq import Groq

                client = Groq(api_key=self.settings.groq_api_key, timeout=6.0)
                completion = client.chat.completions.create(
                    model=self.settings.groq_model,
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "You are a music album cover art director. Write ONE vivid, concrete scene prompt "
                                "(under 55 words) for square AI cover artwork directly illustrating the user's "
                                "music prompt and mood (for example, if the prompt says 'lonely study time in nature', "
                                "depict open books and a warm lamp on a table near a window overlooking forest trees). "
                                "Include cinematic lighting and rich colors. Never include text, words, letters, or logos."
                            ),
                        },
                        {
                            "role": "user",
                            "content": (
                                f"User Music Prompt: {cleaned_prompt or atmosphere or f'{mood} {genre}'}\n"
                                f"Mood: {mood}\nGenre: {genre}\nTempo: {tempo} BPM ({energy_desc})\n"
                                f"Instruments: {inst_text}\nVariation: {variation_seed or 'original'}"
                            ),
                        },
                    ],
                    temperature=0.85,
                    max_tokens=115,
                )
                ai_visual = (completion.choices[0].message.content or "").strip()
                if ai_visual:
                    return (
                        f"{ai_visual}, detailed artistic album cover illustration, cinematic lighting, "
                        "rich color grading, high detail, no text, no watermark"
                    )
            except Exception as exc:
                logger.debug("Groq visual prompt refinement skipped: %s", exc)

        # Deterministic concrete scene synthesis from prompt keywords + genre + mood
        lowered = f"{cleaned_prompt} {atmosphere}".lower()
        matched_scenes = [desc for kws, desc in _SCENE_DIRECTIVES if any(k in lowered for k in kws)]
        scene_details = ", ".join(matched_scenes[:2])

        if cleaned_prompt:
            if scene_details:
                subject = f"{cleaned_prompt}, depicting {scene_details}"
            else:
                subject = f"vivid illustrated scene of {cleaned_prompt}"
        else:
            genre_scene = _GENRE_VISUAL_FALLBACKS.get(
                genre,
                f"atmospheric {genre.lower()} studio scene with subtle {inst_text}",
            )
            subject = f"{mood.lower()} {genre_scene}"

        return (
            f"{subject}, {mood.lower()} emotional mood, {genre} atmosphere, {energy_desc}, "
            "cinematic volumetric lighting, rich colors, square album cover art illustration, "
            "ultra detailed, no text, no words, no watermark"
        )

    def _try_huggingface_image(self, visual_prompt: str) -> Optional[bytes]:
        if not self.settings.hf_configured:
            return None
        model = self.settings.hf_image_model
        url = f"https://router.huggingface.co/hf-inference/models/{model}"
        headers = {
            "Authorization": f"Bearer {self.settings.hf_api_token}",
            "Accept": "image/png",
        }
        try:
            with httpx.Client(timeout=65.0) as client:
                resp = client.post(url, headers=headers, json={"inputs": visual_prompt})
                if resp.status_code == 503:
                    wait_s = min(12.0, float(resp.json().get("estimated_time", 6)))
                    time.sleep(max(2.0, wait_s))
                    resp = client.post(url, headers=headers, json={"inputs": visual_prompt})

                if resp.status_code == 200 and detect_image_format(resp.content) is not None:
                    return resp.content
                logger.warning(
                    "Hugging Face image model '%s' returned HTTP %s",
                    model,
                    resp.status_code,
                )
        except Exception as exc:
            logger.warning("Hugging Face image request failed: %s", exc)
        return None

    def _try_openai_image(self, visual_prompt: str) -> Optional[bytes]:
        if not self.settings.openai_configured:
            return None
        headers = {
            "Authorization": f"Bearer {self.settings.openai_api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.settings.openai_image_model,
            "prompt": visual_prompt[:3800],
            "size": "1024x1024",
            "n": 1,
            "response_format": "b64_json",
        }
        try:
            with httpx.Client(timeout=65.0) as client:
                resp = client.post(
                    "https://api.openai.com/v1/images/generations",
                    headers=headers,
                    json=payload,
                )
                if resp.status_code == 200:
                    data = resp.json().get("data") or []
                    if data and data[0].get("b64_json"):
                        raw = base64.b64decode(data[0]["b64_json"])
                        if detect_image_format(raw) is not None:
                            return raw
                    if data and data[0].get("url"):
                        img_resp = client.get(data[0]["url"])
                        if img_resp.status_code == 200 and detect_image_format(img_resp.content):
                            return img_resp.content
                logger.warning("OpenAI image generation returned HTTP %s", resp.status_code)
        except Exception as exc:
            logger.warning("OpenAI image request failed: %s", exc)
        return None

    def _try_pollinations_image(
        self, visual_prompt: str, seed_int: int
    ) -> Optional[bytes]:
        global _last_pollinations_public_ts

        has_key = self.settings.pollinations_configured
        if not has_key:
            with _pollinations_lock:
                elapsed = time.time() - _last_pollinations_public_ts
                if elapsed < 46.0:
                    return None
                _last_pollinations_public_ts = time.time()

        encoded = urllib.parse.quote(visual_prompt[:500], safe="")
        url = (
            f"https://image.pollinations.ai/prompt/{encoded}"
            f"?width=768&height=768&nologo=true&seed={seed_int % 2147483647}&model=flux"
        )
        headers = (
            {"Authorization": f"Bearer {self.settings.pollinations_api_key}"}
            if has_key
            else {}
        )
        try:
            with httpx.Client(timeout=35.0, follow_redirects=True) as client:
                resp = client.get(url, headers=headers)
                if resp.status_code == 200 and detect_image_format(resp.content) is not None:
                    return resp.content
                logger.info("Pollinations image returned HTTP %s", resp.status_code)
        except Exception as exc:
            logger.info("Pollinations image request skipped: %s", exc)
        return None

    def _try_aihorde_image(
        self, visual_prompt: str, seed_int: int
    ) -> Optional[bytes]:
        """Free crowd-sourced Stable Diffusion generation (no API key or cooldown)."""
        submit_headers = {
            "apikey": "0000000000",
            "Client-Agent": "cadence-music-studio:1.0:coverart",
        }
        payload = {
            "prompt": visual_prompt[:450],
            "params": {
                "width": 512,
                "height": 512,
                "steps": 18,
                "n": 1,
                "seed": str(seed_int % 2147483647),
            },
            "nsfw": False,
            "r2": True,
        }
        try:
            with httpx.Client(timeout=15.0) as client:
                sub = client.post(
                    "https://aihorde.net/api/v2/generate/async",
                    headers=submit_headers,
                    json=payload,
                )
                if sub.status_code != 202:
                    logger.info("AI Horde submit returned HTTP %s", sub.status_code)
                    return None
                gid = sub.json().get("id")
                if not gid:
                    return None

                for _ in range(20):
                    time.sleep(2.0)
                    chk = client.get(
                        f"https://aihorde.net/api/v2/generate/check/{gid}"
                    )
                    if chk.status_code == 200:
                        chk_data = chk.json()
                        if chk_data.get("faulted"):
                            return None
                        if chk_data.get("done"):
                            status_resp = client.get(
                                f"https://aihorde.net/api/v2/generate/status/{gid}"
                            )
                            gens = (status_resp.json() or {}).get("generations") or []
                            img_url = gens[0].get("img") if gens else None
                            if img_url and img_url.startswith("http"):
                                img_resp = client.get(img_url, timeout=20.0)
                                if (
                                    img_resp.status_code == 200
                                    and detect_image_format(img_resp.content) is not None
                                ):
                                    return img_resp.content
                            return None
        except Exception as exc:
            logger.info("AI Horde image request failed: %s", exc)
        return None

    def _render_expressive_artwork_png(
        self, track: Dict[str, Any], variation_seed: str
    ) -> bytes:
        """
        Offline backup generator: synthesizes unique mood- and scene-themed 512x512 PNG
        artwork (cozy window/study silhouettes, mountain/forest layers, city skylines,
        oceanic twilight horizons, or cosmic auroras) when external AI APIs are offline.
        """
        size = 512
        mood = str(track.get("mood") or "Dreamy")
        genre = str(track.get("genre") or "Ambient")
        tempo = float(track.get("tempo") or 90)
        prompt_text = str(track.get("prompt") or "").lower()
        instruments = track.get("instruments") or []

        seed_material = (
            f"{track.get('id')}|{track.get('title')}|{mood}|{genre}|{tempo}|"
            f"{','.join(str(i) for i in instruments)}|{prompt_text}|{variation_seed}"
        )
        digest = hashlib.sha256(seed_material.encode("utf-8")).digest()
        seed_int = int.from_bytes(digest[:8], "little")
        rng = np.random.default_rng(seed_int)

        base_c, p1_c, p2_c, hi_c = _MOOD_PALETTES.get(
            mood, _MOOD_PALETTES["Dreamy"]
        )
        bg = np.array(base_c, dtype=np.float32)
        c1 = np.array(p1_c, dtype=np.float32)
        c2 = np.array(p2_c, dtype=np.float32)
        hi = np.array(hi_c, dtype=np.float32)

        for keywords, target_rgb in _PROMPT_KEYWORD_SHIFTS:
            if any(kw in prompt_text for kw in keywords):
                t_arr = np.array(target_rgb, dtype=np.float32)
                c1 = c1 * 0.50 + t_arr * 0.50
                c2 = c2 * 0.60 + (t_arr * 0.75 + hi * 0.25) * 0.40

        jitter = rng.uniform(-0.07, 0.07, size=3).astype(np.float32)
        c1 = np.clip(c1 + jitter, 0.05, 1.0)
        c2 = np.clip(c2 - jitter * 0.5, 0.05, 1.0)

        lin = np.linspace(-1.0, 1.0, size, dtype=np.float32)
        yy, xx = np.meshgrid(lin, lin, indexing="ij")

        # Sky/background gradient + atmospheric cloud field
        sky_mix = np.clip(0.5 - 0.5 * yy, 0.0, 1.0)
        canvas = bg[None, None, :] * (0.4 + 0.6 * (1.0 - sky_mix[:, :, None]))
        canvas += (sky_mix[:, :, None] ** 1.4) * (c1 * 0.55)[None, None, :]

        phase = float(rng.uniform(0, 2 * np.pi))
        cloud = 0.5 + 0.5 * np.sin(xx * rng.uniform(2.0, 3.6) + phase) * np.cos(yy * 2.4 - phase)
        canvas += (cloud[:, :, None] ** 1.8) * (c2 * 0.34)[None, None, :]

        # Pick scene composition based on prompt/genre semantics
        if any(k in prompt_text for k in ("study", "book", "desk", "library", "window", "cozy", "room")) or genre == "Lo-Fi":
            # Glowing window overlooking forest/night + warm desk & book stack silhouettes + lamp glow
            tree_ridge = 0.22 - 0.14 * np.sin(xx * 9.0 + phase) - 0.08 * np.cos(xx * 19.0)
            outside_trees = yy > tree_ridge
            canvas[outside_trees] = canvas[outside_trees] * 0.45 + (bg * 0.65)
            # Warm desk surface + stacked books + glowing desk lamp
            lamp_dist = np.sqrt((xx + 0.36) ** 2 + (yy - 0.30) ** 2)
            canvas += np.exp(-(lamp_dist ** 2) / 0.14)[:, :, None] * (np.array([1.0, 0.72, 0.32], dtype=np.float32) * 0.65)[None, None, :]
            desk = yy > 0.56
            canvas[desk] = np.array([0.07, 0.04, 0.03], dtype=np.float32)
            books = (xx > -0.10) & (xx < 0.38) & (yy > 0.44) & (yy <= 0.56)
            canvas[books] = c2 * 0.35 + bg * 0.5
            # Window frame mullions
            frame = (np.abs(xx) < 0.025) | (np.abs(yy + 0.05) < 0.022) | (np.abs(xx) > 0.88) | (yy < -0.88)
            canvas[frame] = np.array([0.03, 0.03, 0.04], dtype=np.float32)
        elif any(k in prompt_text for k in ("city", "neon", "cyber", "street", "car", "highway")) or genre in ("Synthwave", "Hip-Hop"):
            # Neon skyline silhouettes + water/road reflection grid
            horizon = 0.25
            b_heights = np.zeros(size, dtype=np.float32) + horizon
            for _ in range(18):
                bx = float(rng.uniform(-0.95, 0.95))
                bw = float(rng.uniform(0.05, 0.16))
                bh = float(rng.uniform(0.18, 0.72))
                mask = np.abs(xx[0] - bx) < bw
                b_heights[mask] = np.minimum(b_heights[mask], horizon - bh)
            city = (yy > b_heights[None, :]) & (yy < horizon)
            canvas[city] = bg * 0.65 + np.array([0.02, 0.02, 0.05], dtype=np.float32)
            reflect = yy >= horizon
            canvas[reflect] = canvas[reflect] * 0.5 + (np.exp(-((yy[reflect] - horizon) ** 2) / 0.04)[:, None] * (c2 * 0.55))
        elif any(k in prompt_text for k in ("nature", "forest", "mountain", "ocean", "sea", "wave", "rain", "peaceful")) or genre in ("Ambient", "Orchestral", "Classical"):
            # Layered mountain ridges / misty water horizon + sun/moon glow
            orb_x, orb_y = float(rng.uniform(-0.35, 0.35)), float(rng.uniform(-0.45, -0.05))
            d_orb = np.sqrt((xx - orb_x) ** 2 + (yy - orb_y) ** 2)
            canvas += np.exp(-(d_orb ** 2) / 0.08)[:, :, None] * (hi * 0.65)[None, None, :]
            for layer in range(3):
                base_y = 0.08 + layer * 0.22
                amp = 0.14 - layer * 0.025
                ridge = base_y + amp * np.sin(xx * (2.6 + layer * 1.4) + phase + layer) + 0.05 * np.cos(xx * 6.5 - layer)
                m_mask = yy > ridge
                shade = (0.35 - layer * 0.10) * c1 + bg * (0.65 + layer * 0.10)
                canvas[m_mask] = shade
        else:
            # Radiant celestial portal + tempo waveform ribbons
            orb_x, orb_y = float(rng.uniform(-0.22, 0.22)), float(rng.uniform(-0.22, 0.12))
            dist = np.sqrt((xx - orb_x) ** 2 + (yy - orb_y) ** 2)
            canvas += np.exp(-(dist ** 2) / 0.14)[:, :, None] * (c2 * 0.55)[None, None, :]
            ring = np.exp(-(((dist - 0.34) / 0.018) ** 2))
            canvas += ring[:, :, None] * (hi * 0.72)[None, None, :]

        # Delicate starlight bokeh & filmic vignette
        for _ in range(28):
            sx, sy = rng.uniform(-0.9, 0.9, size=2)
            sr = float(rng.uniform(0.012, 0.032))
            rad_px = int(sr * size * 2.2) + 2
            cx_px = int((sx + 1.0) * 0.5 * (size - 1))
            cy_px = int((sy + 1.0) * 0.5 * (size - 1))
            y0, y1 = max(0, cy_px - rad_px), min(size, cy_px + rad_px + 1)
            x0, x1 = max(0, cx_px - rad_px), min(size, cx_px + rad_px + 1)
            if y1 <= y0 or x1 <= x0:
                continue
            glow = np.exp(-(((xx[y0:y1, x0:x1] - sx) ** 2 + (yy[y0:y1, x0:x1] - sy) ** 2) / (sr ** 2)))
            canvas[y0:y1, x0:x1] += glow[:, :, None] * (hi * rng.uniform(0.28, 0.65))[None, None, :]

        vignette = 1.0 - 0.45 * np.clip((xx ** 2 + yy ** 2) / 1.85, 0.0, 1.0)
        canvas *= vignette[:, :, None]
        canvas = np.clip(canvas, 0.0, 1.0)
        canvas = canvas * canvas * (3.0 - 2.0 * canvas)
        rgb_uint8 = np.clip(canvas * 255.0, 0, 255).astype(np.uint8)
        return _encode_rgb_png(rgb_uint8)

    def _remove_old_cover(self, cover_path: str) -> None:
        if not cover_path:
            return
        old = Path(cover_path)
        if old.exists() and old.is_file():
            try:
                old.unlink()
            except OSError as exc:
                logger.debug("Could not unlink old cover %s: %s", old, exc)

    def generate_and_save_cover(
        self, track_id: int, variation_seed: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """Generate unique AI artwork for `track_id` and persist it permanently."""
        track = fetch_track_by_id(track_id)
        if track is None:
            return None

        old_cover_path = track.get("cover_path") or ""
        seed_val = variation_seed or uuid.uuid4().hex[:10]
        seed_int = int.from_bytes(
            hashlib.sha256(f"{track_id}:{seed_val}".encode("utf-8")).digest()[:4],
            "little",
        )

        with get_connection() as conn:
            conn.execute(
                "UPDATE tracks SET cover_status = 'generating' WHERE id = ?",
                (track_id,),
            )

        try:
            visual_prompt = self.build_artwork_prompt(track, variation_seed=seed_val)
            raw_bytes: Optional[bytes] = None

            if self.settings.hf_configured:
                raw_bytes = self._try_huggingface_image(visual_prompt)
            if raw_bytes is None and self.settings.openai_configured:
                raw_bytes = self._try_openai_image(visual_prompt)
            if raw_bytes is None:
                raw_bytes = self._try_pollinations_image(visual_prompt, seed_int)
            if raw_bytes is None:
                raw_bytes = self._try_aihorde_image(visual_prompt, seed_int)
            if raw_bytes is None:
                raw_bytes = self._render_expressive_artwork_png(track, seed_val)

            detected = detect_image_format(raw_bytes) or (".png", "image/png")
            ext, _ = detected
            self.settings.cover_art_dir.mkdir(parents=True, exist_ok=True)
            dest = self.settings.cover_art_dir / f"cover_{track_id}_{uuid.uuid4().hex[:10]}{ext}"
            dest.write_bytes(raw_bytes)

            now_iso = utc_now_iso()
            with get_connection() as conn:
                conn.execute(
                    """
                    UPDATE tracks
                    SET cover_path = ?, cover_status = 'ready', cover_source = 'ai', cover_updated_at = ?
                    WHERE id = ?
                    """,
                    (str(dest), now_iso, track_id),
                )

            if old_cover_path and old_cover_path != str(dest):
                self._remove_old_cover(old_cover_path)

            return fetch_track_by_id(track_id)
        except Exception as exc:
            logger.exception("Cover art generation failed for track %s: %s", track_id, exc)
            with get_connection() as conn:
                conn.execute(
                    "UPDATE tracks SET cover_status = 'failed' WHERE id = ?",
                    (track_id,),
                )
            return None

    def save_uploaded_cover(
        self, track_id: int, content: bytes, ext: str
    ) -> Optional[Dict[str, Any]]:
        """Persist a user-uploaded cover image for `track_id` cleanly."""
        track = fetch_track_by_id(track_id)
        if track is None:
            return None

        old_cover_path = track.get("cover_path") or ""
        self.settings.cover_art_dir.mkdir(parents=True, exist_ok=True)
        dest = self.settings.cover_art_dir / f"cover_{track_id}_{uuid.uuid4().hex[:10]}{ext}"
        dest.write_bytes(content)

        now_iso = utc_now_iso()
        with get_connection() as conn:
            conn.execute(
                """
                UPDATE tracks
                SET cover_path = ?, cover_status = 'ready', cover_source = 'uploaded', cover_updated_at = ?
                WHERE id = ?
                """,
                (str(dest), now_iso, track_id),
            )

        if old_cover_path and old_cover_path != str(dest):
            self._remove_old_cover(old_cover_path)

        return fetch_track_by_id(track_id)


_cover_singleton: Optional[CoverArtService] = None


def get_cover_art_service() -> CoverArtService:
    global _cover_singleton
    if _cover_singleton is None:
        _cover_singleton = CoverArtService()
    return _cover_singleton
