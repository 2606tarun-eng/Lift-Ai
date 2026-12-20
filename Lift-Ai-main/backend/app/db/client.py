"""Optional server-side Supabase helpers.

Credentials come from environment variables (see ``.env.example``). Nothing in
this module raises at import time when Supabase is unconfigured or the SDK is
missing: callers receive ``None`` / ``False`` and the API keeps serving demo
payloads.
"""

from __future__ import annotations

import logging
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

    The service-role key is preferred for server writes; the anon key is only
    a fallback for read-only setups. Never expose the service-role key to the
    browser - the frontend uses ``NEXT_PUBLIC_SUPABASE_ANON_KEY`` instead.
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
    """Persist a completed analysis to Supabase and return the session id.

    Returns ``None`` when Supabase is not configured (demo mode never calls
    this). Table shapes live in ``app/db/migrations/001_init.sql``.

    TODO(prod): insert one ``lift_sessions`` row, bulk-insert ``rep_metrics``
    from ``result.frames`` and ``error_snapshots`` from ``result.errors`` inside
    a single transaction, then return the new ``lift_sessions.id``. Store the
    uploaded clip in a Supabase Storage bucket and save its public URL on the
    session row.
    """
    client = get_supabase_client()
    if client is None:
        return None
    logger.info(
        "Supabase persistence requested (user=%s, job=%s, exercise=%s)",
        user_id,
        result.job_id,
        result.exercise,
    )
    return None
