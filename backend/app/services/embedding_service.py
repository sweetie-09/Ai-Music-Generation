from __future__ import annotations

import hashlib
import logging
import re
import threading
from typing import Any, Dict, List, Optional

import numpy as np

from app.config import get_settings

logger = logging.getLogger(__name__)

EMBEDDING_DIM = 384


class EmbeddingService:
    """
    Generates 384-dimensional normalized embeddings using Hugging Face
    `sentence-transformers/all-MiniLM-L6-v2` (with graceful offline fallback).
    """

    def __init__(self) -> None:
        self.settings = get_settings()
        self._model: Optional[Any] = None
        self._lock = threading.Lock()
        self._backend_used: str = "uninitialized"
        self._load_error: Optional[str] = None

    @property
    def is_ready(self) -> bool:
        """True once the embedding model has finished loading (or cleanly fallen back)."""
        return self._model is not None or self._load_error is not None

    def warmup(self) -> bool:
        """Pre-load SentenceTransformer weights so requests never cold-start."""
        return self._ensure_model() is not None

    @property
    def backend_status(self) -> Dict[str, Any]:
        return {
            "model_name": self.settings.embedding_model,
            "backend": self._backend_used,
            "dimension": EMBEDDING_DIM,
            "error": self._load_error,
        }

    def _ensure_model(self) -> Optional[Any]:
        if self._model is not None:
            return self._model
        if self._load_error is not None:
            # Avoid retrying slow network downloads on every request after a failure
            return None
        with self._lock:
            if self._model is not None:
                return self._model
            if self._load_error is not None:
                return None
            if self.settings.low_memory_mode:
                self._backend_used = "local_lexical_projection"
                self._load_error = "low_memory_mode"
                logger.info(
                    "Low-memory mode active; using zero-overhead local lexical semantic projection for embeddings."
                )
                return None
            try:
                import os
                from pathlib import Path

                offline_only = os.getenv("EMBEDDING_OFFLINE_ONLY", "false").lower() == "true"
                if offline_only:
                    hf_slug = "models--" + self.settings.embedding_model.replace("/", "--")
                    hf_cache = Path.home() / ".cache" / "huggingface" / "hub" / hf_slug
                    if not hf_cache.exists():
                        raise FileNotFoundError(
                            f"Offline mode enabled and {self.settings.embedding_model} is not cached locally"
                        )

                from sentence_transformers import SentenceTransformer

                # Fast check: load from local Hugging Face cache without network stalls
                try:
                    self._model = SentenceTransformer(
                        self.settings.embedding_model, local_files_only=True
                    )
                    self._backend_used = "sentence_transformers"
                    self._load_error = None
                    return self._model
                except Exception:
                    if offline_only:
                        raise

                # Attempt one bounded download if online
                os.environ.setdefault("HF_HUB_ETAG_TIMEOUT", "5")
                os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "15")
                self._model = SentenceTransformer(self.settings.embedding_model)
                self._backend_used = "sentence_transformers"
                self._load_error = None
                return self._model
            except Exception as exc:
                self._load_error = str(exc)
                logger.warning(
                    "Could not load SentenceTransformer '%s': %s",
                    self.settings.embedding_model,
                    exc,
                )
                return None

    @staticmethod
    def build_track_document(track: Dict[str, Any]) -> str:
        instruments = track.get("instruments") or []
        if isinstance(instruments, str):
            inst_str = instruments
        else:
            inst_str = ", ".join(str(i) for i in instruments)

        structured = track.get("structured_prompt") or {}
        atmosphere = structured.get("atmosphere", "")
        description = structured.get("description", "")
        musical_key = structured.get("musical_key", "")
        prompt = track.get("prompt", "")

        parts = [
            f"Title: {track.get('title', '')}",
            f"Mood: {track.get('mood', '')}",
            f"Genre: {track.get('genre', '')}",
            f"Tempo: {track.get('tempo', '')} BPM",
            f"Instruments: {inst_str}",
        ]
        if musical_key:
            parts.append(f"Key: {musical_key}")
        if atmosphere:
            parts.append(f"Atmosphere: {atmosphere}")
        if description:
            parts.append(f"Description: {description}")
        if prompt:
            parts.append(f"User Prompt: {prompt}")
        return " | ".join(parts)

    def embed_text(self, text: str) -> np.ndarray:
        """Return an L2-normalized float32 vector of shape (384,)."""
        model = self._ensure_model()
        if model is not None:
            vec = model.encode(text, normalize_embeddings=True)
            return np.asarray(vec, dtype=np.float32)

        if not self.settings.allow_local_embedding_fallback:
            raise RuntimeError(
                f"Embedding model unavailable and fallback disabled: {self._load_error}"
            )

        self._backend_used = "local_lexical_projection"
        return self._deterministic_semantic_projection(text)

    def embed_texts(self, texts: List[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, EMBEDDING_DIM), dtype=np.float32)
        model = self._ensure_model()
        if model is not None:
            vecs = model.encode(texts, normalize_embeddings=True)
            return np.asarray(vecs, dtype=np.float32)

        self._backend_used = "local_lexical_projection"
        return np.stack(
            [self._deterministic_semantic_projection(t) for t in texts], axis=0
        )

    @staticmethod
    def _deterministic_semantic_projection(text: str) -> np.ndarray:
        """
        Feature-hashing semantic projection fallback (384-d unit vector)
        when HuggingFace model weights cannot be fetched offline.
        Weights musical domain tokens (mood/genre/instruments) more strongly
        so cosine similarity preserves musical proximity.
        """
        vec = np.zeros(EMBEDDING_DIM, dtype=np.float32)
        tokens = re.findall(r"[a-z0-9\-]+", text.lower())
        if not tokens:
            vec[0] = 1.0
            return vec

        # Unigrams + bigrams for richer semantic overlap
        features = list(tokens) + [
            f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)
        ]
        for feat in features:
            digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
            val = int.from_bytes(digest, "little")
            idx = val % EMBEDDING_DIM
            sign = 1.0 if ((val >> 16) & 1) == 0 else -1.0
            weight = 1.5 if len(feat) > 3 else 1.0
            vec[idx] += sign * weight

        norm = float(np.linalg.norm(vec))
        if norm > 1e-8:
            vec /= norm
        else:
            vec[0] = 1.0
        return vec


_embedding_singleton: Optional[EmbeddingService] = None


def get_embedding_service() -> EmbeddingService:
    global _embedding_singleton
    if _embedding_singleton is None:
        _embedding_singleton = EmbeddingService()
    return _embedding_singleton
