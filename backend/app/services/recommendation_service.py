from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import chromadb
import faiss
import numpy as np

from app.config import get_settings
from app.database.db import fetch_all_tracks, fetch_track_by_id
from app.services.embedding_service import EMBEDDING_DIM, get_embedding_service
from app.services.groq_service import GroqMusicPlanner

logger = logging.getLogger(__name__)


class VectorRecommendationService:
    """
    Hybrid vector recommendation architecture without redundant embedding computation:
    - EmbeddingService computes 384-d normalized vectors once per track.
    - FAISS (IndexIDMap2 + IndexFlatIP) handles fast numeric k-NN cosine similarity
      lookups across all track IDs.
    - ChromaDB stores document text and filterable metadata (mood, genre, tempo,
      instruments) for metadata-filtered semantic retrieval.
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self.embedder = get_embedding_service()
        self.planner = GroqMusicPlanner()
        self._lock = threading.Lock()
        self._warmup_started = False

        self.faiss_file: Path = self.settings.faiss_index_dir / "tracks.index"
        self.faiss_index: faiss.IndexIDMap2 = self._load_or_create_faiss()

        self.chroma_client = chromadb.PersistentClient(
            path=str(self.settings.chroma_persist_dir),
            settings=chromadb.config.Settings(anonymized_telemetry=False),
        )
        self.chroma_collection = self.chroma_client.get_or_create_collection(
            name="music_tracks",
            embedding_function=None,
            metadata={"hnsw:space": "cosine"},
        )

    def _load_or_create_faiss(self) -> faiss.IndexIDMap2:
        if self.faiss_file.exists():
            try:
                loaded = faiss.read_index(str(self.faiss_file))
                if isinstance(loaded, faiss.IndexIDMap2):
                    return loaded
                return faiss.IndexIDMap2(loaded)
            except Exception as exc:
                logger.warning("Failed to load FAISS index, recreating: %s", exc)
        base = faiss.IndexFlatIP(EMBEDDING_DIM)
        return faiss.IndexIDMap2(base)

    def _persist_faiss(self) -> None:
        self.settings.faiss_index_dir.mkdir(parents=True, exist_ok=True)
        faiss.write_index(self.faiss_index, str(self.faiss_file))

    def index_track(self, track: Dict[str, Any]) -> None:
        """Compute embedding once and upsert into both FAISS (vectors) and ChromaDB (metadata + doc)."""
        track_id = int(track["id"])
        doc_text = self.embedder.build_track_document(track)
        vec = self.embedder.embed_text(doc_text)
        vec_2d = np.asarray([vec], dtype=np.float32)
        ids_arr = np.asarray([track_id], dtype=np.int64)

        with self._lock:
            # Update FAISS (remove existing ID if present, then add)
            try:
                self.faiss_index.remove_ids(ids_arr)
            except Exception:
                pass
            self.faiss_index.add_with_ids(vec_2d, ids_arr)
            self._persist_faiss()

            # Update ChromaDB with pre-computed embedding & rich metadata
            instruments = track.get("instruments") or []
            inst_csv = (
                instruments
                if isinstance(instruments, str)
                else ", ".join(str(i) for i in instruments)
            )
            self.chroma_collection.upsert(
                ids=[str(track_id)],
                embeddings=[vec.tolist()],
                documents=[doc_text],
                metadatas=[
                    {
                        "track_id": track_id,
                        "title": str(track.get("title", "")),
                        "mood": str(track.get("mood", "")),
                        "genre": str(track.get("genre", "")),
                        "tempo": int(track.get("tempo", 90)),
                        "instruments": inst_csv,
                        "created_at": str(track.get("created_at", "")),
                    }
                ],
            )

    def delete_track(self, track_id: int) -> None:
        ids_arr = np.asarray([int(track_id)], dtype=np.int64)
        with self._lock:
            try:
                self.faiss_index.remove_ids(ids_arr)
                self._persist_faiss()
            except Exception as exc:
                logger.debug("FAISS delete skipped for %s: %s", track_id, exc)

            try:
                self.chroma_collection.delete(ids=[str(track_id)])
            except Exception as exc:
                logger.debug("ChromaDB delete skipped for %s: %s", track_id, exc)

    def sync_from_sqlite(self) -> int:
        """Ensure all SQLite tracks are present in FAISS and ChromaDB."""
        tracks = fetch_all_tracks()
        if not tracks:
            return 0
        existing_chroma_ids = set(self.chroma_collection.get(include=[]).get("ids", []))
        synced = 0
        for track in tracks:
            if str(track["id"]) not in existing_chroma_ids or self.faiss_index.ntotal == 0:
                self.index_track(track)
                synced += 1
        return synced

    def recommend_similar_to_track(
        self, track_id: int, limit: int = 5, include_explanation: bool = True
    ) -> List[Dict[str, Any]]:
        """Find top-K similar tracks using FAISS cosine similarity + optional Groq reasoning."""
        source_track = fetch_track_by_id(track_id)
        if source_track is None:
            return []

        if self.faiss_index.ntotal <= 1:
            self.sync_from_sqlite()

        if self.faiss_index.ntotal <= 1:
            return []

        doc_text = self.embedder.build_track_document(source_track)
        query_vec = np.asarray([self.embedder.embed_text(doc_text)], dtype=np.float32)

        k = min(limit + 3, max(1, self.faiss_index.ntotal))
        with self._lock:
            scores, ids = self.faiss_index.search(query_vec, k)

        results: List[Dict[str, Any]] = []
        for raw_score, raw_id in zip(scores[0], ids[0]):
            if int(raw_id) <= 0 or int(raw_id) == int(track_id):
                continue
            candidate = fetch_track_by_id(int(raw_id))
            if candidate is None:
                continue
            sim = float(max(0.0, min(1.0, raw_score)))
            reason = (
                self.planner.explain_recommendation(source_track, candidate, sim)
                if include_explanation and len(results) < 3
                else self.planner._fallback_explanation(source_track, candidate, sim)
            )
            results.append(
                {
                    **candidate,
                    "similarity_score": round(sim, 4),
                    "recommendation_reason": reason,
                    "retrieval_engine": "faiss_cosine + chromadb_metadata",
                }
            )
            if len(results) >= limit:
                break

        return results

    def recommend_by_query(
        self,
        query_text: str = "",
        mood: Optional[str] = None,
        genre: Optional[str] = None,
        limit: int = 5,
    ) -> List[Dict[str, Any]]:
        """
        Metadata-filtered semantic search via ChromaDB when mood/genre filters
        are provided, or FAISS semantic search when querying across the full catalog.
        """
        all_tracks = fetch_all_tracks()
        if not all_tracks:
            return []

        if self.chroma_collection.count() == 0:
            self.sync_from_sqlite()

        search_text = " | ".join(
            part
            for part in [
                f"Mood: {mood}" if mood else "",
                f"Genre: {genre}" if genre else "",
                query_text.strip(),
            ]
            if part
        )
        if not search_text:
            search_text = "Relaxed Lo-Fi Piano instrumental"

        query_vec = self.embedder.embed_text(search_text)

        where_clauses: List[Dict[str, Any]] = []
        if mood:
            where_clauses.append({"mood": mood})
        if genre:
            where_clauses.append({"genre": genre})

        where_filter: Optional[Dict[str, Any]] = None
        if len(where_clauses) == 1:
            where_filter = where_clauses[0]
        elif len(where_clauses) > 1:
            where_filter = {"$and": where_clauses}

        try:
            n_results = min(limit, max(1, self.chroma_collection.count()))
            chroma_res = self.chroma_collection.query(
                query_embeddings=[query_vec.tolist()],
                n_results=n_results,
                where=where_filter,
                include=["distances", "metadatas"],
            )
            ids_list = chroma_res.get("ids", [[]])[0]
            dist_list = chroma_res.get("distances", [[]])[0]

            # If strict metadata filter returned nothing, relax filter to full semantic FAISS search
            if not ids_list and where_filter is not None:
                return self._faiss_query_fallback(query_vec, limit, mood, genre)

            results: List[Dict[str, Any]] = []
            for tid_str, dist in zip(ids_list, dist_list):
                track = fetch_track_by_id(int(tid_str))
                if not track:
                    continue
                sim = float(max(0.0, min(1.0, 1.0 - float(dist))))
                results.append(
                    {
                        **track,
                        "similarity_score": round(sim, 4),
                        "recommendation_reason": (
                            f"Semantic match for {mood or track['mood']} {genre or track['genre']} "
                            f"({int(round(sim * 100))}% similarity)."
                        ),
                        "retrieval_engine": "chromadb_filtered" if where_filter else "chromadb_semantic",
                    }
                )
            return results
        except Exception as exc:
            logger.warning("ChromaDB query failed, falling back to FAISS: %s", exc)
            return self._faiss_query_fallback(query_vec, limit, mood, genre)

    def _faiss_query_fallback(
        self, query_vec: np.ndarray, limit: int, mood: Optional[str], genre: Optional[str]
    ) -> List[Dict[str, Any]]:
        if self.faiss_index.ntotal == 0:
            return []
        k = min(limit, self.faiss_index.ntotal)
        vec_2d = np.asarray([query_vec], dtype=np.float32)
        with self._lock:
            scores, ids = self.faiss_index.search(vec_2d, k)
        results: List[Dict[str, Any]] = []
        for raw_score, raw_id in zip(scores[0], ids[0]):
            if int(raw_id) <= 0:
                continue
            track = fetch_track_by_id(int(raw_id))
            if not track:
                continue
            sim = float(max(0.0, min(1.0, raw_score)))
            results.append(
                {
                    **track,
                    "similarity_score": round(sim, 4),
                    "recommendation_reason": (
                        f"Closest musical match in your library for {mood or 'selected'} "
                        f"{genre or 'style'} ({int(round(sim * 100))}% similarity)."
                    ),
                    "retrieval_engine": "faiss_cosine",
                }
            )
        return results

    @property
    def is_embedder_ready(self) -> bool:
        return self.embedder.is_ready

    def warmup_async(self) -> None:
        """Pre-load the SentenceTransformer model in a background daemon thread."""
        if self._warmup_started or self.embedder.is_ready:
            return
        if self.settings.low_memory_mode:
            with self._lock:
                self._warmup_started = True
                self.embedder._ensure_model()
            return
        with self._lock:
            if self._warmup_started or self.embedder.is_ready:
                return
            self._warmup_started = True

        def _run_warmup() -> None:
            try:
                loaded = self.embedder.warmup()
                logger.info(
                    "Embedding model background warmup complete (sentence_transformers=%s).",
                    loaded,
                )
            except Exception as exc:
                logger.debug("Embedding warmup notice: %s", exc)

        threading.Thread(
            target=_run_warmup,
            name="cadence-embedder-warmup",
            daemon=True,
        ).start()

    def quick_similar_by_metadata(
        self, source_track: Dict[str, Any], limit: int = 4
    ) -> List[Dict[str, Any]]:
        """Instant <2ms similarity fallback used while vector model warmup is still in flight."""
        source_id = int(source_track["id"])
        source_mood = str(source_track.get("mood") or "").lower()
        source_genre = str(source_track.get("genre") or "").lower()
        source_tempo = int(source_track.get("tempo") or 90)
        source_insts = {str(i).lower() for i in (source_track.get("instruments") or [])}

        scored = []
        for cand in fetch_all_tracks():
            if int(cand["id"]) == source_id:
                continue
            score = 0.25
            if str(cand.get("genre") or "").lower() == source_genre and source_genre:
                score += 0.32
            if str(cand.get("mood") or "").lower() == source_mood and source_mood:
                score += 0.25
            tempo_diff = abs(int(cand.get("tempo") or 90) - source_tempo)
            score += max(0.0, 0.1 - min(tempo_diff, 50) / 500.0)
            cand_insts = {str(i).lower() for i in (cand.get("instruments") or [])}
            if source_insts and cand_insts:
                overlap = len(source_insts & cand_insts) / max(1, len(source_insts | cand_insts))
                score += 0.08 * overlap
            sim = float(max(0.0, min(0.99, score)))
            scored.append((sim, cand))

        scored.sort(key=lambda item: item[0], reverse=True)
        return [
            {
                **cand,
                "similarity_score": round(sim, 4),
                "recommendation_reason": self.planner._fallback_explanation(
                    source_track, cand, sim
                ),
                "retrieval_engine": "fast_metadata_affinity",
            }
            for sim, cand in scored[:limit]
        ]

    def status(self) -> Dict[str, Any]:
        return {
            "faiss_vectors": int(self.faiss_index.ntotal),
            "chromadb_documents": int(self.chroma_collection.count()),
            "embedding": self.embedder.backend_status,
        }


_rec_singleton: Optional[VectorRecommendationService] = None


def get_recommendation_service() -> VectorRecommendationService:
    global _rec_singleton
    if _rec_singleton is None:
        _rec_singleton = VectorRecommendationService()
    return _rec_singleton
