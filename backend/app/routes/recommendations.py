from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Query

from app.services.recommendation_service import get_recommendation_service

router = APIRouter(prefix="/api/music", tags=["recommendations"])


@router.get("/recommendations")
def get_recommendations(
    track_id: Optional[int] = Query(default=None, ge=1),
    mood: Optional[str] = Query(default=None),
    genre: Optional[str] = Query(default=None),
    prompt: Optional[str] = Query(default=None),
    limit: int = Query(default=5, ge=1, le=20),
) -> Dict[str, Any]:
    """
    Semantic music recommendations using Hugging Face embeddings + FAISS + ChromaDB.
    - When `track_id` is supplied, finds tracks closest to that track in FAISS.
    - Otherwise uses `mood`, `genre`, and `prompt` for ChromaDB metadata-filtered semantic search.
    """
    rec_service = get_recommendation_service()

    if track_id is not None:
        recs = rec_service.recommend_similar_to_track(track_id=track_id, limit=limit)
        mode = "track_similarity"
    else:
        recs = rec_service.recommend_by_query(
            query_text=prompt or "",
            mood=mood if mood and mood != "All" else None,
            genre=genre if genre and genre != "All" else None,
            limit=limit,
        )
        mode = "semantic_query"

    return {
        "success": True,
        "message": f"Found {len(recs)} recommendations",
        "data": {
            "mode": mode,
            "recommendations": recs,
            "vector_status": rec_service.status(),
        },
    }
