from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional

from groq import Groq

from app.config import get_settings
from app.database.models import ALLOWED_GENRES, ALLOWED_INSTRUMENTS, ALLOWED_MOODS

logger = logging.getLogger(__name__)

# Musical scale/key defaults for deterministic fallback when Groq is unavailable
_MOOD_KEY_MAP = {
    "Happy": ("C Major", "I - V - vi - IV"),
    "Sad": ("A Minor", "i - VI - III - VII"),
    "Relaxed": ("F Major", "ii7 - V7 - Imaj7 - vi7"),
    "Energetic": ("E Minor", "i - VII - VI - VII"),
    "Romantic": ("D Major", "Imaj7 - vi7 - ii7 - V7"),
    "Dreamy": ("Eb Major", "Imaj7 - iii7 - IVmaj7 - iv7"),
    "Dark": ("C# Minor", "i - bII - i - v"),
    "Motivational": ("G Major", "I - V - vi - iii - IV"),
    "Peaceful": ("Db Major", "Imaj9 - IVmaj7 - vi7 - Vsus4"),
    "Cinematic": ("D Minor", "i - VI - III - VII"),
}

_GENRE_TEMPO_DEFAULTS = {
    "Classical": 84,
    "Jazz": 105,
    "Lo-Fi": 82,
    "EDM": 128,
    "Hip-Hop": 92,
    "Rock": 122,
    "Ambient": 68,
    "Synthwave": 112,
    "Orchestral": 88,
    "Pop": 116,
}


class GroqMusicPlanner:
    """
    Uses Groq Cloud LLM for natural language understanding, structured composition
    planning, creative titling, and recommendation explanations.
    Never generates raw waveforms directly.
    """

    def __init__(self) -> None:
        self.settings = get_settings()

    def _client(self) -> Optional[Groq]:
        if not self.settings.groq_configured:
            return None
        return Groq(api_key=self.settings.groq_api_key)

    def plan_composition(
        self,
        mood: Optional[str],
        genre: Optional[str],
        tempo: Optional[int],
        instruments: List[str],
        duration: int,
        prompt: str,
        interpret_from_prompt: bool = False,
    ) -> Dict[str, Any]:
        """
        Convert user selections + natural language prompt into a structured
        musical composition blueprint.
        """
        client = self._client()
        if client is None:
            return self._fallback_plan(
                mood=mood,
                genre=genre,
                tempo=tempo,
                instruments=instruments,
                duration=duration,
                prompt=prompt,
                interpret_from_prompt=interpret_from_prompt,
                reason="GROQ_API_KEY not configured",
            )

        system_prompt = (
            "You are an expert AI music producer, composer, and musicologist. "
            "Your job is to understand a user's musical request and output ONLY a valid JSON object "
            "containing a structured instrumental composition plan. Never output markdown fences or commentary.\n\n"
            f"Allowed moods: {', '.join(ALLOWED_MOODS)}\n"
            f"Allowed genres: {', '.join(ALLOWED_GENRES)}\n"
            f"Allowed instruments: {', '.join(ALLOWED_INSTRUMENTS)}\n\n"
            "Return JSON with exact keys:\n"
            "- title: creative, evocative 2-5 word instrumental track title\n"
            "- mood: one of the allowed moods\n"
            "- genre: one of the allowed genres\n"
            "- tempo: integer BPM between 45 and 200\n"
            "- instruments: array of 2-5 instruments chosen from allowed instruments\n"
            "- musical_key: e.g. 'D Minor' or 'F Major'\n"
            "- chord_progression: e.g. 'ii7 - V7 - Imaj7 - vi7'\n"
            "- energy_level: float between 0.1 and 1.0\n"
            "- atmosphere: concise description of sonic texture and ambience\n"
            "- structure: short array of 3-5 section names (e.g. ['Ambient Intro', 'Main Groove', 'Harmonic Lift', 'Soft Outro'])\n"
            "- musicgen_prompt: rich, concise 1-2 sentence instrumental-only prompt suitable for Meta MusicGen (no vocals, specify instruments, tempo, mood, texture)\n"
            "- description: 2-sentence semantic summary of the track for vector similarity indexing"
        )

        mode_note = (
            "Infer mood, genre, tempo, and instruments primarily from the natural language description."
            if interpret_from_prompt and prompt.strip()
            else "Respect the user's explicit selections while enriching musical details and harmonizing with the prompt."
        )

        user_payload = {
            "instruction": mode_note,
            "selected_mood": mood,
            "selected_genre": genre,
            "selected_tempo_bpm": tempo,
            "selected_instruments": instruments,
            "duration_seconds": duration,
            "custom_prompt": prompt.strip() or "None provided",
        }

        try:
            completion = client.chat.completions.create(
                model=self.settings.groq_model,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": json.dumps(user_payload)},
                ],
                temperature=0.7,
                max_tokens=600,
                response_format={"type": "json_object"},
            )
            raw_text = completion.choices[0].message.content or "{}"
            parsed = json.loads(raw_text)
            return self._sanitize_plan(
                parsed,
                fallback_mood=mood,
                fallback_genre=genre,
                fallback_tempo=tempo,
                fallback_instruments=instruments,
                duration=duration,
                prompt=prompt,
                interpret_from_prompt=interpret_from_prompt,
                planner_source="groq",
                planner_model=self.settings.groq_model,
            )
        except Exception as exc:
            logger.warning("Groq planning failed, using deterministic fallback: %s", exc)
            return self._fallback_plan(
                mood=mood,
                genre=genre,
                tempo=tempo,
                instruments=instruments,
                duration=duration,
                prompt=prompt,
                interpret_from_prompt=interpret_from_prompt,
                reason=str(exc),
            )

    def explain_recommendation(
        self,
        source_track: Dict[str, Any],
        recommended_track: Dict[str, Any],
        similarity_score: float,
    ) -> str:
        """Generate a concise explanation for why a track is recommended."""
        client = self._client()
        if client is None:
            return self._fallback_explanation(source_track, recommended_track, similarity_score)

        try:
            completion = client.chat.completions.create(
                model=self.settings.groq_model,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You are a music recommendation assistant. Explain in ONE concise sentence "
                            "(under 25 words) why the recommended instrumental track matches the reference track."
                        ),
                    },
                    {
                        "role": "user",
                        "content": json.dumps(
                            {
                                "reference": {
                                    "title": source_track.get("title"),
                                    "mood": source_track.get("mood"),
                                    "genre": source_track.get("genre"),
                                    "tempo": source_track.get("tempo"),
                                    "instruments": source_track.get("instruments"),
                                },
                                "recommended": {
                                    "title": recommended_track.get("title"),
                                    "mood": recommended_track.get("mood"),
                                    "genre": recommended_track.get("genre"),
                                    "tempo": recommended_track.get("tempo"),
                                    "instruments": recommended_track.get("instruments"),
                                },
                                "semantic_similarity": round(similarity_score, 3),
                            }
                        ),
                    },
                ],
                temperature=0.5,
                max_tokens=80,
            )
            text = (completion.choices[0].message.content or "").strip()
            return text or self._fallback_explanation(
                source_track, recommended_track, similarity_score
            )
        except Exception as exc:
            logger.debug("Groq explanation fallback triggered: %s", exc)
            return self._fallback_explanation(source_track, recommended_track, similarity_score)

    @staticmethod
    def _fallback_explanation(
        source: Dict[str, Any], rec: Dict[str, Any], score: float
    ) -> str:
        shared_inst = set(source.get("instruments", [])) & set(rec.get("instruments", []))
        inst_note = (
            f"featuring shared {', '.join(sorted(shared_inst)[:2])}"
            if shared_inst
            else f"blending {', '.join(rec.get('instruments', [])[:2])}"
        )
        return (
            f"Matches your {source.get('mood', 'current')} {source.get('genre', '')} vibe "
            f"with a {rec.get('mood')} {rec.get('genre')} feel at {rec.get('tempo')} BPM, {inst_note} "
            f"({int(round(score * 100))}% semantic match)."
        )

    def _sanitize_plan(
        self,
        parsed: Dict[str, Any],
        fallback_mood: Optional[str],
        fallback_genre: Optional[str],
        fallback_tempo: Optional[int],
        fallback_instruments: List[str],
        duration: int,
        prompt: str,
        interpret_from_prompt: bool,
        planner_source: str,
        planner_model: str,
    ) -> Dict[str, Any]:
        mood = parsed.get("mood") if interpret_from_prompt else (fallback_mood or parsed.get("mood"))
        if mood not in ALLOWED_MOODS:
            mood = fallback_mood if fallback_mood in ALLOWED_MOODS else "Relaxed"

        genre = parsed.get("genre") if interpret_from_prompt else (fallback_genre or parsed.get("genre"))
        if genre not in ALLOWED_GENRES:
            genre = fallback_genre if fallback_genre in ALLOWED_GENRES else "Lo-Fi"

        raw_tempo = parsed.get("tempo") if interpret_from_prompt else (fallback_tempo or parsed.get("tempo"))
        try:
            tempo = max(45, min(200, int(raw_tempo)))
        except (TypeError, ValueError):
            tempo = fallback_tempo or _GENRE_TEMPO_DEFAULTS.get(genre, 90)

        instruments = (
            parsed.get("instruments")
            if interpret_from_prompt and isinstance(parsed.get("instruments"), list)
            else fallback_instruments or parsed.get("instruments") or ["Piano", "Bass"]
        )
        instruments = [str(i).strip() for i in instruments if str(i).strip()][:6]
        if not instruments:
            instruments = ["Piano", "Bass"]

        key_default, prog_default = _MOOD_KEY_MAP.get(mood, ("C Major", "I - V - vi - IV"))
        title = str(parsed.get("title") or f"{mood} {genre} Reverie").strip()[:80]
        solo_note = (
            f"solo {instruments[0]} only, no other instruments, no drums"
            if len(instruments) == 1
            else f"featuring {', '.join(instruments)}"
        )
        musicgen_prompt = str(
            parsed.get("musicgen_prompt")
            or (
                f"Instrumental {genre} track with a {mood.lower()} mood at {tempo} BPM, "
                f"{solo_note}. {prompt}".strip()
            )
        )

        # Ensure musical_key aligns with explicit mood when user selected mood manually
        chosen_key = (
            key_default
            if not interpret_from_prompt
            else str(parsed.get("musical_key") or key_default)
        )

        return {
            "title": title,
            "mood": mood,
            "genre": genre,
            "tempo": tempo,
            "instruments": instruments,
            "duration": duration,
            "musical_key": chosen_key,
            "chord_progression": str(parsed.get("chord_progression") or prog_default),
            "energy_level": float(min(1.0, max(0.1, float(parsed.get("energy_level", 0.55))))),
            "atmosphere": str(
                parsed.get("atmosphere")
                or f"{mood} {genre} texture with warm spatial depth"
            ),
            "structure": parsed.get("structure")
            if isinstance(parsed.get("structure"), list) and parsed.get("structure")
            else ["Intro", "Main Theme", "Development", "Outro"],
            "musicgen_prompt": musicgen_prompt,
            "description": str(
                parsed.get("description")
                or f"An original {mood.lower()} {genre} instrumental at {tempo} BPM led by {', '.join(instruments)}."
            ),
            "planner_source": planner_source,
            "planner_model": planner_model,
        }

    def _fallback_plan(
        self,
        mood: Optional[str],
        genre: Optional[str],
        tempo: Optional[int],
        instruments: List[str],
        duration: int,
        prompt: str,
        interpret_from_prompt: bool,
        reason: str,
    ) -> Dict[str, Any]:
        """Rule-based NLP parser when Groq API is unavailable or unconfigured."""
        text = prompt.lower()

        inferred_mood = mood if mood in ALLOWED_MOODS else "Relaxed"
        inferred_genre = genre if genre in ALLOWED_GENRES else "Lo-Fi"
        inferred_instruments = list(instruments) if instruments else ["Piano", "Bass"]

        if interpret_from_prompt or not mood:
            mood_keywords = {
                "Happy": ["happy", "joy", "upbeat", "bright", "sunny", "cheerful"],
                "Sad": ["sad", "melancholy", "sorrow", "rain", "lonely", "heartbreak"],
                "Relaxed": ["relax", "chill", "late-night", "lounge", "calm", "mellow"],
                "Energetic": ["energetic", "intense", "hype", "fast", "pump", "club", "workout"],
                "Romantic": ["romantic", "love", "warm", "intimate", "sunset", "candle"],
                "Dreamy": ["dream", "dreamy", "ethereal", "float", "star", "cloud", "space", "astral", "nebula"],
                "Dark": ["dark", "suspense", "ominous", "cyber", "brooding", "mystery", "horror"],
                "Motivational": ["motivational", "epic", "inspire", "triumph", "heroic", "rise"],
                "Peaceful": ["peaceful", "meditat", "zen", "sleep", "serene", "tranquil", "nature"],
                "Cinematic": ["cinematic", "movie", "film", "trailer", "score", "dramatic", "scene"],
            }
            for candidate, kws in mood_keywords.items():
                if any(kw in text for kw in kws):
                    inferred_mood = candidate
                    break

        if interpret_from_prompt or not genre:
            genre_keywords = {
                "Orchestral": ["orchestral", "symphony", "strings", "brass", "movie", "film"],
                "Lo-Fi": ["lo-fi", "lofi", "study", "vinyl", "late-night"],
                "Synthwave": ["synthwave", "retro", "80s", "neon", "cyberpunk"],
                "EDM": ["edm", "electronic", "house", "techno", "dance", "club"],
                "Jazz": ["jazz", "swing", "sax", "cafe", "bossa"],
                "Classical": ["classical", "sonata", "baroque", "chamber", "waltz"],
                "Hip-Hop": ["hip-hop", "hip hop", "trap", "boom bap", "808"],
                "Rock": ["rock", "electric guitar", "indie", "punk"],
                "Ambient": ["ambient", "drone", "space", "meditation", "soundscape"],
                "Pop": ["pop", "catchy", "modern"],
            }
            for candidate, kws in genre_keywords.items():
                if any(kw in text for kw in kws):
                    inferred_genre = candidate
                    break

        if interpret_from_prompt and text:
            detected_inst = [
                inst for inst in ALLOWED_INSTRUMENTS if inst.lower() in text
            ]
            if detected_inst:
                inferred_instruments = detected_inst

        bpm_match = re.search(r"(\d{2,3})\s*bpm", text)
        inferred_tempo = (
            int(bpm_match.group(1))
            if bpm_match
            else (tempo or _GENRE_TEMPO_DEFAULTS.get(inferred_genre, 90))
        )
        inferred_tempo = max(45, min(200, inferred_tempo))

        key_default, prog_default = _MOOD_KEY_MAP.get(
            inferred_mood, ("C Major", "I - V - vi - IV")
        )
        energy_map = {
            "Peaceful": 0.25,
            "Relaxed": 0.38,
            "Sad": 0.35,
            "Romantic": 0.45,
            "Dreamy": 0.42,
            "Dark": 0.6,
            "Cinematic": 0.72,
            "Happy": 0.75,
            "Motivational": 0.82,
            "Energetic": 0.9,
        }

        title_nouns = {
            "Lo-Fi": "Midnight Tape",
            "Synthwave": "Neon Horizon",
            "Cinematic": "Crimson Skyline",
            "Orchestral": "Sovereign Overture",
            "Ambient": "Astral Drift",
            "Jazz": "Velvet Blue Note",
            "Classical": "Nocturne Etude",
            "EDM": "Pulse Vector",
            "Hip-Hop": "Concrete Echoes",
            "Rock": "Silver Voltage",
            "Pop": "Golden Skylines",
        }
        title = f"{inferred_mood} {title_nouns.get(inferred_genre, 'Instrumental')}"
        if "suspense" in text:
            title = "Shadow Tension"
        elif "late-night" in text or "night" in text:
            title = "Late Night Resonance"

        musicgen_prompt = (
            f"Instrumental {inferred_genre} music, {inferred_mood.lower()} mood, "
            f"{inferred_tempo} BPM, featuring {', '.join(inferred_instruments)}, "
            f"rich stereo production, no vocals. {prompt.strip()}"
        ).strip()

        return {
            "title": title,
            "mood": inferred_mood,
            "genre": inferred_genre,
            "tempo": inferred_tempo,
            "instruments": inferred_instruments,
            "duration": duration,
            "musical_key": key_default,
            "chord_progression": prog_default,
            "energy_level": energy_map.get(inferred_mood, 0.55),
            "atmosphere": f"{inferred_mood} {inferred_genre} atmosphere in {key_default}",
            "structure": ["Atmospheric Intro", "Primary Theme", "Dynamic Bridge", "Fade Outro"],
            "musicgen_prompt": musicgen_prompt,
            "description": (
                f"{inferred_mood} {inferred_genre} instrumental at {inferred_tempo} BPM "
                f"combining {', '.join(inferred_instruments)}."
            ),
            "planner_source": "nlp_fallback",
            "planner_model": f"rule-based ({reason})",
        }

    def interpret_editing_command(
        self,
        instruction: str,
        stems: List[str],
        duration_sec: float,
    ) -> Dict[str, Any]:
        """
        Translate natural-language Studio Mode audio editing commands into structured
        DAW operations (mute, solo, volume, trim, extend, separate).
        """
        client = self._client()
        if client is not None:
            system_prompt = (
                "You are an AI DAW assistant for a multitrack audio editor. "
                "Convert the user's editing instruction into ONLY valid JSON (no markdown).\n"
                f"Available stem names: {', '.join(stems) or 'Piano, Drums, Bass, Guitar, Other'}\n"
                f"Current track duration in seconds: {round(duration_sec, 2)}\n\n"
                "Return JSON with:\n"
                "- actions: array of action objects, each with 'type' in "
                "['mute', 'unmute', 'solo', 'unsolo', 'volume', 'trim', 'extend', 'separate']:\n"
                "  * mute/unmute/solo/unsolo: {type, stem: '<stem name>'}\n"
                "  * volume: {type: 'volume', stem: '<stem name>', volume: float 0.0..1.5}\n"
                "  * trim: {type: 'trim', start_sec: float, end_sec: float}\n"
                "  * extend: {type: 'extend', extra_seconds: int}\n"
                "  * separate: {type: 'separate'}\n"
                "- summary: concise 1-sentence confirmation of planned edits."
            )
            try:
                completion = client.chat.completions.create(
                    model=self.settings.groq_model,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": instruction.strip()},
                    ],
                    temperature=0.2,
                    max_tokens=350,
                    response_format={"type": "json_object"},
                )
                parsed = json.loads(completion.choices[0].message.content or "{}")
                actions = parsed.get("actions") if isinstance(parsed.get("actions"), list) else []
                if actions:
                    return {
                        "actions": actions,
                        "summary": str(parsed.get("summary") or "Applied Groq AI studio edits."),
                        "source": "groq",
                    }
            except Exception as exc:
                logger.warning("Groq studio command fallback: %s", exc)

        return self._fallback_editing_command(instruction, stems, duration_sec)

    @staticmethod
    def _fallback_editing_command(
        instruction: str, stems: List[str], duration_sec: float
    ) -> Dict[str, Any]:
        text = instruction.lower()
        actions: List[Dict[str, Any]] = []
        known_stems = stems or ["Piano", "Drums", "Bass", "Guitar", "Other"]

        if "separate" in text or "split" in text or "extract stem" in text:
            actions.append({"type": "separate"})

        for stem in known_stems:
            sl = stem.lower()
            if sl in text:
                if "unmute" in text:
                    actions.append({"type": "unmute", "stem": stem})
                elif "mute" in text or "remove" in text or "silence" in text:
                    actions.append({"type": "mute", "stem": stem})
                if "unsolo" in text:
                    actions.append({"type": "unsolo", "stem": stem})
                elif "solo" in text or f"only {sl}" in text:
                    actions.append({"type": "solo", "stem": stem})

                pct_match = re.search(rf"{re.escape(sl)}[^0-9]*(\d{{1,3}})\s*%", text)
                if not pct_match:
                    pct_match = re.search(rf"(\d{{1,3}})\s*%[^a-z]*{re.escape(sl)}", text)
                if pct_match:
                    vol = max(0.0, min(1.5, int(pct_match.group(1)) / 100.0))
                    actions.append({"type": "volume", "stem": stem, "volume": vol})
                elif any(w in text for w in ("boost", "louder", "increase", "raise")):
                    actions.append({"type": "volume", "stem": stem, "volume": 1.3})
                elif any(w in text for w in ("lower", "softer", "quieter", "reduce", "decrease")):
                    actions.append({"type": "volume", "stem": stem, "volume": 0.5})

        # Trim patterns: "trim to 15s", "trim from 5 to 20", "cut first 5 seconds"
        from_to = re.search(r"from\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)?\s+to\s+(\d+(?:\.\d+)?)", text)
        cut_first = re.search(r"(?:trim|cut|remove)\s+(?:the\s+)?first\s+(\d+(?:\.\d+)?)", text)
        trim_to = re.search(r"trim\s+(?:to\s+)?(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)?", text)
        if from_to:
            s_sec = max(0.0, float(from_to.group(1)))
            e_sec = min(duration_sec, float(from_to.group(2)))
            if e_sec > s_sec + 0.5:
                actions.append({"type": "trim", "start_sec": s_sec, "end_sec": e_sec})
        elif cut_first:
            s_sec = min(duration_sec - 1.0, float(cut_first.group(1)))
            if s_sec > 0:
                actions.append({"type": "trim", "start_sec": s_sec, "end_sec": duration_sec})
        elif trim_to:
            e_sec = min(duration_sec, max(1.0, float(trim_to.group(1))))
            actions.append({"type": "trim", "start_sec": 0.0, "end_sec": e_sec})

        ext_match = re.search(r"extend\s+(?:by\s+)?(\d+)\s*(?:s|sec|seconds)?", text)
        if ext_match:
            extra = max(5, min(90, int(ext_match.group(1))))
            actions.append({"type": "extend", "extra_seconds": extra})

        summary = (
            f"Interpreted {len(actions)} studio edit(s) from your prompt."
            if actions
            else "No matching studio actions detected; try e.g. 'Mute drums, boost piano to 130%, extend by 15s'."
        )
        return {"actions": actions, "summary": summary, "source": "nlp_fallback"}
