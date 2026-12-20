"""FastAPI application entry point for LiftGuard AI."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.routes import analytics, analyze, coach, logs
from app.config import Settings, get_settings
from app.schemas.lift import HealthResponse

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Log effective (non-secret) configuration at startup and shutdown."""
    settings = get_settings()
    logger.info(
        "LiftGuard AI API starting (env=%s, demo_mode=%s, cv_processing=%s, upload_dir=%s)",
        settings.app_env,
        settings.demo_mode,
        settings.enable_cv_processing,
        settings.upload_dir,
    )
    yield
    logger.info("LiftGuard AI API stopped.")


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create the FastAPI app from resolved settings (kept separate for tests)."""
    resolved = settings or get_settings()
    app = FastAPI(
        title=resolved.app_name,
        version=resolved.app_version,
        description="AI weightlifting form & strength analysis API.",
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    origins = resolved.cors_origins
    # Browsers reject wildcard origins combined with credentials, so only send
    # credentials when explicit origins are configured.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"] if resolved.allow_any_origin else origins,
        allow_credentials=not resolved.allow_any_origin,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        """Liveness probe used by Render, Docker and uptime checks."""
        return HealthResponse(
            status="ok",
            service=resolved.app_name,
            version=resolved.app_version,
            environment=resolved.app_env,
            demo_mode=resolved.demo_mode,
            cv_processing_enabled=resolved.enable_cv_processing,
        )

    app.include_router(analyze.router, prefix=resolved.api_v1_prefix)
    app.include_router(coach.router, prefix=resolved.api_v1_prefix)
    app.include_router(analytics.router, prefix=resolved.api_v1_prefix)
    app.include_router(logs.router, prefix=resolved.api_v1_prefix)

    # Serve processed uploads / snapshots read-only. Mounted last so it can
    # never shadow API routes. StaticFiles checks the directory eagerly, hence
    # the mkdir here (the path is gitignored and writable in Docker/Render).
    try:
        resolved.upload_dir.mkdir(parents=True, exist_ok=True)
        app.mount(
            "/media/uploads",
            StaticFiles(directory=str(resolved.upload_dir)),
            name="uploads",
        )
    except OSError:
        logger.warning(
            "Upload directory %s is not writable; /media/uploads is not mounted.",
            resolved.upload_dir,
        )

    return app


app = create_app()
