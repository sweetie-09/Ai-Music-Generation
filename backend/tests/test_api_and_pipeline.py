from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import wave
from pathlib import Path

# Point tests at an isolated temporary workspace before importing app modules
_TMP_DIR = Path(tempfile.mkdtemp(prefix="aethersound_test_"))
os.environ["DATABASE_PATH"] = str(_TMP_DIR / "test.db")
os.environ["GENERATED_MUSIC_DIR"] = str(_TMP_DIR / "generated_music")
os.environ["CHROMA_PERSIST_DIR"] = str(_TMP_DIR / "chroma_db")
os.environ["FAISS_INDEX_DIR"] = str(_TMP_DIR / "faiss_index")
os.environ["AVATARS_DIR"] = str(_TMP_DIR / "avatars")
os.environ["STUDIO_STEMS_DIR"] = str(_TMP_DIR / "studio_stems")
os.environ["ALLOW_LOCAL_EMBEDDING_FALLBACK"] = "true"
os.environ.setdefault("EMBEDDING_OFFLINE_ONLY", "true")

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import httpx
from app.main import app, lifespan


async def run_end_to_end_tests() -> None:
    async with lifespan(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://testserver", timeout=30.0
        ) as client:
            # 1. Health check
            r = await client.get("/api/health")
            assert r.status_code == 200, r.text
            health = r.json()
            assert health["success"] is True
            assert health["data"]["status"] == "ok"
            print("[PASS] GET /api/health")

            # 2. Generate Track 1 (Relaxed Lo-Fi)
            r = await client.post(
                "/api/music/generate",
                json={
                    "mood": "Relaxed",
                    "genre": "Lo-Fi",
                    "tempo": 85,
                    "instruments": ["Piano", "Soft Drums", "Bass"],
                    "duration": 10,
                    "prompt": "Late-night study beat with warm Rhodes piano and soft vinyl crackle.",
                },
            )
            assert r.status_code == 200, r.text
            gen1 = r.json()["data"]
            t1 = gen1["track"]
            assert t1["mood"] == "Relaxed"
            assert t1["genre"] == "Lo-Fi"
            assert Path(t1["audio_path"]).exists()
            with wave.open(t1["audio_path"], "rb") as wf:
                assert wf.getnchannels() == 2
                assert wf.getframerate() == 44100
                assert wf.getnframes() >= 44100 * 9
            print(
                f"[PASS] POST /api/music/generate (Track 1: {t1['title']}, engine={t1['generation_engine']})"
            )

            # 3. Generate Track 2 via Natural Language Prompt Interpretation
            r = await client.post(
                "/api/music/generate",
                json={
                    "duration": 10,
                    "prompt": "Suspenseful cinematic background music for a thriller scene with deep orchestral strings and piano at 95 BPM.",
                    "interpret_from_prompt": True,
                },
            )
            assert r.status_code == 200, r.text
            t2 = r.json()["data"]["track"]
            assert Path(t2["audio_path"]).exists()
            print(
                f"[PASS] POST /api/music/generate (NLP Prompt Mode -> {t2['title']}, {t2['mood']}/{t2['genre']})"
            )

            # 4. Generate Track 3 (similar to Track 1 for recommendation ranking)
            r = await client.post(
                "/api/music/generate",
                json={
                    "mood": "Relaxed",
                    "genre": "Lo-Fi",
                    "tempo": 82,
                    "instruments": ["Piano", "Bass", "Flute"],
                    "duration": 10,
                    "prompt": "Calm rainy evening lo-fi piano and soft flute melody.",
                },
            )
            assert r.status_code == 200, r.text
            t3 = r.json()["data"]["track"]
            print(f"[PASS] POST /api/music/generate (Track 3: {t3['title']})")

            # 5. Stream & Download endpoints
            stream_r = await client.get(f"/api/music/{t1['id']}/stream")
            assert stream_r.status_code == 200
            assert len(stream_r.content) > 10000
            assert stream_r.headers["content-type"].startswith("audio/")

            dl_r = await client.get(f"/api/music/{t1['id']}/download")
            assert dl_r.status_code == 200
            assert "attachment" in dl_r.headers.get("content-disposition", "").lower()
            print("[PASS] GET /api/music/{id}/stream & /download")

            # 6. Library search & filtering
            lib_r = await client.get(
                "/api/music/library", params={"mood": "Relaxed", "genre": "Lo-Fi"}
            )
            assert lib_r.status_code == 200
            tracks = lib_r.json()["data"]["tracks"]
            assert len(tracks) >= 2
            print(f"[PASS] GET /api/music/library ({len(tracks)} filtered tracks)")

            # 7. Favorite toggle
            fav_r = await client.post(
                "/api/music/favorite", json={"track_id": t1["id"], "is_favorite": True}
            )
            assert fav_r.status_code == 200
            assert fav_r.json()["data"]["track"]["is_favorite"] is True
            print("[PASS] POST /api/music/favorite")

            # 8. Recommendations (FAISS track similarity & ChromaDB metadata query)
            rec_track_r = await client.get(
                "/api/music/recommendations", params={"track_id": t1["id"], "limit": 2}
            )
            assert rec_track_r.status_code == 200
            recs = rec_track_r.json()["data"]["recommendations"]
            assert len(recs) >= 1
            assert recs[0]["id"] != t1["id"]

            rec_query_r = await client.get(
                "/api/music/recommendations",
                params={
                    "mood": "Relaxed",
                    "genre": "Lo-Fi",
                    "prompt": "chill piano",
                    "limit": 2,
                },
            )
            assert rec_query_r.status_code == 200
            assert len(rec_query_r.json()["data"]["recommendations"]) >= 1
            print("[PASS] GET /api/music/recommendations (FAISS + ChromaDB)")

            # 9. History & Dashboard & Preferences
            hist_r = await client.get("/api/music/history")
            assert hist_r.status_code == 200
            assert len(hist_r.json()["data"]["history"]) >= 3

            dash_r = await client.get("/api/dashboard")
            assert dash_r.status_code == 200
            stats = dash_r.json()["data"]["stats"]
            assert stats["total_tracks"] == 3
            assert stats["total_favorites"] == 1
            assert stats["most_frequent_mood"] == "Relaxed"

            pref_put = await client.put(
                "/api/preferences",
                json={
                    "preferred_moods": ["Relaxed", "Cinematic"],
                    "preferred_genres": ["Lo-Fi"],
                    "preferred_instruments": ["Piano", "Bass"],
                    "preferred_tempo": 86,
                },
            )
            assert pref_put.status_code == 200
            pref_get = await client.get("/api/preferences")
            assert pref_get.json()["data"]["preferences"]["preferred_tempo"] == 86
            print("[PASS] GET /api/music/history, /api/dashboard, /api/preferences")

            # 10. Delete track
            del_r = await client.delete(f"/api/music/{t2['id']}")
            assert del_r.status_code == 200
            assert not Path(t2["audio_path"]).exists()
            print("[PASS] DELETE /api/music/{id}")

            # 11. Single-instrument isolation & mood differentiation checks
            from app.services.audio_generation import AlgorithmicMidiEngine, parse_root_and_scale
            roles_piano = AlgorithmicMidiEngine._assign_roles(["Piano"], "Lo-Fi", "Sad")
            assert roles_piano == ("Piano", "Piano", None, False, True), roles_piano
            roles_flute = AlgorithmicMidiEngine._assign_roles(["Flute"], "EDM", "Dreamy")
            assert roles_flute == ("Flute", None, None, False, True), roles_flute
            roles_drums = AlgorithmicMidiEngine._assign_roles(["Drums"], "Rock", "Energetic")
            assert roles_drums == (None, None, None, True, False), roles_drums

            _, sc_happy = parse_root_and_scale("C Major", "Happy", "Pop")
            _, sc_sad = parse_root_and_scale("C Major", "Sad", "Pop")
            _, sc_dreamy = parse_root_and_scale("C Major", "Dreamy", "Pop")
            _, sc_dark = parse_root_and_scale("C Major", "Dark", "Pop")
            assert sc_happy != sc_sad and sc_dreamy != sc_happy and sc_dark != sc_sad

            solo_r = await client.post(
                "/api/music/generate",
                json={
                    "mood": "Sad",
                    "genre": "Lo-Fi",
                    "tempo": 75,
                    "instruments": ["Piano"],
                    "duration": 10,
                    "prompt": "Solo sad piano piece",
                },
            )
            assert solo_r.status_code == 200, solo_r.text
            assert solo_r.json()["data"]["track"]["instruments"] == ["Piano"]

            # 12. Verify BPM speed scaling: 160 BPM produces ~2x beat events vs 80 BPM
            slow_r = await client.post(
                "/api/music/generate",
                json={
                    "mood": "Energetic",
                    "genre": "EDM",
                    "tempo": 80,
                    "instruments": ["Drums", "Bass"],
                    "duration": 10,
                },
            )
            fast_r = await client.post(
                "/api/music/generate",
                json={
                    "mood": "Energetic",
                    "genre": "EDM",
                    "tempo": 160,
                    "instruments": ["Drums", "Bass"],
                    "duration": 10,
                },
            )
            assert slow_r.status_code == 200 and fast_r.status_code == 200
            import numpy as np
            def _count_peaks(wav_path: str) -> int:
                with wave.open(wav_path, "rb") as wf:
                    raw = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).reshape(-1, 2)
                mono = np.abs(raw.mean(axis=1))
                # 50ms window RMS envelope
                win = 2205
                rms = np.sqrt(np.convolve(mono**2, np.ones(win) / win, mode="valid"))[::win]
                thresh = rms.mean() * 1.15
                return int(np.sum((rms[1:-1] > thresh) & (rms[1:-1] >= rms[:-2]) & (rms[1:-1] >= rms[2:])))
            slow_peaks = _count_peaks(slow_r.json()["data"]["track"]["audio_path"])
            fast_peaks = _count_peaks(fast_r.json()["data"]["track"]["audio_path"])
            assert fast_peaks > slow_peaks * 1.4, f"Expected 160 BPM ({fast_peaks}) >> 80 BPM ({slow_peaks})"
            print(f"[PASS] BPM speed scaling verified (80 BPM={slow_peaks} peaks vs 160 BPM={fast_peaks} peaks)")
            print("[PASS] Single-instrument isolation & mood scale differentiation")

            # 13. Track rename & Authentication + Profile picture/username checks
            rename_r = await client.patch(
                f"/api/music/{t1['id']}",
                json={"title": "Custom Midnight Piano"},
            )
            assert rename_r.status_code == 200, rename_r.text
            assert rename_r.json()["data"]["track"]["title"] == "Custom Midnight Piano"

            reg_r = await client.post(
                "/api/auth/register",
                json={"username": "alex_studio", "password": "secret123"},
            )
            assert reg_r.status_code == 200, reg_r.text
            token = reg_r.json()["data"]["token"]
            auth_headers = {"Authorization": f"Bearer {token}"}

            me_r = await client.get("/api/auth/me", headers=auth_headers)
            assert me_r.status_code == 200
            assert me_r.json()["data"]["user"]["username"] == "alex_studio"

            prof_r = await client.patch(
                "/api/auth/profile",
                headers=auth_headers,
                json={"username": "alex_renamed"},
            )
            assert prof_r.status_code == 200
            assert prof_r.json()["data"]["user"]["username"] == "alex_renamed"

            # Upload tiny 1x1 PNG avatar
            png_1x1 = (
                b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
                b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
                b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
            )
            av_r = await client.post(
                "/api/auth/avatar",
                headers=auth_headers,
                files={"file": ("avatar.png", png_1x1, "image/png")},
            )
            assert av_r.status_code == 200, av_r.text
            av_url = av_r.json()["data"]["user"]["avatar_url"]
            assert av_url.startswith("/api/auth/avatar/")
            av_get = await client.get(av_url)
            assert av_get.status_code == 200

            login_r = await client.post(
                "/api/auth/login",
                json={"username": "alex_renamed", "password": "secret123"},
            )
            assert login_r.status_code == 200
            logout_r = await client.post("/api/auth/logout", headers=auth_headers)
            assert logout_r.status_code == 200
            print("[PASS] Track rename, Auth (register/login/me/logout), Username & Avatar upload")

            # 14. Studio Mode API checks (Waveform, AI Separation, Trim, Merge, Extend, Mix WAV/MP3, AI Command)
            studio_login = await client.post(
                "/api/auth/login",
                json={"username": "alex_renamed", "password": "secret123"},
            )
            assert studio_login.status_code == 200
            studio_headers = {"Authorization": f"Bearer {studio_login.json()['data']['token']}"}

            orig_t1 = (await client.get("/api/music/library", headers=studio_headers)).json()["data"]["tracks"]
            orig_t1_dur = next(t["duration"] for t in orig_t1 if t["id"] == t1["id"])

            wf_r = await client.get(f"/api/studio/waveform/{t1['id']}")
            assert wf_r.status_code == 200, wf_r.text
            assert len(wf_r.json()["data"]["peaks"]) == 120

            sep_r = await client.post(f"/api/studio/separate/{t1['id']}")
            assert sep_r.status_code == 200, sep_r.text
            sep_data = sep_r.json()["data"]
            assert len(sep_data["stems"]) >= 4
            first_stem = sep_data["stems"][0]
            stem_stream = await client.get(first_stem["stream_url"])
            assert stem_stream.status_code == 200 and len(stem_stream.content) > 100

            trim_r = await client.post(
                "/api/studio/trim",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "start_ms": 1000,
                    "end_ms": 5000,
                    "save_as_track": True,
                    "title": "Trimmed Test Copy",
                },
            )
            assert trim_r.status_code == 200, trim_r.text
            assert 3500 <= trim_r.json()["data"]["duration_ms"] <= 4500

            merge_r = await client.post(
                "/api/studio/merge",
                headers=studio_headers,
                json={
                    "track_ids": [t1["id"], t3["id"]],
                    "crossfade_ms": 400,
                    "save_as_track": True,
                    "title": "Merged Test Track",
                },
            )
            assert merge_r.status_code == 200, merge_r.text
            assert merge_r.json()["data"]["track"]["title"] == "Merged Test Track"

            ext_r = await client.post(
                "/api/studio/extend",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "extra_seconds": 10,
                    "save_as_track": True,
                    "title": "Extended Test Track",
                },
            )
            assert ext_r.status_code == 200, ext_r.text
            assert ext_r.json()["data"]["duration_ms"] > orig_t1_dur * 1000

            mix_wav_r = await client.post(
                "/api/studio/mix",
                headers=studio_headers,
                json={
                    "clips": [
                        {
                            "track_id": t1["id"],
                            "stem_name": "piano",
                            "start_ms": 0,
                            "trim_start_ms": 0,
                            "volume": 1.2,
                            "muted": False,
                            "solo": False,
                        },
                        {
                            "track_id": t1["id"],
                            "stem_name": "drums",
                            "start_ms": 500,
                            "trim_start_ms": 0,
                            "volume": 0.8,
                            "muted": True,
                            "solo": False,
                        },
                    ],
                    "export_format": "wav",
                    "save_as_track": True,
                    "title": "Studio Mix WAV",
                },
            )
            assert mix_wav_r.status_code == 200, mix_wav_r.text
            wav_dl = await client.get(mix_wav_r.json()["data"]["download_url"])
            assert wav_dl.status_code == 200 and len(wav_dl.content) > 100

            mix_mp3_r = await client.post(
                "/api/studio/mix",
                headers=studio_headers,
                json={
                    "clips": [
                        {
                            "track_id": t1["id"],
                            "stem_name": "piano",
                            "start_ms": 0,
                            "trim_start_ms": 0,
                            "volume": 1.0,
                            "muted": False,
                            "solo": False,
                        }
                    ],
                    "export_format": "mp3",
                    "save_as_track": False,
                },
            )
            assert mix_mp3_r.status_code == 200, mix_mp3_r.text
            mp3_dl = await client.get(mix_mp3_r.json()["data"]["download_url"])
            assert mp3_dl.status_code == 200 and len(mp3_dl.content) > 100

            ai_cmd_r = await client.post(
                "/api/studio/ai-command",
                json={
                    "instruction": "Mute drums and boost piano to 130%",
                    "stems": ["piano", "drums", "bass", "guitar", "other"],
                    "duration_sec": 30,
                },
            )
            assert ai_cmd_r.status_code == 200, ai_cmd_r.text
            assert len(ai_cmd_r.json()["data"]["actions"]) >= 1

            # Confirm original track duration remained intact
            after_lib = (await client.get("/api/music/library", headers=studio_headers)).json()["data"]["tracks"]
            after_t1_dur = next(t["duration"] for t in after_lib if t["id"] == t1["id"])
            assert after_t1_dur == orig_t1_dur
            print("[PASS] Studio Mode: waveform, stems, trim, merge, extend, multitrack WAV/MP3 & AI edit")

            # 15. Studio 6-Tool Card endpoints (Split Vocals/Instrumental fast & Demucs, Edit Section, AI Speech, Remix)
            split_vi_r = await client.post(
                f"/api/studio/separate/{t1['id']}?mode=vocals_instrumental&engine=fast"
            )
            assert split_vi_r.status_code == 200, split_vi_r.text
            vi_stems = split_vi_r.json()["data"]["stems"]
            assert [s["stem_name"] for s in vi_stems] == ["Vocals", "Instrumental"]
            assert split_vi_r.json()["data"]["separation_engine"] == "spectral_hpss_separator"
            assert "rms" in vi_stems[0]

            mute_cut_r = await client.post(
                "/api/studio/edit-section",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "start_ms": 1500,
                    "end_ms": 3000,
                    "edit_action": "mute_cut",
                    "save_as_track": False,
                },
            )
            assert mute_cut_r.status_code == 200, mute_cut_r.text

            loop_ext_r = await client.post(
                "/api/studio/extend",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "extra_seconds": 8,
                    "extend_mode": "seamless_loop",
                    "fade_out_sec": 1.0,
                    "save_as_track": False,
                },
            )
            assert loop_ext_r.status_code == 200 and loop_ext_r.json()["data"]["stream_url"]

            edit_sec_r = await client.post(
                "/api/studio/edit-section",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "start_ms": 2000,
                    "end_ms": 5000,
                    "edit_action": "boost",
                    "mood": "Energetic",
                    "genre": "Synthwave",
                    "instruments": ["Synthesizer"],
                    "save_as_track": True,
                    "title": "Edited Bridge Copy",
                },
            )
            assert edit_sec_r.status_code == 200, edit_sec_r.text
            assert edit_sec_r.json()["data"]["track"]["title"] == "Edited Bridge Copy"

            speech_r = await client.post(
                "/api/studio/speech",
                headers=studio_headers,
                json={
                    "text": "Welcome to Neural Sound Studio.",
                    "voice_id": "aria",
                    "rate_pct": 0,
                    "pitch_hz": 6,
                    "save_as_track": True,
                    "title": "Studio Voice Intro",
                },
            )
            assert speech_r.status_code == 200, speech_r.text
            speech_track = speech_r.json()["data"]["track"]
            speech_dl = await client.get(speech_r.json()["data"]["download_url"])
            assert speech_dl.status_code == 200 and len(speech_dl.content) > 1000

            # Confirm saving a multitrack mix combining a track + speech clip succeeds cleanly
            voice_mix_r = await client.post(
                "/api/studio/mix",
                headers=studio_headers,
                json={
                    "clips": [
                        {"track_id": t1["id"], "stem_name": None, "start_ms": 0, "volume": 0.8},
                        {"track_id": speech_track["id"], "stem_name": "voice", "start_ms": 500, "volume": 1.1},
                    ],
                    "export_format": "wav",
                    "save_as_track": False,
                },
            )
            assert voice_mix_r.status_code == 200, voice_mix_r.text

            remix_r = await client.post(
                "/api/studio/remix",
                headers=studio_headers,
                json={
                    "track_id": t1["id"],
                    "remix_style": "club_edm",
                    "intensity": "overhaul",
                    "tempo": 124,
                    "save_as_track": True,
                    "title": "Club Remix Copy",
                },
            )
            assert remix_r.status_code == 200, remix_r.text
            assert remix_r.json()["data"]["track"]["title"] == "Club Remix Copy"
            print("[PASS] Studio 6-Tool endpoints: Split Vocals/Instrumental, Edit Section, Speech & Remix")

            # 16. Unified DAW Range Selection Cut & Split Clip & Pan/Speed Mix checks
            del_range_r = await client.post(
                "/api/studio/cut-range",
                json={
                    "track_id": t1["id"],
                    "start_ms": 2000,
                    "end_ms": 4000,
                    "mode": "delete_selection",
                },
            )
            assert del_range_r.status_code == 200, del_range_r.text
            cut_file = del_range_r.json()["data"]["filename"]
            cut_dur = del_range_r.json()["data"]["duration_ms"]
            assert cut_dur < orig_t1_dur * 1000

            keep_range_r = await client.post(
                "/api/studio/cut-range",
                json={
                    "track_id": t1["id"],
                    "source_filename": cut_file,
                    "start_ms": 500,
                    "end_ms": 3500,
                    "mode": "keep_selection",
                },
            )
            assert keep_range_r.status_code == 200, keep_range_r.text
            assert 2600 <= keep_range_r.json()["data"]["duration_ms"] <= 3400

            split_clip_r = await client.post(
                "/api/studio/split-clip",
                json={
                    "track_id": t1["id"],
                    "source_filename": keep_range_r.json()["data"]["filename"],
                    "split_ms": 1500,
                },
            )
            assert split_clip_r.status_code == 200, split_clip_r.text
            left_fn = split_clip_r.json()["data"]["left"]["filename"]
            right_fn = split_clip_r.json()["data"]["right"]["filename"]

            daw_mix_r = await client.post(
                "/api/studio/mix",
                headers=studio_headers,
                json={
                    "clips": [
                        {
                            "track_id": t1["id"],
                            "source_filename": left_fn,
                            "start_ms": 0,
                            "volume": 1.1,
                            "pan": -0.5,
                            "speed": 1.1,
                            "transpose": 2,
                        },
                        {
                            "track_id": t1["id"],
                            "source_filename": right_fn,
                            "start_ms": 1400,
                            "volume": 0.9,
                            "pan": 0.5,
                            "speed": 1.0,
                            "transpose": 0,
                        },
                    ],
                    "export_format": "wav",
                    "save_as_track": True,
                    "title": "DAW Edited Project",
                },
            )
            assert daw_mix_r.status_code == 200, daw_mix_r.text
            assert daw_mix_r.json()["data"]["track"]["title"] == "DAW Edited Project"
            print("[PASS] Unified DAW: Range Delete/Keep, Split Clip, Pan/Speed/Transpose Mix")

    print("\nALL BACKEND END-TO-END TESTS PASSED!")


if __name__ == "__main__":
    asyncio.run(run_end_to_end_tests())
