import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import Base, engine
from app.migrations import run_migrations
from app.routes import router
from app.admin_routes import router as admin_router


def _should_run_schema_setup() -> bool:
    """避免 Vercel 冷启动时反复检查和迁移已经存在的 Neon 数据库。"""
    override = os.getenv("RUN_DB_MIGRATIONS")
    if override is not None:
        return override.strip().lower() in {"1", "true", "yes", "on"}
    return not bool(os.getenv("VERCEL"))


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
app.include_router(admin_router)


@app.get("/health")
def health():
    return {"status": "ok"}


# 单产物部署：若前端已构建（frontend/dist 存在），由 FastAPI 一并托管页面
_dist_dir = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _dist_dir.is_dir():
    app.mount("/", StaticFiles(directory=_dist_dir, html=True), name="frontend")
