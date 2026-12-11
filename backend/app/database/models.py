from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator

ALLOWED_MOODS = [
    "Happy",
    "Sad",
    "Relaxed",
    "Energetic",
    "Romantic",
    "Dreamy",
    "Dark",
    "Motivational",
    "Peaceful",
    "Cinematic",
]

ALLOWED_GENRES = [
    "Classical",
    "Jazz",
    "Lo-Fi",
    "EDM",
    "Hip-Hop",
    "Rock",
    "Ambient",
    "Synthwave",
    "Orchestral",
    "Pop",
]

ALLOWED_INSTRUMENTS = [
    "Piano",
    "Guitar",
    "Violin",
    "Drums",
    "Soft Drums",
    "Flute",
    "Synthesizer",
    "Bass",
    "Cello",
    "Saxophone",
    "Harp",
    "Pad",
]


class GenerateMusicRequest(BaseModel):
    mood: Optional[str] = Field(default="Relaxed", description="Target musical mood")
    genre: Optional[str] = Field(default="Lo-Fi", description="Target musical genre")
    tempo: Optional[int] = Field(default=90, ge=40, le=220, description="Tempo in BPM")
    instruments: List[str] = Field(
        default_factory=lambda: ["Piano", "Soft Drums", "Bass"],
        description="Selected instruments",
    )
    duration: int = Field(
        default=30,
        ge=10,
        le=180,
        description="Duration in seconds (10 to 180 seconds)",
    )
    prompt: str = Field(
        default="",
        max_length=1000,
        description="Natural language creative description",
    )
    interpret_from_prompt: bool = Field(
        default=False,
        description="When true, Groq AI infers mood/genre/tempo/instruments primarily from prompt",
    )

    @field_validator("instruments")
    @classmethod
    def validate_instruments(cls, v: List[str]) -> List[str]:
        cleaned = [item.strip() for item in v if item and item.strip()]
        return cleaned or ["Piano", "Bass"]


class FavoriteRequest(BaseModel):
    track_id: int = Field(..., ge=1)
    is_favorite: Optional[bool] = Field(
        default=None,
        description="Explicit favorite state; if omitted, toggles current state",
    )


class UserPreferencesUpdate(BaseModel):
    preferred_moods: List[str] = Field(default_factory=list)
    preferred_genres: List[str] = Field(default_factory=list)
    preferred_instruments: List[str] = Field(default_factory=list)
    preferred_tempo: int = Field(default=95, ge=40, le=220)


class RenameTrackRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=100)

    @field_validator("title")
    @classmethod
    def strip_title(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Track name cannot be empty")
        return cleaned


class AuthCredentialsRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=4, max_length=128)

    @field_validator("username")
    @classmethod
    def clean_username(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 3:
            raise ValueError("Username must be at least 3 characters")
        return cleaned


class ProfileUpdateRequest(BaseModel):
    username: Optional[str] = Field(default=None, min_length=3, max_length=32)
    avatar_url: Optional[str] = Field(default=None, max_length=500)

    @field_validator("username")
    @classmethod
    def clean_optional_username(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if len(cleaned) < 3:
            raise ValueError("Username must be at least 3 characters")
        return cleaned


class FirebaseAuthRequest(BaseModel):
    id_token: str = Field(..., min_length=20, max_length=16384)
    display_name: Optional[str] = Field(default=None, max_length=64)
    photo_url: Optional[str] = Field(default=None, max_length=1000)


class ApiResponse(BaseModel):
    success: bool = True
    message: str = "OK"
    data: Optional[Any] = None
    meta: Optional[Dict[str, Any]] = None
