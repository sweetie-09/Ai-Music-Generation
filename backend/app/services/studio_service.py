from __future__ import annotations

import asyncio
import json
import logging
import math
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from pydub import AudioSegment
from pydub.effects import normalize as pydub_normalize
from scipy import ndimage, signal

from app.config import get_settings
from app.database.db import (
    fetch_track_by_id,
    get_connection,
    utc_now_iso,
)
from app.services.audio_generation import AlgorithmicMidiEngine
from app.services.recommendation_service import get_recommendation_service
from app.utils.audio_utils import write_wav_file

logger = logging.getLogger(__name__)


def _configure_ffmpeg() -> Optional[str]:
    """Ensure pydub uses bundled imageio-ffmpeg binary when system ffmpeg is absent."""
    sys_ffmpeg = shutil.which("ffmpeg")
    if sys_ffmpeg:
        AudioSegment.converter = sys_ffmpeg
        AudioSegment.ffmpeg = sys_ffmpeg
        return sys_ffmpeg
    try:
        import imageio_ffmpeg

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).exists():
            AudioSegment.converter = exe
            AudioSegment.ffmpeg = exe
            return exe
    except Exception as exc:
        logger.warning("imageio-ffmpeg lookup failed: %s", exc)
    return None


FFMPEG_BIN = _configure_ffmpeg()


def _load_audio_segment(path: Path) -> AudioSegment:
    ffmpeg_exe = _configure_ffmpeg()
    if path.suffix.lower() == ".wav":
        return AudioSegment.from_wav(str(path))
    if shutil.which("ffprobe") or not ffmpeg_exe:
        return AudioSegment.from_file(str(path))
    # Decode non-WAV audio via bundled ffmpeg without requiring ffprobe
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = Path(tmp.name)
    try:
        subprocess.run(
            [ffmpeg_exe, "-y", "-loglevel", "error", "-i", str(path), str(tmp_wav)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        return AudioSegment.from_wav(str(tmp_wav))
    finally:
        tmp_wav.unlink(missing_ok=True)


def _extract_peaks_from_segment(seg: AudioSegment, num_bins: int = 120) -> Dict[str, Any]:
    """Compute normalized peak amplitudes directly from an in-memory AudioSegment."""
    duration_ms = len(seg)
    samples = np.array(seg.get_array_of_samples(), dtype=np.float32)
    if seg.channels > 1:
        samples = samples.reshape((-1, seg.channels)).mean(axis=1)

    max_val = float(1 << (8 * seg.sample_width - 1))
    if max_val > 0:
        samples = samples / max_val

    if samples.size == 0:
        return {"peaks": [0.05] * num_bins, "duration_ms": 0, "sample_rate": seg.frame_rate}

    bins = np.array_split(np.abs(samples), num_bins)
    raw_peaks = np.array([float(b.max()) if b.size else 0.0 for b in bins], dtype=np.float32)
    peak_max = float(raw_peaks.max()) if raw_peaks.size else 1.0
    if peak_max > 1e-6:
        raw_peaks = raw_peaks / peak_max

    peaks = [round(float(max(0.04, min(1.0, p))), 3) for p in raw_peaks]
    return {
        "peaks": peaks,
        "duration_ms": int(duration_ms),
        "sample_rate": int(seg.frame_rate),
    }


def extract_waveform_peaks(audio_path: Path, num_bins: int = 120) -> Dict[str, Any]:
    """Compute normalized peak amplitudes from a real audio file for DAW waveform display."""
    seg = _load_audio_segment(audio_path)
    return _extract_peaks_from_segment(seg, num_bins=num_bins)


def _persist_new_library_track(
    title: str,
    mood: str,
    genre: str,
    tempo: int,
    instruments: List[str],
    duration_sec: int,
    prompt: str,
    audio_path: Path,
    engine_tag: str,
    user_id: Optional[int],
    raw_params: Dict[str, Any],
) -> Dict[str, Any]:
    now_iso = utc_now_iso()
    structured = {
        "title": title,
        "mood": mood,
        "genre": genre,
        "tempo": tempo,
        "instruments": instruments,
        "duration": duration_sec,
        "description": prompt or f"Edited in Studio Mode ({engine_tag}).",
    }

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO tracks (
                user_id, title, mood, genre, tempo, instruments, duration,
                prompt, structured_prompt, audio_path,
                generation_engine, is_ai_audio, created_at, is_favorite
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)
            """,
            (
                user_id,
                title,
                mood,
                genre,
                int(tempo),
                json.dumps(instruments),
                max(1, int(duration_sec)),
                prompt,
                json.dumps(structured),
                str(audio_path),
                engine_tag,
                now_iso,
            ),
        )
        new_id = int(cur.lastrowid)
        conn.execute(
            """
            INSERT INTO generation_history (
                track_id, generation_parameters, status, error_message, created_at
            ) VALUES (?, ?, 'completed', NULL, ?)
            """,
            (new_id, json.dumps(raw_params), now_iso),
        )

    track = fetch_track_by_id(new_id)
    if track is None:
        raise RuntimeError("Failed to reload saved studio track")

    try:
        get_recommendation_service().index_track(track)
    except Exception as exc:
        logger.warning("Vector indexing skipped for studio track %s: %s", new_id, exc)

    return track


class StudioService:
    """
    Multitrack Studio Mode service:
    - Demucs AI stem separation (with Spectral HPSS fallback when offline/uncached)
    - FFmpeg + Pydub trimming, merging, crossfade extension, and multitrack mixing
    - Preserves original tracks and saves/exports WAV or MP3 compositions
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self.midi_engine = AlgorithmicMidiEngine()
        self._demucs_model = None

    def separate_stems(
        self, track: Dict[str, Any], mode: str = "stems", engine: str = "auto"
    ) -> Dict[str, Any]:
        track_id = int(track["id"])
        source_path = Path(track["audio_path"])
        if not source_path.exists():
            raise FileNotFoundError("Source audio file not found on disk")

        sep_mode = "vocals_instrumental" if mode == "vocals_instrumental" else "stems"
        eng_pref = "fast" if engine == "fast" else "auto"
        stem_dir = self.settings.studio_stems_dir / f"track_{track_id}"
        stem_dir.mkdir(parents=True, exist_ok=True)
        src_sig = f"{source_path.name}:{int(source_path.stat().st_mtime_ns)}:{eng_pref}"

        manifest_name = "manifest_vocals.json" if sep_mode == "vocals_instrumental" else "manifest.json"
        manifest_path = stem_dir / manifest_name
        if manifest_path.exists():
            try:
                cached = json.loads(manifest_path.read_text(encoding="utf-8"))
                if (
                    cached.get("source_sig") == src_sig
                    and cached.get("stems")
                    and all((stem_dir / s["filename"]).exists() for s in cached["stems"])
                ):
                    return cached
            except Exception:
                pass

        # Attempt Demucs separation unless fast DSP mode is explicitly requested
        engine_used, stem_files = ("", [])
        if eng_pref != "fast":
            engine_used, stem_files = self._try_demucs_separation(source_path, stem_dir, mode=sep_mode)
        if not stem_files:
            engine_used = "spectral_hpss_separator"
            stem_files = self._spectral_hpss_separation(source_path, stem_dir, mode=sep_mode)

        stems_meta: List[Dict[str, Any]] = []
        for stem_name, file_path in stem_files:
            wf = extract_waveform_peaks(file_path, num_bins=120)
            seg_stem = _load_audio_segment(file_path)
            max_amp = float(1 << (8 * seg_stem.sample_width - 1)) or 1.0
            arr_stem = np.array(seg_stem.get_array_of_samples(), dtype=np.float32) / max_amp
            rms = round(float(np.sqrt(np.mean(arr_stem**2))) if arr_stem.size else 0.0, 4)
            stems_meta.append(
                {
                    "stem_name": stem_name,
                    "filename": file_path.name,
                    "stream_url": f"/api/studio/stem/{track_id}/{stem_name}",
                    "peaks": wf["peaks"],
                    "duration_ms": wf["duration_ms"],
                    "rms": rms,
                }
            )

        result = {
            "track_id": track_id,
            "mode": sep_mode,
            "source_sig": src_sig,
            "separation_engine": engine_used,
            "stems": stems_meta,
        }
        manifest_path.write_text(json.dumps(result), encoding="utf-8")
        return result

    def _try_demucs_separation(
        self, source_path: Path, stem_dir: Path, mode: str = "stems"
    ) -> Tuple[str, List[Tuple[str, Path]]]:
        """Run Meta Demucs (htdemucs_6s) if model weights are available locally or downloadable."""
        if self.settings.low_memory_mode:
            logger.info("Low-memory mode active; using lightweight Spectral HPSS stem separation.")
            return "", []
        try:
            import torch
            import soundfile as sf
            from demucs.apply import apply_model
            from demucs.pretrained import get_model

            model_name = "htdemucs_6s"
            if self._demucs_model is None:
                model = get_model(model_name)
                model.cpu()
                model.eval()
                self._demucs_model = model
            model = self._demucs_model

            seg = _load_audio_segment(source_path).set_frame_rate(model.samplerate).set_channels(2)
            raw = np.array(seg.get_array_of_samples(), dtype=np.float32).reshape((-1, 2))
            max_val = float(1 << (8 * seg.sample_width - 1))
            audio_np = (raw / max_val).T  # shape (2, N)

            wav_tensor = torch.from_numpy(audio_np).unsqueeze(0)  # (1, 2, N)
            with torch.no_grad():
                sources = apply_model(model, wav_tensor, device="cpu", split=True, overlap=0.25)

            # sources shape: (1, num_sources, 2, N)
            source_names = list(model.sources)
            if mode == "vocals_instrumental":
                vocals_idx = source_names.index("vocals") if "vocals" in source_names else None
                vocals_arr = (
                    sources[0, vocals_idx].cpu().numpy().T
                    if vocals_idx is not None
                    else np.zeros((audio_np.shape[1], 2), dtype=np.float32)
                )
                inst_arr = np.zeros_like(vocals_arr)
                for idx, src_key in enumerate(source_names):
                    if src_key != "vocals":
                        inst_arr += sources[0, idx].cpu().numpy().T

                voc_file = stem_dir / "vocals.wav"
                inst_file = stem_dir / "instrumental.wav"
                sf.write(str(voc_file), np.clip(vocals_arr, -1.0, 1.0), model.samplerate, subtype="PCM_16")
                sf.write(str(inst_file), np.clip(inst_arr, -1.0, 1.0), model.samplerate, subtype="PCM_16")
                return f"demucs:{model_name}", [("Vocals", voc_file), ("Instrumental", inst_file)]

            label_map = {
                "piano": "Piano",
                "drums": "Drums",
                "bass": "Bass",
                "guitar": "Guitar",
                "other": "Other",
                "vocals": "Vocals",
            }
            outputs: List[Tuple[str, Path]] = []
            for idx, src_key in enumerate(source_names):
                stem_arr = sources[0, idx].cpu().numpy().T  # (N, 2)
                if float(np.max(np.abs(stem_arr))) < 1e-4 and src_key == "vocals":
                    continue
                display_name = label_map.get(src_key, src_key.title())
                out_file = stem_dir / f"{display_name.lower()}.wav"
                sf.write(str(out_file), np.clip(stem_arr, -1.0, 1.0), model.samplerate, subtype="PCM_16")
                outputs.append((display_name, out_file))

            if outputs:
                return f"demucs:{model_name}", outputs
        except Exception as exc:
            logger.info("Demucs separation unavailable/fallback (%s)", exc)

        return "", []

    def _spectral_hpss_separation(
        self, source_path: Path, stem_dir: Path, mode: str = "stems"
    ) -> List[Tuple[str, Path]]:
        """
        Real DSP Harmonic-Percussive Source Separation + Multi-Band Soft Masking
        producing clean, phase-coherent stereo WAV stems with low memory footprint.
        """
        import gc

        seg = _load_audio_segment(source_path).set_channels(2)
        sr = seg.frame_rate
        raw = np.array(seg.get_array_of_samples(), dtype=np.float32).reshape((-1, 2))
        max_val = float(1 << (8 * seg.sample_width - 1))
        stereo = raw / max_val  # (N, 2)
        n_samples = stereo.shape[0]
        del seg, raw

        nperseg = 1024 if self.settings.low_memory_mode else 2048
        noverlap = 512 if self.settings.low_memory_mode else 1536
        freqs, _, Z_l_raw = signal.stft(stereo[:, 0], fs=sr, nperseg=nperseg, noverlap=noverlap)
        _, _, Z_r_raw = signal.stft(stereo[:, 1], fs=sr, nperseg=nperseg, noverlap=noverlap)
        Z_l = Z_l_raw.astype(np.complex64, copy=False)
        Z_r = Z_r_raw.astype(np.complex64, copy=False)
        del Z_l_raw, Z_r_raw

        mag = (0.5 * (np.abs(Z_l) + np.abs(Z_r))).astype(np.float32, copy=False)

        # HPSS median filtering across time (harmonic) and frequency (percussive)
        H_spec = ndimage.median_filter(mag, size=(1, 17)).astype(np.float32, copy=False)
        P_spec = ndimage.median_filter(mag, size=(17, 1)).astype(np.float32, copy=False)
        del mag
        eps = np.float32(1e-8)
        H_sq = H_spec * H_spec
        P_sq = P_spec * P_spec
        del H_spec, P_spec
        denom = H_sq + P_sq + eps
        mask_harm = (H_sq / denom).astype(np.float32, copy=False)
        mask_perc = (P_sq / denom).astype(np.float32, copy=False)
        del H_sq, P_sq, denom

        f = freqs.astype(np.float32)[:, None]
        if mode == "vocals_instrumental":
            # Mid-center vocal formant band weighted by L/R phase similarity, exact sample alignment
            lr_diff = np.abs(Z_l - Z_r)
            lr_sum = np.abs(Z_l) + np.abs(Z_r) + eps
            center_sim = np.clip(1.0 - (lr_diff / lr_sum), 0.0, 1.0).astype(np.float32, copy=False)
            w_vocal = (
                mask_harm
                * center_sim
                * np.clip((f - 220.0) / 140.0, 0.0, 1.0).astype(np.float32)
                * np.clip((3800.0 - f) / 800.0, 0.0, 1.0).astype(np.float32)
            )
            Z_mid = np.float32(0.5) * (Z_l + Z_r)
            del Z_l, Z_r, mask_harm, mask_perc, lr_diff, lr_sum, center_sim
            _, v_mid = signal.istft(Z_mid * w_vocal, fs=sr, nperseg=nperseg, noverlap=noverlap)
            del Z_mid, w_vocal
            if len(v_mid) < n_samples:
                v_mid = np.pad(v_mid, (0, n_samples - len(v_mid)))
            v_mid = v_mid[:n_samples]
            voc_arr = np.column_stack([v_mid, v_mid]).astype(np.float32)
            del v_mid
            inst_arr = (stereo - (voc_arr * np.float32(0.85))).astype(np.float32)
            del stereo
            voc_path = stem_dir / "vocals.wav"
            inst_path = stem_dir / "instrumental.wav"
            write_wav_file(voc_path, np.clip(voc_arr, -1.0, 1.0), sample_rate=sr)
            write_wav_file(inst_path, np.clip(inst_arr, -1.0, 1.0), sample_rate=sr)
            del voc_arr, inst_arr
            gc.collect()
            return [("Vocals", voc_path), ("Instrumental", inst_path)]

        del stereo

        # Compute and write one stem at a time in float32 to keep peak RAM minimal on 512MB hosts
        def _build_stem_mask(stem_name: str) -> np.ndarray:
            if stem_name == "Drums":
                return (mask_perc * np.clip((f - 45.0) / 30.0, 0.25, 1.0)).astype(np.float32, copy=False)
            if stem_name == "Bass":
                return (mask_harm * np.clip((260.0 - f) / 100.0, 0.0, 1.0)).astype(np.float32, copy=False)
            if stem_name == "Guitar":
                w_g = np.clip((f - 200.0) / 120.0, 0.0, 1.0) * np.clip((1800.0 - f) / 400.0, 0.0, 1.0)
                return (mask_harm * w_g * np.float32(0.65)).astype(np.float32, copy=False)
            if stem_name == "Piano":
                w_p = np.clip((f - 180.0) / 120.0, 0.0, 1.0) * np.clip((5500.0 - f) / 1000.0, 0.0, 1.0)
                return (mask_harm * w_p * np.float32(0.72)).astype(np.float32, copy=False)
            w_o = np.clip((f - 1600.0) / 600.0, 0.0, 1.0)
            return ((mask_harm * w_o) + (mask_perc * np.float32(0.08))).astype(np.float32, copy=False)

        outputs: List[Tuple[str, Path]] = []
        for stem_name in ("Drums", "Bass", "Guitar", "Piano", "Other"):
            m = _build_stem_mask(stem_name)
            _, y_l = signal.istft(Z_l * m, fs=sr, nperseg=nperseg, noverlap=noverlap)
            _, y_r = signal.istft(Z_r * m, fs=sr, nperseg=nperseg, noverlap=noverlap)
            del m
            stem_stereo = np.stack([y_l[:n_samples], y_r[:n_samples]], axis=-1).astype(np.float32)
            del y_l, y_r
            out_path = stem_dir / f"{stem_name.lower()}.wav"
            write_wav_file(out_path, stem_stereo, sample_rate=sr)
            del stem_stereo
            outputs.append((stem_name, out_path))

        del Z_l, Z_r, mask_harm, mask_perc
        gc.collect()
        return outputs

    def get_stem_file(self, track_id: int, stem_name: str) -> Path:
        safe_stem = Path(stem_name).name.lower()
        if not safe_stem.endswith(".wav"):
            safe_stem = f"{safe_stem}.wav"
        path = self.settings.studio_stems_dir / f"track_{track_id}" / safe_stem
        if not path.exists():
            raise FileNotFoundError("Stem file not found")
        return path

    def trim_track(
        self,
        track: Dict[str, Any],
        start_ms: int,
        end_ms: int,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        seg = _load_audio_segment(Path(track["audio_path"]))
        total_ms = len(seg)
        s_ms = max(0, min(int(start_ms), max(0, total_ms - 500)))
        e_ms = max(s_ms + 500, min(int(end_ms), total_ms))

        trimmed = seg[s_ms:e_ms].fade_in(15).fade_out(30)
        out_name = f"trim_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        trimmed.export(str(out_path), format="wav")

        dur_sec = max(1, round(len(trimmed) / 1000))
        new_title = (title or f"{track['title']} (Trimmed)").strip()[:95]

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=track["mood"],
                genre=track["genre"],
                tempo=track["tempo"],
                instruments=track["instruments"],
                duration_sec=dur_sec,
                prompt=f"Trimmed {s_ms/1000:.1f}s–{e_ms/1000:.1f}s from {track['title']}",
                audio_path=out_path,
                engine_tag="studio_ffmpeg_trim",
                user_id=user_id,
                raw_params={"action": "trim", "source_id": track["id"], "start_ms": s_ms, "end_ms": e_ms},
            )

        wf = extract_waveform_peaks(out_path)
        return {
            "filename": out_name,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    def merge_tracks(
        self,
        tracks: List[Dict[str, Any]],
        crossfade_ms: int = 500,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        if len(tracks) < 2:
            raise ValueError("Select at least 2 tracks to merge")

        segments: List[AudioSegment] = []
        base_sr = 44100
        for t in tracks:
            seg = _load_audio_segment(Path(t["audio_path"])).set_frame_rate(base_sr).set_channels(2)
            segments.append(seg)

        merged = segments[0]
        for nxt in segments[1:]:
            cf = min(int(crossfade_ms), max(0, min(len(merged), len(nxt)) // 3))
            merged = merged.append(nxt, crossfade=cf)

        merged = pydub_normalize(merged)
        out_name = f"merge_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        merged.export(str(out_path), format="wav")

        dur_sec = max(1, round(len(merged) / 1000))
        lead = tracks[0]
        all_insts = sorted({i for t in tracks for i in (t.get("instruments") or [])})
        new_title = (title or f"{lead['title']} + Mix").strip()[:95]

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=lead["mood"],
                genre=lead["genre"],
                tempo=lead["tempo"],
                instruments=all_insts or lead["instruments"],
                duration_sec=dur_sec,
                prompt=f"Merged {', '.join(t['title'] for t in tracks)}",
                audio_path=out_path,
                engine_tag="studio_ffmpeg_merge",
                user_id=user_id,
                raw_params={"action": "merge", "track_ids": [t["id"] for t in tracks], "crossfade_ms": crossfade_ms},
            )

        wf = extract_waveform_peaks(out_path)
        return {
            "filename": out_name,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    def extend_track(
        self,
        track: Dict[str, Any],
        extra_seconds: int = 15,
        extend_mode: str = "ai_continuation",
        fade_out_sec: float = 1.5,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        orig_seg = _load_audio_segment(Path(track["audio_path"])).set_frame_rate(44100).set_channels(2)
        extra_sec = max(5, min(90, int(extra_seconds)))
        target_ms = extra_sec * 1000
        bpm = max(50, min(190, int(track.get("tempo") or 95)))
        bar_ms = max(1000, round((60000.0 / bpm) * 4.0))

        if extend_mode == "seamless_loop":
            # Take last complete 1-2 musical bars and loop smoothly to target extension length
            phrase_bars = 2 if len(orig_seg) >= bar_ms * 2 else 1
            phrase_ms = min(len(orig_seg), bar_ms * phrase_bars)
            tail_phrase = orig_seg[-phrase_ms:]
            ext_seg = AudioSegment.empty()
            while len(ext_seg) < target_ms + bar_ms:
                cf_loop = min(220, len(tail_phrase) // 4)
                ext_seg = tail_phrase if len(ext_seg) == 0 else ext_seg.append(tail_phrase, crossfade=cf_loop)
            ext_seg = ext_seg[:target_ms]
        else:
            # Compose a musically coherent continuation phrase matched to the track's key/mood/genre/BPM
            ext_tmp = self.settings.studio_stems_dir / f"ext_{uuid.uuid4().hex[:8]}.wav"
            structured = track.get("structured_prompt") or {}
            plan = {
                "mood": track["mood"],
                "genre": track["genre"],
                "tempo": bpm,
                "instruments": track["instruments"],
                "duration": extra_sec + 2,
                "musical_key": structured.get("musical_key", "C Major"),
                "energy_level": structured.get("energy_level", 0.6),
            }
            self.midi_engine.compose_and_render(plan=plan, output_path=ext_tmp)
            ext_seg = _load_audio_segment(ext_tmp).set_frame_rate(44100).set_channels(2)[:target_ms]
            try:
                ext_tmp.unlink(missing_ok=True)
            except OSError:
                pass
            if orig_seg.dBFS != float("-inf") and ext_seg.dBFS != float("-inf"):
                ext_seg = ext_seg.apply_gain(orig_seg.dBFS - ext_seg.dBFS)

        cf = min(bar_ms // 4, 800, len(orig_seg) // 4, len(ext_seg) // 4)
        extended = orig_seg.append(ext_seg, crossfade=max(120, cf))
        fade_ms = max(0, min(5000, int(float(fade_out_sec) * 1000)))
        if fade_ms >= 200 and len(extended) > fade_ms:
            extended = extended.fade_out(fade_ms)
        extended = pydub_normalize(extended)

        out_name = f"extended_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        extended.export(str(out_path), format="wav")

        dur_sec = max(1, round(len(extended) / 1000))
        new_title = (title or f"{track['title']} (Extended)").strip()[:95]

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=track["mood"],
                genre=track["genre"],
                tempo=track["tempo"],
                instruments=track["instruments"],
                duration_sec=dur_sec,
                prompt=f"Extended {track['title']} by +{extra_sec}s",
                audio_path=out_path,
                engine_tag="studio_ai_extend",
                user_id=user_id,
                raw_params={"action": "extend", "source_id": track["id"], "extra_seconds": extra_sec},
            )

        wf = extract_waveform_peaks(out_path)
        return {
            "filename": out_name,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    def render_multitrack_mix(
        self,
        clips: List[Dict[str, Any]],
        export_format: str = "wav",
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        if not clips:
            raise ValueError("No tracks in Studio timeline")

        any_solo = any(bool(c.get("solo")) for c in clips)
        active_clips = [
            c
            for c in clips
            if not c.get("muted") and (not any_solo or c.get("solo"))
        ]
        if not active_clips:
            raise ValueError("All tracks are muted or excluded by Solo")

        prepared: List[Tuple[int, AudioSegment]] = []
        max_end_ms = 0
        ref_track: Optional[Dict[str, Any]] = None

        for clip in active_clips:
            tid = int(clip["track_id"])
            src_path, track = self._resolve_clip_source_path(
                track_id=tid,
                stem_name=clip.get("stem_name"),
                source_filename=clip.get("source_filename"),
            )
            if track is None or not src_path.exists():
                continue
            if ref_track is None:
                ref_track = track

            seg = _load_audio_segment(src_path).set_frame_rate(44100).set_channels(2)

            trim_s = max(0, int(clip.get("trim_start_ms") or 0))
            trim_e = int(clip.get("trim_end_ms") or len(seg))
            trim_e = max(trim_s + 200, min(trim_e, len(seg)))
            seg = seg[trim_s:trim_e]

            # Apply clip playback speed & transpose (semitones) cleanly
            speed = max(0.5, min(1.5, float(clip.get("speed", 1.0))))
            transpose = max(-12.0, min(12.0, float(clip.get("transpose", 0.0))))
            rate_factor = speed * (2.0 ** (transpose / 12.0))
            if abs(rate_factor - 1.0) > 0.015:
                altered_sr = max(8000, int(seg.frame_rate * rate_factor))
                seg = seg._spawn(seg.raw_data, overrides={"frame_rate": altered_sr}).set_frame_rate(44100)

            vol = max(0.01, min(1.5, float(clip.get("volume", 1.0))))
            gain_db = 20.0 * math.log10(vol)
            seg = seg.apply_gain(gain_db)

            pan_val = max(-1.0, min(1.0, float(clip.get("pan", 0.0))))
            if abs(pan_val) > 0.02:
                seg = seg.pan(pan_val)

            start_ms = max(0, int(clip.get("start_ms") or 0))
            prepared.append((start_ms, seg))
            max_end_ms = max(max_end_ms, start_ms + len(seg))

        if not prepared or max_end_ms <= 0:
            raise ValueError("Could not load any valid audio clips for mix")

        canvas = AudioSegment.silent(duration=max_end_ms, frame_rate=44100).set_channels(2)
        for pos_ms, seg in prepared:
            canvas = canvas.overlay(seg, position=pos_ms)

        canvas = pydub_normalize(canvas)
        fmt = "mp3" if export_format.lower() == "mp3" else "wav"

        # Always save WAV if persisting to SQLite library so HTML5 playback is universal, plus export requested format
        export_name = f"studio_mix_{uuid.uuid4().hex[:10]}.{fmt}"
        export_path = self.settings.generated_music_dir / export_name
        canvas.export(str(export_path), format=fmt)

        saved_track = None
        if save_as_track and ref_track is not None:
            dur_sec = max(1, round(len(canvas) / 1000))
            stem_labels = sorted({str(c.get("stem_name") or "Mix") for c in active_clips})
            new_title = (title or f"{ref_track['title']} (Studio Mix)").strip()[:95]
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=ref_track["mood"],
                genre=ref_track["genre"],
                tempo=ref_track["tempo"],
                instruments=stem_labels,
                duration_sec=dur_sec,
                prompt=f"Multitrack Studio Mix ({', '.join(stem_labels)})",
                audio_path=export_path,
                engine_tag="studio_multitrack_mix",
                user_id=user_id,
                raw_params={"action": "multitrack_mix", "clip_count": len(active_clips), "format": fmt},
            )

        wf = _extract_peaks_from_segment(canvas)
        return {
            "filename": export_name,
            "format": fmt,
            "download_url": f"/api/studio/export/{export_name}",
            "stream_url": f"/api/studio/export/{export_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    def _resolve_clip_source_path(
        self,
        track_id: int,
        stem_name: Optional[str] = None,
        source_filename: Optional[str] = None,
    ) -> Tuple[Path, Optional[Dict[str, Any]]]:
        track = fetch_track_by_id(int(track_id))
        if source_filename:
            safe_name = Path(source_filename).name
            cand = self.settings.generated_music_dir / safe_name
            if cand.exists():
                return cand, track
        if track is None:
            return Path(""), None
        if stem_name and str(stem_name).lower() not in {"full", "full mix", "voice", "ai voice"}:
            try:
                return self.get_stem_file(int(track_id), str(stem_name)), track
            except FileNotFoundError:
                pass
        return Path(track["audio_path"]), track

    def cut_clip_range(
        self,
        track_id: int,
        start_ms: int,
        end_ms: int,
        mode: str = "delete_selection",
        stem_name: Optional[str] = None,
        source_filename: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Operate on an actual audio file to either delete [start_ms, end_ms] or keep only that range."""
        src_path, track = self._resolve_clip_source_path(track_id, stem_name, source_filename)
        if not src_path.exists():
            raise FileNotFoundError("Source audio file not found")

        seg = _load_audio_segment(src_path).set_frame_rate(44100).set_channels(2)
        total_ms = len(seg)
        if total_ms < 400:
            raise ValueError("Clip is too short to edit range")

        s_ms = max(0, min(int(start_ms), total_ms - 200))
        e_ms = max(s_ms + 200, min(int(end_ms), total_ms))

        op_mode = "keep_selection" if mode == "keep_selection" else "delete_selection"
        if op_mode == "keep_selection":
            result_seg = seg[s_ms:e_ms].fade_in(12).fade_out(15)
        else:
            before = seg[:s_ms]
            after = seg[e_ms:]
            if len(before) < 150 and len(after) < 150:
                raise ValueError("Cannot delete entire clip; leave at least 0.2s remaining")
            if len(before) == 0:
                result_seg = after.fade_in(15)
            elif len(after) == 0:
                result_seg = before.fade_out(15)
            else:
                cf = min(35, len(before) // 4, len(after) // 4)
                result_seg = before.append(after, crossfade=cf)

        out_name = f"cut_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        result_seg.export(str(out_path), format="wav")
        wf = _extract_peaks_from_segment(result_seg)

        return {
            "filename": out_name,
            "mode": op_mode,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
            "track_id": int(track_id),
        }

    def split_clip_at_point(
        self,
        track_id: int,
        split_ms: int,
        stem_name: Optional[str] = None,
        source_filename: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Split an actual audio file into two real WAV clips at split_ms."""
        src_path, _ = self._resolve_clip_source_path(track_id, stem_name, source_filename)
        if not src_path.exists():
            raise FileNotFoundError("Source audio file not found")

        seg = _load_audio_segment(src_path).set_frame_rate(44100).set_channels(2)
        total_ms = len(seg)
        cut_ms = max(250, min(int(split_ms), total_ms - 250))
        if total_ms < 600:
            raise ValueError("Clip must be at least 0.6s long to split")

        left_seg = seg[:cut_ms].fade_out(12)
        right_seg = seg[cut_ms:].fade_in(12)

        left_name = f"split_a_{uuid.uuid4().hex[:10]}.wav"
        right_name = f"split_b_{uuid.uuid4().hex[:10]}.wav"
        left_path = self.settings.generated_music_dir / left_name
        right_path = self.settings.generated_music_dir / right_name

        left_seg.export(str(left_path), format="wav")
        right_seg.export(str(right_path), format="wav")

        wf_l = _extract_peaks_from_segment(left_seg)
        wf_r = _extract_peaks_from_segment(right_seg)

        return {
            "split_ms": cut_ms,
            "left": {
                "filename": left_name,
                "stream_url": f"/api/studio/export/{left_name}",
                "download_url": f"/api/studio/export/{left_name}",
                "duration_ms": wf_l["duration_ms"],
                "peaks": wf_l["peaks"],
            },
            "right": {
                "filename": right_name,
                "stream_url": f"/api/studio/export/{right_name}",
                "download_url": f"/api/studio/export/{right_name}",
                "duration_ms": wf_r["duration_ms"],
                "peaks": wf_r["peaks"],
            },
        }

    def edit_section(
        self,
        track: Dict[str, Any],
        start_ms: int,
        end_ms: int,
        edit_action: str = "replace",
        mood: Optional[str] = None,
        genre: Optional[str] = None,
        tempo: Optional[int] = None,
        instruments: Optional[List[str]] = None,
        prompt: Optional[str] = None,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Precisely replace, boost, soften, or fade out a selected time region of an existing track."""
        src = _load_audio_segment(Path(track["audio_path"])).set_frame_rate(44100).set_channels(2)
        total_ms = len(src)
        s_ms = max(0, min(int(start_ms), max(0, total_ms - 500)))
        e_ms = max(s_ms + 500, min(int(end_ms), total_ms))
        section_ms = e_ms - s_ms

        structured = track.get("structured_prompt") or {}
        target_mood = mood or track["mood"]
        target_genre = genre or track["genre"]
        target_tempo = int(tempo or track["tempo"] or 100)
        target_insts = instruments if instruments else list(track.get("instruments") or ["Piano"])
        orig_key = structured.get("musical_key", "C Major")
        action_mode = (edit_action or "replace").lower()

        before = src[:s_ms]
        orig_slice = src[s_ms:e_ms]
        after = src[e_ms:]

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            tmp_section_path = Path(tmp.name)

        try:
            if action_mode == "boost":
                rep_seg = orig_slice.high_pass_filter(90).apply_gain(4.0)
            elif action_mode == "soften":
                rep_seg = orig_slice.low_pass_filter(1800).apply_gain(-3.5)
            elif action_mode == "fade_out":
                rep_seg = orig_slice.fade_out(max(150, len(orig_slice) - 80)).apply_gain(-6.0)
            elif action_mode == "mute_cut":
                rep_seg = AudioSegment.silent(duration=section_ms, frame_rate=44100).set_channels(2)
            else:
                section_plan = {
                    "duration": max(2, math.ceil(section_ms / 1000.0) + 1),
                    "tempo": target_tempo,
                    "mood": target_mood,
                    "genre": target_genre,
                    "instruments": target_insts,
                    "musical_key": orig_key,
                    "energy_level": structured.get("energy_level", 0.72),
                }
                self.midi_engine.compose_and_render(section_plan, tmp_section_path)
                rep_seg = _load_audio_segment(tmp_section_path).set_frame_rate(44100).set_channels(2)
                rep_seg = rep_seg[:section_ms]
                if src.dBFS != float("-inf") and rep_seg.dBFS != float("-inf"):
                    rep_seg = rep_seg.apply_gain(src.dBFS - rep_seg.dBFS)

            cf_in = min(140, len(before) // 3, len(rep_seg) // 3)
            cf_out = min(140, len(rep_seg) // 3, len(after) // 3)

            combined = rep_seg
            if len(before) > 0:
                combined = before.append(combined, crossfade=cf_in)
            if len(after) > 0:
                combined = combined.append(after, crossfade=cf_out)
            combined = pydub_normalize(combined)
        finally:
            tmp_section_path.unlink(missing_ok=True)

        out_name = f"edit_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        combined.export(str(out_path), format="wav")

        dur_sec = max(1, round(len(combined) / 1000))
        new_title = (title or f"{track['title']} (Edited)").strip()[:95]
        edit_note = prompt.strip() if prompt else f"{target_mood} {target_genre} section replacement"

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=target_mood,
                genre=target_genre,
                tempo=target_tempo,
                instruments=target_insts,
                duration_sec=dur_sec,
                prompt=f"Edited {s_ms/1000:.1f}s–{e_ms/1000:.1f}s of {track['title']}: {edit_note}",
                audio_path=out_path,
                engine_tag="studio_section_edit",
                user_id=user_id,
                raw_params={
                    "action": "edit_section",
                    "source_id": track["id"],
                    "start_ms": s_ms,
                    "end_ms": e_ms,
                },
            )

        wf = _extract_peaks_from_segment(combined)
        return {
            "filename": out_name,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    async def generate_speech(
        self,
        text: str,
        voice_id: str = "aria",
        rate_pct: int = 0,
        pitch_hz: int = 0,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Generate real spoken AI voice audio using Edge neural TTS with offline pyttsx3 fallback."""
        voice_catalog = {
            "aria": ("en-US-AriaNeural", "Aria (Warm Studio)"),
            "guy": ("en-US-GuyNeural", "Guy (Natural Host)"),
            "jenny": ("en-US-JennyNeural", "Jenny (Clear Expressive)"),
            "ryan": ("en-GB-RyanNeural", "Ryan (British Narrator)"),
            "sonia": ("en-GB-SoniaNeural", "Sonia (Calm Poetic)"),
            "christopher": ("en-US-ChristopherNeural", "Christopher (Deep Cinematic)"),
        }
        voice_code, voice_label = voice_catalog.get(voice_id.lower(), voice_catalog["aria"])
        clamped_rate = max(-40, min(50, int(rate_pct)))
        clamped_pitch = max(-25, min(25, int(pitch_hz)))
        rate_str = f"{clamped_rate:+d}%"
        pitch_str = f"{clamped_pitch:+d}Hz"

        out_name = f"speech_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        engine_used = "edge_tts_neural"

        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp_mp3:
            tmp_mp3_path = Path(tmp_mp3.name)

        try:
            import edge_tts

            comm = edge_tts.Communicate(
                text=text.strip(),
                voice=voice_code,
                rate=rate_str,
                pitch=pitch_str,
            )
            await asyncio.wait_for(comm.save(str(tmp_mp3_path)), timeout=8.0)
            seg = _load_audio_segment(tmp_mp3_path).set_frame_rate(44100).set_channels(2)
            seg = pydub_normalize(seg)
            seg.export(str(out_path), format="wav")
        except Exception as exc:
            logger.info("Edge neural TTS fallback to offline SAPI5 (%s)", exc)
            engine_used = "pyttsx3_sapi5"

            def _run_sapi_tts() -> None:
                import pyttsx3
                try:
                    import pythoncom
                    pythoncom.CoInitialize()
                except Exception:
                    pythoncom = None

                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp_wav:
                    tmp_wav_path = Path(tmp_wav.name)
                try:
                    tts = pyttsx3.init()
                    base_rate = tts.getProperty("rate") or 175
                    tts.setProperty("rate", max(90, int(base_rate * (1.0 + clamped_rate / 100.0))))
                    tts.save_to_file(text.strip(), str(tmp_wav_path))
                    tts.runAndWait()
                    seg_local = _load_audio_segment(tmp_wav_path).set_frame_rate(44100).set_channels(2)
                    seg_local = pydub_normalize(seg_local)
                    seg_local.export(str(out_path), format="wav")
                finally:
                    tmp_wav_path.unlink(missing_ok=True)
                    if pythoncom is not None:
                        try:
                            pythoncom.CoUninitialize()
                        except Exception:
                            pass

            await asyncio.to_thread(_run_sapi_tts)
        finally:
            tmp_mp3_path.unlink(missing_ok=True)

        wf = extract_waveform_peaks(out_path)
        dur_sec = max(1, round(wf["duration_ms"] / 1000))
        new_title = (title or f"AI Voice — {text.strip()[:28]}").strip()[:95]

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood="Peaceful",
                genre="Ambient",
                tempo=100,
                instruments=["AI Voice"],
                duration_sec=dur_sec,
                prompt=f"[{voice_label}] {text.strip()[:220]}",
                audio_path=out_path,
                engine_tag=engine_used,
                user_id=user_id,
                raw_params={"action": "speech", "voice_id": voice_id, "rate_pct": clamped_rate},
            )

        return {
            "filename": out_name,
            "voice_id": voice_id,
            "voice_name": voice_label,
            "engine": engine_used,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }

    def remix_track(
        self,
        track: Dict[str, Any],
        remix_style: str = "lofi_chill",
        intensity: str = "balanced",
        mood: Optional[str] = None,
        genre: Optional[str] = None,
        tempo: Optional[int] = None,
        instruments: Optional[List[str]] = None,
        save_as_track: bool = True,
        title: Optional[str] = None,
        user_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Create a key-locked, beat-synced remix version of an existing track."""
        style_presets = {
            "lofi_chill": ("Relaxed", "Lo-Fi", 82, ["Piano", "Drums", "Bass"], -3.5, 4200, False),
            "club_edm": ("Energetic", "EDM", 128, ["Synthesizer", "Drums", "Bass"], -4.5, None, True),
            "synthwave_retro": ("Motivational", "Synthwave", 112, ["Synthesizer", "Drums", "Bass"], -3.5, 9500, True),
            "orchestral_epic": ("Cinematic", "Orchestral", 96, ["Violin", "Piano", "Drums"], -3.5, None, False),
            "acoustic_warm": ("Peaceful", "Jazz", 92, ["Guitar", "Piano", "Bass"], -3.0, 6800, False),
        }
        p_mood, p_genre, p_bpm, p_insts, orig_att_db, lowpass_hz, highpass_orig = style_presets.get(
            remix_style, ("Energetic", "EDM", 115, ["Synthesizer", "Drums", "Bass"], -3.5, None, False)
        )

        intensity_map = {
            "subtle": (1.5, -5.0),
            "balanced": (0.0, -1.5),
            "overhaul": (-3.0, 1.0),
        }
        orig_delta_db, layer_gain_db = intensity_map.get((intensity or "balanced").lower(), (0.0, -1.5))

        structured = track.get("structured_prompt") or {}
        orig_key = structured.get("musical_key", "C Major")
        target_mood = mood or p_mood
        target_genre = genre or p_genre
        orig_bpm = max(50, int(track.get("tempo") or 95))
        target_bpm = max(55, min(180, int(tempo or p_bpm)))
        target_insts = instruments if instruments else p_insts

        src = _load_audio_segment(Path(track["audio_path"])).set_frame_rate(44100).set_channels(2)
        speed_ratio = max(0.65, min(1.55, target_bpm / float(orig_bpm)))
        if abs(speed_ratio - 1.0) > 0.03:
            altered_sr = int(src.frame_rate * speed_ratio)
            src = src._spawn(src.raw_data, overrides={"frame_rate": altered_sr}).set_frame_rate(44100)

        if lowpass_hz:
            src = src.low_pass_filter(lowpass_hz)
        if highpass_orig or intensity == "overhaul":
            src = src.high_pass_filter(140)

        dur_sec = max(4, round(len(src) / 1000))

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            tmp_layer_path = Path(tmp.name)

        try:
            layer_plan = {
                "duration": dur_sec,
                "tempo": target_bpm,
                "mood": target_mood,
                "genre": target_genre,
                "instruments": target_insts,
                "musical_key": orig_key,
                "energy_level": 0.82 if (target_bpm >= 110 or intensity == "overhaul") else 0.58,
            }
            self.midi_engine.compose_and_render(layer_plan, tmp_layer_path)
            layer_seg = _load_audio_segment(tmp_layer_path).set_frame_rate(44100).set_channels(2)
            layer_seg = layer_seg[: len(src)]

            base_mix = src.apply_gain(orig_att_db + orig_delta_db)
            remixed = base_mix.overlay(layer_seg.apply_gain(layer_gain_db))
            remixed = pydub_normalize(remixed)
        finally:
            tmp_layer_path.unlink(missing_ok=True)

        out_name = f"remix_{uuid.uuid4().hex[:10]}.wav"
        out_path = self.settings.generated_music_dir / out_name
        remixed.export(str(out_path), format="wav")

        style_label = remix_style.replace("_", " ").title()
        new_title = (title or f"{track['title']} ({style_label} Remix)").strip()[:95]

        saved_track = None
        if save_as_track:
            saved_track = _persist_new_library_track(
                title=new_title,
                mood=target_mood,
                genre=target_genre,
                tempo=target_bpm,
                instruments=target_insts,
                duration_sec=dur_sec,
                prompt=f"{style_label} remix of {track['title']} at {target_bpm} BPM",
                audio_path=out_path,
                engine_tag="studio_ai_remix",
                user_id=user_id,
                raw_params={
                    "action": "remix",
                    "source_id": track["id"],
                    "remix_style": remix_style,
                    "tempo": target_bpm,
                },
            )

        wf = _extract_peaks_from_segment(remixed)
        return {
            "filename": out_name,
            "remix_style": remix_style,
            "download_url": f"/api/studio/export/{out_name}",
            "stream_url": f"/api/studio/export/{out_name}",
            "track": saved_track,
            "duration_ms": wf["duration_ms"],
            "peaks": wf["peaks"],
        }


_studio_singleton: Optional[StudioService] = None


def get_studio_service() -> StudioService:
    global _studio_singleton
    if _studio_singleton is None:
        _studio_singleton = StudioService()
    return _studio_singleton
