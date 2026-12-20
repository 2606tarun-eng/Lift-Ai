"""Optional Supabase persistence for LiftGuard AI.

All functions are no-ops (``None`` / ``[]``) when Supabase is unconfigured, so
the app keeps working in pure demo mode. The free Supabase plan gives a real
Postgres database, Auth and Storage, which is where analysis logs live.

Tables: ``backend/app/db/migrations/001_init.sql`` (domain model) and
``backend/app/db/migrations/002_analysis_logs.sql`` (lightweight demo logs).
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from functools import lru_cache
from typing import Any

from app.config import get_settings
from app.schemas.lift import AnalysisResult

logger = logging.getLogger(__name__)

try:  # The supabase SDK is optional for local demo mode.
    from supabase import create_client as _supabase_create_client
except Exception:  # pragma: no cover - import guard
    _supabase_create_client = None  # type: ignore[assignment]


def supabase_is_configured() -> bool:
    """True when SUPABASE_URL and at least one key are present in the env."""
    return get_settings().supabase_configured


@lru_cache(maxsize=1)
def get_supabase_client() -> Any | None:
    """Return a cached service-role Supabase client, or ``None`` when unavailable.

    The service-role key is preferred for server-side writes; the anon key is
    only a fallback for read-only setups. Never expose the service-role key to
    the browser - the frontend uses ``NEXT_PUBLIC_SUPABASE_ANON_KEY`` instead.
    """
    settings = get_settings()
    key = settings.supabase_service_role_key or settings.supabase_anon_key
    if not settings.supabase_url or not key:
        return None
    if _supabase_create_client is None:
        logger.warning("supabase SDK is not installed; skipping client initialisation.")
        return None
    try:
        return _supabase_create_client(settings.supabase_url, key)
    except Exception:  # pragma: no cover - network / credential guard
        logger.exception("Could not initialise the Supabase client.")
        return None


def persist_analysis_result(user_id: str, result: AnalysisResult) -> str | None:
    """Insert one row into ``public.analysis_logs`` and return its id.

    Stores a compact summary (score, reps, fault codes, insights, frame/error
    counts), not every pose landmark, so a free 500 MB project can log many
    sessions. Returns ``None`` when Supabase is not configured or the insert
    fails - logging must never break an analysis.
    """
    client = get_supabase_client()
    if client is None:
        return None
    row: dict[str, Any] = {
        "user_id": user_id or "demo-user",
        "job_id": result.job_id,
        "exercise": result.exercise,
        "form_score_pct": result.form_score_pct,
        "peak_weight_kg": result.peak_weight_kg,
        "rep_count": result.rep_count,
        "target_reps": result.target_reps,
        "frame_count": len(result.frames),
        "error_count": len(result.errors),
        "fault_codes": [error.fault_code for error in result.errors],
        "video_url": result.video_url,
        "insights": list(result.insights),
    }
    try:
        response = client.table("analysis_logs").insert(row).execute()
        rows = getattr(response, "data", None) or []
        return str(rows[0].get("id")) if rows else None
    except Exception:
        logger.exception("Could not persist analysis result for job %s", result.job_id)
        return None


def recent_analysis_logs(user_id: str = "demo-user", limit: int = 20) -> list[dict[str, Any]]:
    """Return the most recent analysis logs for a user (empty when unconfigured)."""
    client = get_supabase_client()
    if client is None:
        return []
    try:
        response = (
            client.table("analysis_logs")
            .select("*")
            .eq("user_id", user_id or "demo-user")
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
        )
        rows = getattr(response, "data", None) or []
        return [dict(row) for row in rows]
    except Exception:
        logger.exception("Could not read analysis logs for user %s", user_id)
        return []


def to_log_dict(row: Mapping[str, Any]) -> dict[str, Any]:
    """Normalise a Supabase row for JSON responses (datetimes to strings)."""
    return {
        key: (value.isoformat() if hasattr(value, "isoformat") else value)
        for key, value in row.items()
    }
