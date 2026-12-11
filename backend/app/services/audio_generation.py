from __future__ import annotations

import logging
import random
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np

from app.config import get_settings
from app.utils.audio_utils import apply_fade, save_raw_audio_bytes, write_wav_file

logger = logging.getLogger(__name__)

SAMPLE_RATE = 44100

_NOTE_BASE = {
    "C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3,
    "E": 4, "F": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8,
    "AB": 8, "A": 9, "A#": 10, "BB": 10, "B": 11,
}

_SCALES = {
    "major": [0, 2, 4, 5, 7, 9, 11],
    "minor": [0, 2, 3, 5, 7, 8, 10],
    "dorian": [0, 2, 3, 5, 7, 9, 10],
    "lydian": [0, 2, 4, 6, 7, 9, 11],  # #4 gives signature dreamy/floating lift
    "phrygian": [0, 1, 3, 5, 7, 8, 10],
    "pentatonic_major": [0, 2, 4, 7, 9],
    "pentatonic_minor": [0, 3, 5, 7, 10],
    "harmonic_minor": [0, 2, 3, 5, 7, 8, 11],
}

# Mood-first musical profiles so every mood sounds distinctly accurate
_MOOD_PROFILES: Dict[str, Dict[str, Any]] = {
    "Happy": {
        "scale": "major",
        "progression": [[0, 2, 4], [4, 6, 1], [5, 0, 2], [3, 5, 0]],  # I - V - vi - IV
        "contour": "ascending",
        "octave_shift": 0,
        "gate": 0.72,
        "velocity_mul": 1.08,
        "density": "upbeat",
        "chord_style": "bouncy",
        "reverb": 0.16,
    },
    "Sad": {
        "scale": "minor",
        "progression": [[0, 2, 4], [5, 0, 2], [3, 5, 0], [4, 6, 1]],  # i - VI - iv - v
        "contour": "descending",
        "octave_shift": -12,
        "gate": 1.08,
        "velocity_mul": 0.74,
        "density": "sparse",
        "chord_style": "sustained",
        "reverb": 0.28,
    },
    "Relaxed": {
        "scale": "pentatonic_major",
        "progression": [[1, 3, 5, 0], [4, 6, 1, 3], [0, 2, 4, 6], [5, 0, 2, 4]],  # ii7 - V7 - Imaj7 - vi7
        "contour": "wave",
        "octave_shift": 0,
        "gate": 0.96,
        "velocity_mul": 0.82,
        "density": "calm",
        "chord_style": "rolled",
        "reverb": 0.24,
    },
    "Energetic": {
        "scale": "minor",
        "progression": [[0, 2, 4], [5, 0, 2], [2, 4, 6], [6, 1, 3]],  # i - VI - III - VII
        "contour": "ascending",
        "octave_shift": 0,
        "gate": 0.68,
        "velocity_mul": 1.18,
        "density": "driving",
        "chord_style": "arp",
        "reverb": 0.15,
    },
    "Romantic": {
        "scale": "major",
        "progression": [[0, 2, 4, 6], [5, 0, 2, 4], [1, 3, 5, 0], [4, 6, 1, 3]],  # Imaj7 - vi7 - ii7 - V7
        "contour": "arch",
        "octave_shift": 0,
        "gate": 1.05,
        "velocity_mul": 0.88,
        "density": "lyrical",
        "chord_style": "rolled",
        "reverb": 0.28,
    },
    "Dreamy": {
        "scale": "lydian",
        "progression": [[0, 2, 4, 6], [1, 3, 5, 0], [5, 0, 2, 4], [0, 2, 4, 6]],  # Imaj7 - II7 - vi7 - Imaj7
        "contour": "wave",
        "octave_shift": 12,
        "gate": 1.15,
        "velocity_mul": 0.80,
        "density": "calm",
        "chord_style": "sustained",
        "reverb": 0.38,
    },
    "Dark": {
        "scale": "harmonic_minor",
        "progression": [[0, 2, 4], [1, 3, 5], [0, 2, 4], [4, 6, 1]],  # i - bII/ii° - i - V
        "contour": "descending",
        "octave_shift": -12,
        "gate": 0.90,
        "velocity_mul": 1.02,
        "density": "brooding",
        "chord_style": "ostinato",
        "reverb": 0.30,
    },
    "Cinematic": {
        "scale": "minor",
        "progression": [[0, 2, 4], [5, 0, 2], [2, 4, 6], [3, 5, 0]],  # i - VI - III - iv
        "contour": "arch",
        "octave_shift": 0,
        "gate": 1.05,
        "velocity_mul": 1.05,
        "density": "lyrical",
        "chord_style": "sustained",
        "reverb": 0.36,
    },
    "Motivational": {
        "scale": "major",
        "progression": [[0, 2, 4], [4, 6, 1], [5, 0, 2], [3, 5, 0]],
        "contour": "ascending",
        "octave_shift": 0,
        "gate": 0.85,
        "velocity_mul": 1.12,
        "density": "driving",
        "chord_style": "arp",
        "reverb": 0.24,
    },
    "Peaceful": {
        "scale": "pentatonic_major",
        "progression": [[0, 2, 4, 6], [3, 5, 0, 2], [5, 0, 2, 4], [0, 2, 4, 6]],
        "contour": "wave",
        "octave_shift": 0,
        "gate": 1.15,
        "velocity_mul": 0.72,
        "density": "sparse",
        "chord_style": "sustained",
        "reverb": 0.34,
    },
}

_GENRE_PROGRESSIONS = {
    "Lo-Fi": [[1, 3, 5, 0], [4, 6, 1, 3], [0, 2, 4, 6], [5, 0, 2, 4]],
    "Jazz": [[1, 3, 5, 0], [4, 6, 1, 3], [0, 2, 4, 6], [2, 4, 6, 1]],
    "Synthwave": [[0, 2, 4], [5, 0, 2], [2, 4, 6], [6, 1, 3]],
    "Cinematic": [[0, 2, 4], [5, 0, 2], [2, 4, 6], [3, 5, 0]],
    "Orchestral": [[0, 2, 4], [3, 5, 0], [4, 6, 1], [0, 2, 4]],
    "EDM": [[5, 0, 2], [3, 5, 0], [0, 2, 4], [4, 6, 1]],
    "Pop": [[0, 2, 4], [4, 6, 1], [5, 0, 2], [3, 5, 0]],
    "Rock": [[0, 2, 4], [6, 1, 3], [3, 5, 0], [0, 2, 4]],
    "Hip-Hop": [[0, 2, 4, 6], [5, 0, 2, 4], [3, 5, 0, 2], [4, 6, 1, 3]],
    "Ambient": [[0, 2, 4, 6], [3, 5, 0, 2], [5, 0, 2, 4], [4, 6, 1, 3]],
    "Classical": [[0, 2, 4], [3, 5, 0], [4, 6, 1], [0, 2, 4]],
}


@dataclass
class MidiEvent:
    start_sec: float
    duration_sec: float
    midi_note: int
    velocity: float
    instrument: str
    pan: float = 0.0


def midi_to_hz(midi_note: int) -> float:
    return 440.0 * (2.0 ** ((midi_note - 69) / 12.0))


def parse_root_and_scale(musical_key: str, mood: str, genre: str) -> Tuple[int, List[int]]:
    parts = musical_key.strip().split()
    root_name = parts[0].upper() if parts else "C"
    root_pc = _NOTE_BASE.get(root_name, 0)

    profile = _MOOD_PROFILES.get(mood)
    if profile:
        scale_name = profile["scale"]
        if genre == "Jazz" and mood in {"Relaxed", "Romantic", "Sad"}:
            scale_name = "dorian" if mood == "Sad" else "major"
        elif genre == "Lo-Fi" and mood == "Dark":
            scale_name = "minor"
        return 60 + root_pc, _SCALES.get(scale_name, _SCALES["major"])

    is_minor = "minor" in musical_key.lower() or mood in {"Sad", "Dark", "Cinematic"}
    return 60 + root_pc, _SCALES["minor"] if is_minor else _SCALES["major"]


class AlgorithmicMidiEngine:
    """
    Polyphonic algorithmic MIDI composition and multi-instrument synthesis engine.
    Strictly honors selected instruments (no unrequested background instruments)
    and tailors scale, contour, harmony, articulation, and dynamics to the chosen mood.
    """

    def __init__(self, sample_rate: int = SAMPLE_RATE) -> None:
        self.sr = sample_rate

    def compose_and_render(
        self, plan: Dict[str, Any], output_path: Path, seed: Optional[int] = None
    ) -> Path:
        rng = random.Random(seed or int(time.time() * 1000) ^ uuid.uuid4().int)
        duration = int(plan.get("duration", 30))
        bpm = int(plan.get("tempo", 90))
        mood = str(plan.get("mood", "Relaxed"))
        genre = str(plan.get("genre", "Lo-Fi"))
        instruments = [str(i) for i in plan.get("instruments", ["Piano"])]
        musical_key = str(plan.get("musical_key", "C Major"))
        energy = float(plan.get("energy_level", 0.55))

        profile = _MOOD_PROFILES.get(mood, _MOOD_PROFILES["Relaxed"])
        root_midi, scale = parse_root_and_scale(musical_key, mood, genre)
        beat_sec = 60.0 / max(45, min(200, bpm))
        bar_sec = beat_sec * 4.0
        total_bars = max(2, int(np.ceil(duration / bar_sec)))

        # Blend mood progression with genre flavor while preserving mood identity
        progression = profile["progression"]
        if genre in {"Jazz", "Lo-Fi"} and mood in {"Relaxed", "Romantic"}:
            progression = _GENRE_PROGRESSIONS[genre]

        events: List[MidiEvent] = []

        # STRICT role assignment: never introduce instruments the user did not select
        lead_inst, chord_inst, bass_inst, has_drums, soft_drums = self._assign_roles(
            instruments, genre, mood
        )
        is_solo_instrument = len(instruments) == 1

        motif_intervals = self._build_mood_motif(profile["contour"], len(scale), rng)
        motif_rhythm = self._build_melody_rhythm(profile["density"], genre, bpm, rng)

        for bar_idx in range(total_bars):
            bar_start = bar_idx * bar_sec
            if bar_start >= duration:
                break

            progress = bar_idx / max(1, total_bars - 1)
            if bar_idx == 0 and total_bars >= 4:
                section_gain = 0.78
                section_mode = "intro"
            elif bar_idx >= total_bars - 1 and total_bars >= 4:
                section_gain = 0.66
                section_mode = "outro"
            elif 0.5 <= progress <= 0.85:
                section_gain = min(1.18, 0.90 + energy * 0.25)
                section_mode = "climax"
            else:
                section_gain = 0.82 + energy * 0.2
                section_mode = "main"

            section_gain *= profile["velocity_mul"]

            chord_degrees = progression[bar_idx % len(progression)]
            chord_octave_base = root_midi - 12 + (profile["octave_shift"] // 2)
            chord_notes = [
                chord_octave_base + scale[deg % len(scale)] + (12 if deg >= len(scale) else 0)
                for deg in chord_degrees
            ]

            # 1. Chord / Harmonic accompaniment (using ONLY selected chord_inst)
            if chord_inst:
                self._schedule_chords(
                    events=events,
                    bar_start=bar_start,
                    beat_sec=beat_sec,
                    chord_notes=chord_notes,
                    instrument=chord_inst,
                    chord_style=profile["chord_style"],
                    genre=genre,
                    bpm=bpm,
                    gain=section_gain * (0.75 if is_solo_instrument else 1.0),
                    is_solo=is_solo_instrument,
                )

            # 2. Bassline (ONLY if Bass/Cello was explicitly selected!)
            if bass_inst:
                bass_root = chord_notes[0] - 12
                self._schedule_bass(
                    events=events,
                    bar_start=bar_start,
                    beat_sec=beat_sec,
                    bass_root=bass_root,
                    bass_inst=bass_inst,
                    mood=mood,
                    genre=genre,
                    bpm=bpm,
                    gain=section_gain,
                    rng=rng,
                )

            # 3. Lead melody active from bar 0 so BPM pulse is immediately audible
            if lead_inst:
                self._schedule_melody(
                    events=events,
                    bar_start=bar_start,
                    beat_sec=beat_sec,
                    root_midi=root_midi + profile["octave_shift"],
                    scale=scale,
                    chord_notes=chord_notes,
                    motif_intervals=motif_intervals,
                    motif_rhythm=motif_rhythm,
                    instrument=lead_inst,
                    gain=section_gain,
                    gate=profile["gate"],
                    contour=profile["contour"],
                    bar_idx=bar_idx,
                    is_climax=(section_mode == "climax"),
                    rng=rng,
                )

        total_samples = int(duration * self.sr)
        mix = np.zeros((total_samples, 2), dtype=np.float32)

        for ev in events:
            if ev.start_sec >= duration:
                continue
            self._render_note_into(mix, ev)

        # 4. Drums ONLY if Drums or Soft Drums was explicitly selected
        if has_drums:
            self._render_drums(
                mix=mix,
                duration=duration,
                beat_sec=beat_sec,
                total_bars=total_bars,
                mood=mood,
                genre=genre,
                soft=soft_drums,
                energy=energy,
                rng=rng,
            )

        # 5. Subtle Lo-Fi texture ONLY when multi-instrument or drums (never pollute a solo instrument!)
        if genre == "Lo-Fi" and not is_solo_instrument:
            crackle = self._generate_lofi_texture(total_samples, rng)
            mix += crackle

        # 6. Mood-tailored stereo reverb
        wet = profile["reverb"]
        if is_solo_instrument:
            wet = min(wet, 0.22)
        mix = self._apply_reverb(mix, wet=wet)

        # 7. Smooth fade-in/out and write WAV
        mix = apply_fade(mix, self.sr, fade_in_s=0.06, fade_out_s=min(1.6, duration * 0.12))
        return write_wav_file(output_path, mix, self.sr)

    @staticmethod
    def _assign_roles(
        instruments: List[str], genre: str, mood: str
    ) -> Tuple[Optional[str], Optional[str], Optional[str], bool, bool]:
        lower_set = {i.lower(): i for i in instruments}
        has_drums = any("drum" in k for k in lower_set)
        soft_drums = ("soft drums" in lower_set) or mood in {"Relaxed", "Sad", "Dreamy", "Romantic"}

        bass_inst: Optional[str] = None
        if "bass" in lower_set:
            bass_inst = lower_set["bass"]
        elif "cello" in lower_set and len(instruments) > 1:
            bass_inst = lower_set["cello"]

        melodic_candidates = [
            i for i in instruments
            if "drum" not in i.lower() and "bass" not in i.lower()
        ]

        if not melodic_candidates:
            # User selected only Bass and/or Drums
            if bass_inst:
                return bass_inst, None, bass_inst, has_drums, soft_drums
            return None, None, None, has_drums, soft_drums

        lead_inst = melodic_candidates[0]
        if len(melodic_candidates) > 1:
            chord_inst: Optional[str] = melodic_candidates[1]
        elif lead_inst.lower() in {"piano", "guitar", "synthesizer", "harp", "pad", "violin", "cello"}:
            # Solo polyphonic/string instrument plays its own gentle accompaniment
            chord_inst = lead_inst
        else:
            # Pure monophonic solo wind/reed (e.g., Flute, Saxophone): pure melody only!
            chord_inst = None

        return lead_inst, chord_inst, bass_inst, has_drums, soft_drums

    @staticmethod
    def _build_mood_motif(contour: str, scale_len: int, rng: random.Random) -> List[int]:
        if contour == "ascending":
            base = [0, 1, 2, 4, 3, 4, 5, 6]
        elif contour == "descending":
            base = [4, 3, 2, 1, 2, 1, 0, 0]
        elif contour == "arch":
            base = [0, 2, 4, 5, 4, 3, 2, 0]
        else:  # wave
            base = [0, 2, 1, 3, 2, 4, 2, 1]
        # Introduce controlled variation per generation while keeping mood contour
        return [(d + rng.choice([0, 0, 1])) % scale_len for d in base]

    @staticmethod
    def _build_melody_rhythm(
        density: str, genre: str, bpm: int, rng: random.Random
    ) -> List[Tuple[float, float]]:
        # Dense 8th/16th-note subdivisions so selected BPM speed feels crisp and responsive
        if density == "driving" or bpm >= 120:
            return [
                (0.0, 0.38), (0.5, 0.38), (1.0, 0.38), (1.5, 0.38),
                (2.0, 0.38), (2.5, 0.38), (3.0, 0.38), (3.5, 0.38),
            ]
        if density == "upbeat":
            return [
                (0.0, 0.42), (0.5, 0.42), (1.0, 0.42), (1.5, 0.42),
                (2.0, 0.42), (2.5, 0.25), (2.75, 0.25), (3.0, 0.42), (3.5, 0.42),
            ]
        if density == "sparse":
            return [(0.0, 0.65), (1.0, 0.45), (1.5, 0.45), (2.0, 0.65), (3.0, 0.45), (3.5, 0.45)]
        if density in {"calm", "brooding"}:
            return [
                (0.0, 0.65), (1.0, 0.42), (1.5, 0.42),
                (2.0, 0.65), (3.0, 0.42), (3.5, 0.42),
            ]
        if genre == "Jazz":
            return [
                (0.0, 0.55), (0.65, 0.30), (1.0, 0.55), (1.65, 0.30),
                (2.0, 0.55), (2.65, 0.30), (3.0, 0.55), (3.65, 0.30),
            ]
        return rng.choice([
            [
                (0.0, 0.42), (0.5, 0.42), (1.0, 0.65), (1.75, 0.25),
                (2.0, 0.42), (2.5, 0.42), (3.0, 0.65), (3.75, 0.25),
            ],
            [
                (0.0, 0.65), (0.75, 0.25), (1.0, 0.42), (1.5, 0.42),
                (2.0, 0.65), (2.75, 0.25), (3.0, 0.42), (3.5, 0.42),
            ],
        ])

    @staticmethod
    def _schedule_chords(
        events: List[MidiEvent],
        bar_start: float,
        beat_sec: float,
        chord_notes: List[int],
        instrument: str,
        chord_style: str,
        genre: str,
        bpm: int,
        gain: float,
        is_solo: bool,
    ) -> None:
        notes_to_play = chord_notes[:2] if (is_solo and instrument.lower() in {"violin", "cello"}) else chord_notes

        if chord_style == "arp" or bpm >= 115 or genre in {"Synthwave", "EDM"}:
            for step in range(8):
                note = notes_to_play[step % len(notes_to_play)] + (12 if step % 4 == 3 else 0)
                events.append(
                    MidiEvent(
                        start_sec=bar_start + step * (beat_sec * 0.5),
                        duration_sec=beat_sec * 0.42,
                        midi_note=note,
                        velocity=0.22 * gain,
                        instrument=instrument,
                        pan=-0.22 if step % 2 == 0 else 0.22,
                    )
                )
        elif chord_style == "bouncy":
            for step in range(8):
                if step % 2 == 0:
                    for idx, note in enumerate(notes_to_play):
                        events.append(
                            MidiEvent(
                                start_sec=bar_start + step * (beat_sec * 0.5),
                                duration_sec=beat_sec * 0.36,
                                midi_note=note,
                                velocity=0.20 * gain,
                                instrument=instrument,
                                pan=-0.15 + idx * 0.1,
                            )
                        )
                else:
                    events.append(
                        MidiEvent(
                            start_sec=bar_start + step * (beat_sec * 0.5),
                            duration_sec=beat_sec * 0.36,
                            midi_note=notes_to_play[-1] + 12,
                            velocity=0.17 * gain,
                            instrument=instrument,
                            pan=0.15,
                        )
                    )
        elif chord_style == "ostinato":
            root_note = notes_to_play[0] - 12
            fifth_note = root_note + 7
            for step in range(8):
                events.append(
                    MidiEvent(
                        start_sec=bar_start + step * (beat_sec * 0.5),
                        duration_sec=beat_sec * 0.42,
                        midi_note=root_note if step % 2 == 0 else fifth_note,
                        velocity=0.24 * gain,
                        instrument=instrument,
                        pan=-0.15 if step % 2 == 0 else 0.15,
                    )
                )
        else:
            # 8th-note rhythmic arpeggiated comping across every beat
            for step in range(8):
                note = notes_to_play[step % len(notes_to_play)]
                events.append(
                    MidiEvent(
                        start_sec=bar_start + step * (beat_sec * 0.5),
                        duration_sec=beat_sec * 0.46,
                        midi_note=note,
                        velocity=(0.21 if step % 2 == 0 else 0.15) * gain,
                        instrument=instrument,
                        pan=-0.20 if step % 2 == 0 else 0.20,
                    )
                )

    @staticmethod
    def _schedule_bass(
        events: List[MidiEvent],
        bar_start: float,
        beat_sec: float,
        bass_root: int,
        bass_inst: str,
        mood: str,
        genre: str,
        bpm: int,
        gain: float,
        rng: random.Random,
    ) -> None:
        bass_note = max(31, min(55, bass_root))
        if mood in {"Energetic", "Happy"} or bpm >= 110 or genre in {"EDM", "Rock", "Synthwave"}:
            for step in range(8):
                n = bass_note if step % 2 == 0 else bass_note + (12 if step == 7 else 7)
                events.append(
                    MidiEvent(
                        start_sec=bar_start + step * (beat_sec * 0.5),
                        duration_sec=beat_sec * 0.38,
                        midi_note=n,
                        velocity=(0.38 if step % 2 == 0 else 0.28) * gain,
                        instrument=bass_inst,
                        pan=0.0,
                    )
                )
        else:
            # Crisp 8th-note syncopated pocket pulse
            hits = [(0.0, 0.75, bass_note), (1.0, 0.45, bass_note + 7), (1.5, 0.45, bass_note), (2.0, 0.75, bass_note), (3.0, 0.45, bass_note + 5), (3.5, 0.45, bass_note)]
            for off, dur, note in hits:
                events.append(
                    MidiEvent(
                        start_sec=bar_start + off * beat_sec,
                        duration_sec=dur * beat_sec,
                        midi_note=note,
                        velocity=0.35 * gain,
                        instrument=bass_inst,
                        pan=0.0,
                    )
                )

    @staticmethod
    def _schedule_melody(
        events: List[MidiEvent],
        bar_start: float,
        beat_sec: float,
        root_midi: int,
        scale: List[int],
        chord_notes: List[int],
        motif_intervals: List[int],
        motif_rhythm: List[Tuple[float, float]],
        instrument: str,
        gain: float,
        gate: float,
        contour: str,
        bar_idx: int,
        is_climax: bool,
        rng: random.Random,
    ) -> None:
        octave_lift = 12 if instrument.lower() in {"flute", "violin"} else 0
        for idx, (beat_off, beat_dur) in enumerate(motif_rhythm):
            if rng.random() < 0.10:
                continue
            deg = motif_intervals[(idx + bar_idx) % len(motif_intervals)]
            if idx == 0:
                note = chord_notes[0] + 12 + octave_lift
            else:
                note = root_midi + 12 + octave_lift + scale[deg % len(scale)]
                if is_climax and contour in {"ascending", "arch"} and idx % 2 == 0:
                    note += 12
            note = max(50, min(92, note))
            events.append(
                MidiEvent(
                    start_sec=bar_start + beat_off * beat_sec,
                    duration_sec=max(0.08, beat_dur * beat_sec * gate),
                    midi_note=note,
                    velocity=(0.32 + rng.uniform(-0.03, 0.04)) * gain,
                    instrument=instrument,
                    pan=0.14 if idx % 2 == 0 else -0.10,
                )
            )

    def _synthesize_instrument(
        self, freq: float, duration_sec: float, instrument: str
    ) -> np.ndarray:
        n = max(64, int(duration_sec * self.sr))
        t = np.linspace(0.0, duration_sec, n, endpoint=False, dtype=np.float32)
        inst = instrument.lower()

        if "piano" in inst or "harp" in inst:
            wave = (
                1.00 * np.sin(2.0 * np.pi * freq * t)
                + 0.44 * np.sin(2.0 * np.pi * freq * 2.0 * t) * np.exp(-3.4 * t)
                + 0.20 * np.sin(2.0 * np.pi * freq * 3.0 * t) * np.exp(-6.0 * t)
                + 0.08 * np.sin(2.0 * np.pi * freq * 4.0 * t) * np.exp(-9.0 * t)
            )
            attack = min(int(0.012 * self.sr), n // 4)
            env = np.exp(-2.5 * t).astype(np.float32)
            if attack > 0:
                env[:attack] *= np.linspace(0.0, 1.0, attack, dtype=np.float32)
            release = min(int(0.07 * self.sr), n // 3)
            if release > 0:
                env[-release:] *= np.linspace(1.0, 0.0, release, dtype=np.float32)
            return (wave * env).astype(np.float32)

        if "guitar" in inst:
            wave = (
                1.00 * np.sin(2.0 * np.pi * freq * t)
                + 0.55 * np.sin(2.0 * np.pi * freq * 2.0 * t) * np.exp(-4.5 * t)
                + 0.30 * np.sin(2.0 * np.pi * freq * 3.0 * t) * np.exp(-8.0 * t)
                + 0.15 * np.sin(2.0 * np.pi * freq * 5.0 * t) * np.exp(-12.0 * t)
            )
            attack = min(int(0.008 * self.sr), n // 4)
            env = np.exp(-3.4 * t).astype(np.float32)
            if attack > 0:
                env[:attack] *= np.linspace(0.0, 1.0, attack, dtype=np.float32)
            return (wave * env).astype(np.float32)

        if "violin" in inst or "cello" in inst or "sax" in inst:
            vib = 1.0 + 0.0045 * np.sin(2.0 * np.pi * 5.4 * t)
            phase = 2.0 * np.pi * np.cumsum(freq * vib) / self.sr
            wave = (
                0.70 * np.sin(phase)
                + 0.35 * np.sin(2.0 * phase)
                + 0.18 * np.sin(3.0 * phase)
                + 0.10 * np.sin(4.0 * phase)
            )
            attack = min(int(0.045 * self.sr), n // 4)
            release = min(int(0.08 * self.sr), n // 3)
            env = np.ones(n, dtype=np.float32)
            if attack > 0:
                env[:attack] = np.linspace(0.0, 1.0, attack, dtype=np.float32)
            if release > 0:
                env[-release:] *= np.linspace(1.0, 0.0, release, dtype=np.float32)
            return (wave * env).astype(np.float32)

        if "flute" in inst:
            vib = 1.0 + 0.003 * np.sin(2.0 * np.pi * 4.8 * t)
            phase = 2.0 * np.pi * np.cumsum(freq * vib) / self.sr
            breath = np.random.default_rng(int(freq)).normal(0, 0.025, n).astype(np.float32)
            wave = 0.92 * np.sin(phase) + 0.14 * np.sin(2.0 * phase) + breath
            attack = min(int(0.025 * self.sr), n // 4)
            release = min(int(0.06 * self.sr), n // 3)
            env = np.ones(n, dtype=np.float32)
            if attack > 0:
                env[:attack] = np.linspace(0.0, 1.0, attack, dtype=np.float32)
            if release > 0:
                env[-release:] *= np.linspace(1.0, 0.0, release, dtype=np.float32)
            return (wave * env).astype(np.float32)

        if "bass" in inst:
            wave = (
                0.85 * np.sin(2.0 * np.pi * freq * t)
                + 0.35 * np.sin(2.0 * np.pi * freq * 2.0 * t) * np.exp(-5.0 * t)
                + 0.12 * np.sin(2.0 * np.pi * freq * 3.0 * t) * np.exp(-8.0 * t)
            )
            attack = min(int(0.01 * self.sr), n // 5)
            release = min(int(0.05 * self.sr), n // 4)
            env = np.exp(-1.5 * t).astype(np.float32)
            if attack > 0:
                env[:attack] *= np.linspace(0.0, 1.0, attack, dtype=np.float32)
            if release > 0:
                env[-release:] *= np.linspace(1.0, 0.0, release, dtype=np.float32)
            return (wave * env).astype(np.float32)

        # Synthesizer / Pad
        is_pad = "pad" in inst
        detune = 0.004 if is_pad else 0.0025
        wave = (
            0.50 * np.sin(2.0 * np.pi * freq * t)
            + 0.30 * np.sin(2.0 * np.pi * freq * (1.0 + detune) * t)
            + 0.30 * np.sin(2.0 * np.pi * freq * (1.0 - detune) * t)
            + 0.18 * np.sin(2.0 * np.pi * freq * 2.0 * t)
        )
        attack = min(int((0.09 if is_pad else 0.015) * self.sr), n // 3)
        release = min(int((0.18 if is_pad else 0.06) * self.sr), n // 3)
        env = np.ones(n, dtype=np.float32)
        if attack > 0:
            env[:attack] = np.linspace(0.0, 1.0, attack, dtype=np.float32)
        if release > 0:
            env[-release:] *= np.linspace(1.0, 0.0, release, dtype=np.float32)
        return (wave * env).astype(np.float32)

    def _render_note_into(self, mix: np.ndarray, ev: MidiEvent) -> None:
        start_idx = max(0, int(ev.start_sec * self.sr))
        if start_idx >= mix.shape[0]:
            return
        freq = midi_to_hz(ev.midi_note)
        mono = self._synthesize_instrument(freq, ev.duration_sec, ev.instrument) * ev.velocity
        end_idx = min(mix.shape[0], start_idx + mono.shape[0])
        seg = mono[: end_idx - start_idx]

        angle = (ev.pan + 1.0) * 0.25 * np.pi
        left_gain = float(np.cos(angle))
        right_gain = float(np.sin(angle))
        mix[start_idx:end_idx, 0] += seg * left_gain
        mix[start_idx:end_idx, 1] += seg * right_gain

    def _render_drums(
        self,
        mix: np.ndarray,
        duration: int,
        beat_sec: float,
        total_bars: int,
        mood: str,
        genre: str,
        soft: bool,
        energy: float,
        rng: random.Random,
    ) -> None:
        mood_scale = 0.65 if mood in {"Sad", "Dreamy", "Relaxed", "Peaceful"} else 1.0
        drum_gain = (0.45 if soft else 0.72) * (0.65 + 0.35 * energy) * mood_scale
        kick = self._make_kick(soft=soft) * drum_gain
        snare = self._make_snare(soft=soft) * drum_gain * 0.78
        hat = self._make_hihat() * drum_gain * 0.42

        sixteenth = beat_sec / 4.0
        for bar in range(total_bars):
            bar_start = bar * beat_sec * 4.0
            if bar_start >= duration:
                break

            for step in range(16):
                swing = (0.014 * beat_sec) if (step % 2 == 1 and genre in {"Lo-Fi", "Jazz", "Hip-Hop"}) else 0.0
                t_sec = bar_start + step * sixteenth + swing
                if t_sec >= duration:
                    break

                # Four-on-the-floor or energetic driving pulse on every beat
                if genre == "EDM" or mood in {"Energetic", "Happy"} or beat_sec <= 0.5:
                    if step % 4 == 0:
                        self._stamp_mono(mix, t_sec, kick)
                    if step in (4, 12):
                        self._stamp_mono(mix, t_sec, snare)
                    # Crisp 16th-note hi-hat energy
                    self._stamp_mono(mix, t_sec, hat * (0.95 if step % 2 == 0 else 0.52))
                elif genre == "Hip-Hop":
                    if step in (0, 3, 8, 10) or (step == 14 and rng.random() < 0.45):
                        self._stamp_mono(mix, t_sec, kick)
                    if step in (4, 12):
                        self._stamp_mono(mix, t_sec, snare)
                    self._stamp_mono(mix, t_sec, hat * (0.9 if step % 2 == 0 else 0.48))
                else:
                    # Crisp beat-locked pulse: kick on 1 & 3 (+ syncopation), snare on 2 & 4, driving 8th/16th hats
                    if step in (0, 8, 10):
                        self._stamp_mono(mix, t_sec, kick)
                    if step in (4, 12):
                        self._stamp_mono(mix, t_sec, snare * 0.85)
                    if step % 2 == 0 or (step % 4 == 3 and rng.random() < 0.5):
                        self._stamp_mono(mix, t_sec, hat * (0.88 if step % 4 == 0 else 0.55))

    def _make_kick(self, soft: bool = False) -> np.ndarray:
        dur = 0.20
        n = int(dur * self.sr)
        t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float32)
        f0 = 130.0 if soft else 160.0
        f1 = 46.0
        freq = f1 + (f0 - f1) * np.exp(-34.0 * t)
        phase = 2.0 * np.pi * np.cumsum(freq) / self.sr
        env = np.exp(-16.0 * t).astype(np.float32)
        return (np.sin(phase) * env * 0.80).astype(np.float32)

    def _make_snare(self, soft: bool = False) -> np.ndarray:
        dur = 0.14
        n = int(dur * self.sr)
        t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float32)
        rng = np.random.default_rng(42)
        noise = rng.normal(0, 1.0, n).astype(np.float32)
        noise = np.diff(noise, prepend=0.0) * (0.42 if soft else 0.72)
        body = np.sin(2.0 * np.pi * 195.0 * t) * np.exp(-28.0 * t)
        env = np.exp(-22.0 * t).astype(np.float32)
        return ((noise * env) + body * 0.50).astype(np.float32)

    def _make_hihat(self) -> np.ndarray:
        dur = 0.045
        n = int(dur * self.sr)
        t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float32)
        rng = np.random.default_rng(99)
        noise = np.diff(rng.normal(0, 1.0, n).astype(np.float32), prepend=0.0)
        env = np.exp(-75.0 * t).astype(np.float32)
        return (noise * env * 0.38).astype(np.float32)

    def _stamp_mono(self, mix: np.ndarray, t_sec: float, hit: np.ndarray) -> None:
        idx = int(t_sec * self.sr)
        if idx >= mix.shape[0]:
            return
        end = min(mix.shape[0], idx + hit.shape[0])
        seg = hit[: end - idx]
        mix[idx:end, 0] += seg
        mix[idx:end, 1] += seg

    def _generate_lofi_texture(self, total_samples: int, rng: random.Random) -> np.ndarray:
        np_rng = np.random.default_rng(rng.randint(1, 10000))
        hiss = np_rng.normal(0.0, 0.0018, (total_samples, 2)).astype(np.float32)
        pop_count = max(2, int(total_samples / self.sr * 2.0))
        for _ in range(pop_count):
            pos = int(np_rng.integers(0, max(1, total_samples - 40)))
            amp = float(np_rng.uniform(0.012, 0.032))
            ch = int(np_rng.integers(0, 2))
            hiss[pos : pos + 4, ch] += amp
        return hiss

    def _apply_reverb(self, mix: np.ndarray, wet: float = 0.2) -> np.ndarray:
        out = mix.copy()
        taps = [
            (int(0.037 * self.sr), 0.34, 0.18),
            (int(0.071 * self.sr), 0.16, 0.30),
            (int(0.113 * self.sr), 0.22, 0.14),
            (int(0.179 * self.sr), 0.10, 0.15),
        ]
        n = mix.shape[0]
        for delay, g_l, g_r in taps:
            if delay >= n:
                continue
            out[delay:, 0] += mix[:-delay, 1] * g_l * wet
            out[delay:, 1] += mix[:-delay, 0] * g_r * wet
        return out


class AudioGenerationService:
    """
    Coordinates audio generation:
    1. Attempts Meta MusicGen via Hugging Face Inference API when HF_API_TOKEN is configured.
    2. Gracefully falls back to the Algorithmic MIDI-Based Composition Engine when HF is
       unconfigured, rate-limited, or unavailable, explicitly distinguishing engine metadata.
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self.midi_engine = AlgorithmicMidiEngine()

    def generate_audio(self, plan: Dict[str, Any]) -> Dict[str, Any]:
        file_stem = f"track_{uuid.uuid4().hex[:12]}"
        target_base = self.settings.generated_music_dir / file_stem

        if self.settings.hf_configured:
            hf_result = self._try_huggingface_musicgen(plan, target_base)
            if hf_result is not None:
                return hf_result

        wav_path = self.midi_engine.compose_and_render(
            plan=plan,
            output_path=target_base.with_suffix(".wav"),
        )
        return {
            "audio_path": str(wav_path),
            "filename": wav_path.name,
            "generation_engine": "algorithmic_midi_synth",
            "is_ai_audio": False,
            "engine_label": "Algorithmic MIDI Composition Engine",
            "fallback_reason": (
                "HF_API_TOKEN not configured"
                if not self.settings.hf_configured
                else "Hugging Face MusicGen endpoint unavailable; used Algorithmic MIDI fallback"
            ),
        }

    def _try_huggingface_musicgen(
        self, plan: Dict[str, Any], target_base: Path
    ) -> Optional[Dict[str, Any]]:
        model = self.settings.hf_music_model
        prompt = str(plan.get("musicgen_prompt") or plan.get("description") or "")
        headers = {
            "Authorization": f"Bearer {self.settings.hf_api_token}",
            "Accept": "audio/wav",
        }
        endpoints = [
            f"https://router.huggingface.co/hf-inference/models/{model}",
        ]

        payload = {"inputs": prompt}
        for url in endpoints:
            try:
                with httpx.Client(timeout=90.0) as client:
                    resp = client.post(url, headers=headers, json=payload)
                    if resp.status_code == 503:
                        wait_s = min(15.0, float(resp.json().get("estimated_time", 8)))
                        time.sleep(max(2.0, wait_s))
                        resp = client.post(url, headers=headers, json=payload)

                    if resp.status_code == 200 and len(resp.content) > 1024:
                        saved_path, _ = save_raw_audio_bytes(resp.content, target_base)
                        return {
                            "audio_path": str(saved_path),
                            "filename": saved_path.name,
                            "generation_engine": f"huggingface:{model}",
                            "is_ai_audio": True,
                            "engine_label": f"AI Audio ({model})",
                            "fallback_reason": None,
                        }
                    logger.warning(
                        "Hugging Face MusicGen returned HTTP %s: %s",
                        resp.status_code,
                        resp.text[:250],
                    )
            except Exception as exc:
                logger.warning("Hugging Face MusicGen request failed (%s): %s", url, exc)

        return None
