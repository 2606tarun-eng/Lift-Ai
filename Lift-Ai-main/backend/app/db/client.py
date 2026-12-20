"""Supabase persistence over PostgREST (httpx).

Uses the REST API directly rather than the Supabase SDK so both the new
`sb_secret_` / `sb_publishable_` keys and legacy anon/service_role keys work.
All functions are no-ops (``None`` / ``[]``) when Supabase is unconfigured, so
the demo keeps running without cloud credentials.

Tables: ``backend/app/db/migrations/001_init.sql`` (domain model) and
``backend/app/db/migrations/002_analysis_logs.sql`` (lightweight demo logs).
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

import httpx

from app.config import get_settings
from app.schemas.lift import AnalysisResult

logger = logging.getLogger(__name__)


def _credentials() -> tuple[str, str]:
    """Return (base_url, api_key) or empty strings when not configured."""
    settings = get_settings()
    return (
        settings.supabase_url.rstrip("/"),
        settings.supabase_service_role_key or settings.supabase_anon_key,
    )


def supabase_is_configured() -> bool:
    """True when a Supabase URL and at least one key are present in the env."""
    url, key = _credentials()
    return bool(url and key)


def _headers(key: str, *, return_representation: bool = False) -> dict[str, str]:
    """New Supabase keys work as plain bearer/apikey headers on PostgREST."""
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if return_representation:
        headers["Prefer"] = "return=representation"
    return headers


def persist_analysis_result(user_id: str, result: AnalysisResult) -> str | None:
    """Insert one row into ``public.analysis_logs`` and return its id.

    Stores a compact summary (score, reps, fault codes, insights, counts), not
    every pose landmark, so a free 500 MB project can log many sessions.
    Returns ``None`` on any error - logging must never break an analysis.
    """
    url, key = _credentials()
    if not url or not key:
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
        response = httpx.post(
            f"{url}/rest/v1/analysis_logs",
            headers=_headers(key, return_representation=True),
            json=row,
            timeout=10.0,
        )
        response.raise_for_status()
        rows = response.json()
        return str(rows[0].get("id")) if rows else None
    except Exception:
        logger.exception("Could not persist analysis result for job %s", result.job_id)
        return None


def recent_analysis_logs(user_id: str = "demo-user", limit: int = 20) -> list[dict[str, Any]]:
    """Return the most recent analysis logs for a user (empty when unconfigured)."""
    url, key = _credentials()
    if not url or not key:
        return []
    try:
        response = httpx.get(
            f"{url}/rest/v1/analysis_logs",
            headers=_headers(key),
            params={
                "user_id": f"eq.{user_id or 'demo-user'}",
                "select": "*",
                "order": "created_at.desc",
                "limit": str(limit),
            },
            timeout=10.0,
        )
        response.raise_for_status()
        rows = response.json()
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
