from __future__ import annotations

import io
import wave
from pathlib import Path
from typing import Tuple

import numpy as np


def normalize_stereo_audio(audio: np.ndarray, target_peak: float = 0.88) -> np.ndarray:
    """
    Normalize a float32 stereo/mono waveform with gentle soft clipping to prevent harsh distortion.
    Returns shape (num_samples, 2) float32 in [-1.0, 1.0].
    """
    if audio.ndim == 1:
        audio = np.stack([audio, audio], axis=-1)
    elif audio.ndim == 2 and audio.shape[0] == 2 and audio.shape[1] != 2:
        audio = audio.T

    # Soft-clip saturation (tanh curve for warm analog headroom)
    audio = np.tanh(audio * 1.15) / np.tanh(1.15)

    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    if peak > 1e-6:
        audio = audio * (target_peak / peak)

    return np.clip(audio, -1.0, 1.0).astype(np.float32)


def apply_fade(audio: np.ndarray, sample_rate: int, fade_in_s: float = 0.08, fade_out_s: float = 1.2) -> np.ndarray:
    """Apply smooth cosine fade-in and fade-out to avoid clicks and abrupt endings."""
    n = audio.shape[0]
    in_samples = min(int(fade_in_s * sample_rate), n // 4)
    out_samples = min(int(fade_out_s * sample_rate), n // 3)

    if in_samples > 0:
        curve_in = (0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, in_samples)))).astype(np.float32)
        audio[:in_samples] *= curve_in[:, None]

    if out_samples > 0:
        curve_out = (0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, out_samples)))).astype(np.float32)
        audio[-out_samples:] *= curve_out[:, None]

    return audio


def write_wav_file(path: Path, audio: np.ndarray, sample_rate: int = 44100) -> Path:
    """Write float32 [-1, 1] stereo audio array to 16-bit PCM WAV file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    stereo = normalize_stereo_audio(audio)
    pcm16 = (stereo * 32767.0).astype(np.int16)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)  # 16-bit
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())

    return path


def save_raw_audio_bytes(raw_bytes: bytes, target_path: Path) -> Tuple[Path, str]:
    """
    Save bytes returned from an external audio API (WAV or FLAC/MP3).
    If WAV/RIFF header is detected, save as .wav; otherwise inspect header or convert if needed.
    """
    target_path.parent.mkdir(parents=True, exist_ok=True)
    if raw_bytes[:4] == b"RIFF":
        final_path = target_path.with_suffix(".wav")
        final_path.write_bytes(raw_bytes)
        return final_path, "audio/wav"
    if raw_bytes[:4] == b"fLaC":
        final_path = target_path.with_suffix(".flac")
        final_path.write_bytes(raw_bytes)
        return final_path, "audio/flac"
    if raw_bytes[:3] == b"ID3" or (len(raw_bytes) > 2 and raw_bytes[0] == 0xFF and (raw_bytes[1] & 0xE0) == 0xE0):
        final_path = target_path.with_suffix(".mp3")
        final_path.write_bytes(raw_bytes)
        return final_path, "audio/mpeg"

    # Fallback: try scipy wavfile or write as wav
    final_path = target_path.with_suffix(".wav")
    try:
        from scipy.io import wavfile
        sr, data = wavfile.read(io.BytesIO(raw_bytes))
        wavfile.write(str(final_path), sr, data)
        return final_path, "audio/wav"
    except Exception:
        final_path.write_bytes(raw_bytes)
        return final_path, "audio/wav"


def get_audio_media_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".mp3":
        return "audio/mpeg"
    if ext == ".flac":
        return "audio/flac"
    if ext == ".ogg":
        return "audio/ogg"
    return "audio/wav"
