"""Typed application settings loaded from environment variables / .env files.

All secrets are optional so the API (and every test) boots without cloud
credentials. Feature flags ``DEMO_MODE`` and ``ENABLE_CV_PROCESSING`` decide
whether uploads are answered with deterministic mock payloads or sent through
the real MediaPipe/OpenCV pipeline.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    """Runtime configuration for the LiftGuard AI API."""

    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # -- Application ----------------------------------------------------------
    app_name: str = "LiftGuard AI API"
    app_version: str = "0.1.0"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"

    # -- CORS -----------------------------------------------------------------
    # Comma-separated list of browser origins allowed to call the API, or "*".
    frontend_origins: str = "http://localhost:3000,http://localhost:3001"

    # -- Feature flags --------------------------------------------------------
    demo_mode: bool = True
    # TODO(prod): flip to true once the CV pipeline is calibrated and a worker
    # queue + object storage bucket are wired up.
    enable_cv_processing: bool = False

    # -- Uploads --------------------------------------------------------------
    max_upload_mb: int = 200
    upload_dir: Path = BACKEND_DIR / "tmp" / "uploads"

    # -- Gemini coaching layer (optional; template text is used when no key) ---
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    # Leave empty to call Google directly (AIza... key). Set to an OpenAI-compatible
    # gateway such as https://api.aicredits.in/v1 to use a reseller key instead.
    gemini_base_url: str = ""

    # -- Supabase (server-side, optional) -------------------------------------
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_db_url: str = ""

    # -- Snowflake (used by analytics/jobs/sync_snowflake.py) -----------------
    snowflake_account: str = ""
    snowflake_user: str = ""
    snowflake_password: str = ""
    snowflake_role: str = ""
    snowflake_warehouse: str = ""
    snowflake_database: str = "LIFTGUARD"
    snowflake_schema: str = "ANALYTICS"

    @property
    def cors_origins(self) -> list[str]:
        """Parsed list of allowed CORS origins (empty entries removed)."""
        return [origin.strip() for origin in self.frontend_origins.split(",") if origin.strip()]

    @property
    def allow_any_origin(self) -> bool:
        """True when ``FRONTEND_ORIGINS`` contains a wildcard."""
        return "*" in self.cors_origins

    @property
    def max_upload_bytes(self) -> int:
        """Upload size ceiling in bytes."""
        return self.max_upload_mb * 1024 * 1024

    @property
    def supabase_configured(self) -> bool:
        """True when a URL and at least one key are present."""
        return bool(self.supabase_url and (self.supabase_service_role_key or self.supabase_anon_key))


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide cached :class:`Settings` instance."""
    return Settings()
