import uvicorn

from app.config import get_settings
from app.main import app  # noqa: F401  (Gunicorn entrypoint: main:app)

if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.app_env == "development",
    )
