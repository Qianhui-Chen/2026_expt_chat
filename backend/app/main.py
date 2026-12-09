import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import Base, engine
from app.migrations import run_migrations
from app.routes import router


def _should_run_schema_setup() -> bool:
    """Allow operators to disable automatic schema setup when needed."""
    override = os.getenv("RUN_DB_MIGRATIONS")
    if override is not None:
        return override.strip().lower() in {"1", "true", "yes", "on"}
    return True


if _should_run_schema_setup():
    Base.metadata.create_all(bind=engine)
    run_migrations()

app = FastAPI(title="Anger Experiment API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)


@app.get("/health")
def health():
    return {"status": "ok"}
