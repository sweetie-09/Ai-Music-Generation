# CADENCE - AI MUSIC GENERATION PLATFORM

A full-stack generative AI instrumental music studio built with **React + Vite + Tailwind CSS**, **FastAPI + Gunicorn**, **SQLite3**, **Groq Cloud**, **Hugging Face MusicGen** (with an **Algorithmic MIDI Composition Engine** fallback), **Sentence-Transformers (`all-MiniLM-L6-v2`)**, **FAISS**, and **ChromaDB**.

---

## Key Features

- **AI Composition Studio**: Select Mood (9 moods), Genre (10 genres), Tempo (presets or custom 45–200 BPM), Instruments (multi-select), Duration (30s, 1m, 2m, or custom), and natural-language creative prompts.
- **Groq LLM Prompt Intelligence**: Converts natural-language scene descriptions and user controls into structured musical blueprints (track title, key, chord progression, arrangement structure, MusicGen prompt, and recommendation explanations).
- **Dual Audio Synthesis Architecture**:
  - **Primary (AI Audio)**: Meta MusicGen (`facebook/musicgen-small`) via Hugging Face Inference API when `HF_API_TOKEN` is configured.
  - **Fallback (Algorithmic MIDI Composition Engine)**: Multi-track polyphonic synthesizer rendering stereo WAV tracks with scales, chord progressions, basslines, melodic motifs, synthesized drums, stereo panning, and reverb—explicitly badged in the UI as **MIDI Synth** so AI-generated audio and algorithmic synthesis are always clearly distinguished.
- **Interactive Bottom Music Player**: HTML5 Audio playback with Play/Pause, Next/Previous queue navigation, seekable progress bar, volume/mute, favorite toggle, and WAV download.
- **Music Library, Favorites & History**: Search, filter by mood/genre, sort by date/title/tempo, delete tracks, inspect generation parameters, and regenerate similar tracks.
- **Hybrid Vector Recommendations (FAISS + ChromaDB)**:
  - Single-pass 384-d embeddings via `sentence-transformers/all-MiniLM-L6-v2`.
  - **FAISS** (`IndexIDMap2` + `IndexFlatIP`) handles fast cosine similarity k-NN lookup across track IDs.
  - **ChromaDB** (`PersistentClient`) stores track documents and filterable metadata (`mood`, `genre`, `tempo`, `instruments`) without duplicating embedding computation.

---

## Project Structure

```text
AI-MUSIC-GENERATOR/
├── backend/
│   ├── app/
│   │   ├── database/
│   │   │   ├── db.py
│   │   │   └── models.py
│   │   ├── routes/
│   │   │   ├── music.py
│   │   │   ├── recommendations.py
│   │   │   └── history.py
│   │   ├── services/
│   │   │   ├── groq_service.py
│   │   │   ├── audio_generation.py
│   │   │   ├── embedding_service.py
│   │   │   └── recommendation_service.py
│   │   ├── utils/
│   │   │   └── audio_utils.py
│   │   ├── config.py
│   │   └── main.py
│   ├── generated_music/
│   ├── main.py
│   ├── requirements.txt
│   ├── Procfile
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── constants/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── package.json
│   ├── vite.config.js
│   ├── vercel.json
│   └── .env.example
├── render.yaml
├── .gitignore
└── README.md
```

---

## Local Setup & Execution

### 1. Backend (Python / FastAPI)

```bash
cd AI-MUSIC-GENERATOR/backend
python -m venv .venv

# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` and add your API keys (never commit `.env`):
- `GROQ_API_KEY` (from https://console.groq.com) — optional; falls back to rule-based NLP planner if unset.
- `HF_API_TOKEN` (from https://huggingface.co/settings/tokens) — optional; falls back to the Algorithmic MIDI Composition Engine if unset or unavailable.

Start the backend server:

```bash
python main.py
# Or production Gunicorn (Linux/macOS):
# gunicorn -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:8000 main:app
```

Backend runs at `http://localhost:8000` (API docs at `http://localhost:8000/docs`).

### 2. Frontend (React + Vite + Tailwind CSS)

```bash
cd AI-MUSIC-GENERATOR/frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173` and proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/music/generate` | Plan via Groq, generate audio, persist to SQLite, index vectors |
| `GET` | `/api/music/library` | List/search/filter/sort saved tracks |
| `GET` | `/api/music/history` | Retrieve generation history |
| `GET` | `/api/music/recommendations` | FAISS + ChromaDB semantic recommendations |
| `POST` | `/api/music/favorite` | Toggle or set track favorite status |
| `DELETE` | `/api/music/{track_id}` | Delete track, audio file, and vector index entries |
| `GET` | `/api/music/{track_id}/stream` | Stream audio file for HTML5 Audio playback |
| `GET` | `/api/music/{track_id}/download` | Download generated audio file |
| `GET` | `/api/dashboard` | Dashboard statistics, recent tracks, favorites |
| `GET` / `PUT` | `/api/preferences` | Read or update user preferences |
| `GET` | `/api/health` | Health & AI/Vector service diagnostics |

---

## Deployment

- **Frontend (Vercel)**: Import `AI-MUSIC-GENERATOR/frontend` into Vercel (`frontend/vercel.json` is preconfigured). Set `VITE_API_BASE_URL` to your deployed backend URL.
- **Backend (Render / Railway / Docker)**: Use `render.yaml`, `backend/Dockerfile`, or `backend/Procfile` with Gunicorn + UvicornWorker and attach a persistent disk for SQLite, `generated_music/`, `chroma_db/`, and `faiss_index/`. Set `CORS_ORIGINS` to include your Vercel domain.
git
