# 🎵 CADENCE – AI Music Generator

### Create Music. Express Emotions. Experience AI.

**CADENCE** is an AI-powered music generation platform that transforms creative ideas into music. Users can customize their music by selecting mood, genre, tempo (BPM), instruments, and emotions, then generate, listen to, and download their tracks through an interactive music studio.

---

## 📌 Problem Statement

People may want instrumental music that matches their specific mood, genre, and tempo, but finding a suitable track can take time.

CADENCE addresses this problem by providing an AI-powered platform that simplifies music creation through customizable inputs and automated music generation.

## 💡 Our Solution

Our solution is an AI-powered music generation platform that allows users to create personalized music without requiring professional music production skills.

Users can sign up or log in using Firebase Authentication and access their personal music studio. They can select their preferred mood, genre, and tempo, and optionally enter a text prompt. The AI music-generation model, MusicGen, processes the inputs and generates an audio track.

Users can then listen to, download, and access their generated music through the application.
## ✨ Key Features

- **AI Music Generation:** Generate music based on user-selected inputs.
- **Mood Selection:** Create music according to different moods and emotions.
- **Genre Customization:** Select preferred music genres.
- **Tempo Control:** Customize music speed using BPM.
- **Instrument Selection:** Choose instruments for music generation.
- **AI Prompt Processing:** Use Groq to process and enhance user prompts.
- **Music History:** Access previously generated tracks.
- **Audio Playback:** Listen to generated music within the platform.
- **Download Functionality:** Download generated audio files.
- **Interactive Music Studio:** Manage and explore generated music.

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React.js, JavaScript, HTML, CSS |
| Backend | Python, FastAPI |
| AI Integration | Groq LLM |
| Audio Processing | Python audio utilities |
| Embeddings | Embedding models and services |
| Database | Database integration |
| Deployment | Render, Vercel |
| Containerization | Docker |
| Web Server | Nginx |
| Version Control | Git, GitHub |

## 🏗️ Project Architecture

CADENCE follows a frontend-backend architecture.

1. **Frontend Layer:** React provides the user interface and collects music preferences.
2. **API Layer:** Backend routes receive requests from the frontend.
3. **AI Processing Layer:** Groq processes prompts, while the audio-generation service handles music generation.
4. **Recommendation Layer:** Embedding and recommendation services support personalized music recommendations.
5. **Data Layer:** Database modules manage application data and models.
6. **Output Layer:** Generated music is made available for playback and download.

## 📂 Project Structure

```text
AI-MUSIC-GENERATOR/
│
├── backend/                         # Backend application
│   │
│   ├── app/
│   │   ├── database/
│   │   │   ├── db.py                # Database connection
│   │   │   └── models.py            # Data models
│   │   │
│   │   ├── routes/
│   │   │   ├── music.py             # Music generation API routes
│   │   │   ├── recommendations.py   # Recommendation API routes
│   │   │   └── history.py           # Music history API routes
│   │   │
│   │   ├── services/
│   │   │   ├── groq_service.py      # Groq AI integration
│   │   │   ├── audio_generation.py  # Audio generation logic
│   │   │   ├── embedding_service.py # Embedding operations
│   │   │   └── recommendation_service.py
│   │   │
│   │   ├── utils/
│   │   │   └── audio_utils.py       # Audio helper functions
│   │   │
│   │   ├── config.py                # Application configuration
│   │   └── main.py                  # Main backend application
│   │
│   ├── generated_music/             # Generated audio storage
│   ├── main.py                      # Backend startup entry point
│   ├── requirements.txt             # Python dependencies
│   ├── Procfile                     # Deployment startup command
│   ├── Dockerfile                   # Backend Docker configuration
│   └── .env.example                 # Backend environment variables
│
├── frontend/                        # Frontend application
│   │
│   ├── src/
│   │   ├── components/              # Reusable UI components
│   │   ├── constants/               # Shared constants
│   │   ├── hooks/                   # Custom React hooks
│   │   ├── pages/                   # Application pages
│   │   ├── services/                # API communication
│   │   ├── App.jsx                  # Main React component
│   │   └── main.jsx                 # Frontend entry point
│   │
│   ├── package.json                 # Frontend dependencies
│   ├── vite.config.js               # Vite configuration
│   ├── vercel.json                  # Vercel deployment settings
│   └── .env.example                 # Frontend environment variables
│
├── render.yaml                      # Render deployment configuration
├── .gitignore                       # Git ignored files
└── README.md                        # Project documentation
```

### 📖 Folder Responsibilities

| Folder/File | Purpose |
|---|---|
| `database/` | Manages database connections and data models. |
| `routes/` | Defines API endpoints for music, recommendations, and history. |
| `services/` | Contains AI integration, audio generation, embeddings, and recommendation logic. |
| `utils/` | Provides reusable audio-processing functions. |
| `components/` | Contains reusable frontend UI elements. |
| `pages/` | Organizes different application pages. |
| `hooks/` | Contains reusable React hooks. |
| `services/` (frontend) | Handles communication with backend APIs. |
| `generated_music/` | Stores generated music files. |

## 🔄 Application Workflow

1. User signs in and accesses the music studio.
2. User selects mood, genre, BPM, instruments, and emotions.
3. Frontend collects the selected preferences.
4. Backend receives the music-generation request.
5. Input parameters are validated.
6. Groq processes the prompt where required.
7. The audio-generation service communicates with the music-generation system.
8. Generated audio is returned to the application.
9. User can listen to and download the generated music.
10. Music history and recommendation features help users explore their music.

## ⚙️ Installation and Setup

### Prerequisites

- Python
- Node.js and npm
- Git
- Required API credentials

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR-USERNAME/AI-Music-Generation.git
cd AI-Music-Generation
```

### 2. Backend Setup

```bash
cd backend
pip install -r requirements.txt
```

Configure the required environment variables using the provided `.env.example` file.

Start the backend using the startup command configured in your application.

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed by Vite in your browser.

## 🚀 Deployment

The project includes deployment configuration for:

- **Render:** Backend deployment using `render.yaml` and Docker configuration.
- **Vercel:** Frontend deployment using `vercel.json`.
- **Nginx:** Web server and reverse-proxy configuration.

## 🎯 Target Users

- Music enthusiasts
- Beginner musicians
- Content creators
- Video creators
- People interested in AI-powered music creation

## 🔮 Future Enhancements

- Improved music-generation quality.
- Additional genres and instruments.
- More advanced music customization.
- Enhanced recommendation capabilities.
- Improved system performance and scalability.

