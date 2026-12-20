"""Read-only access to analysis logs stored in Supabase's free Postgres tier."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Query

from app.db.client import recent_analysis_logs, to_log_dict

router = APIRouter(prefix="/logs", tags=["logs"])


@router.get("", response_model=list[dict[str, Any]])
def list_analysis_logs(
    user_id: Annotated[str, Query(description="Demo user id stored with each analysis")] = "demo-user",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> list[dict[str, Any]]:
    """Return recent analysis logs.

    Returns an empty list when Supabase is not configured, so the frontend and
    the demo flow never depend on cloud credentials.
    """
    return [to_log_dict(row) for row in recent_analysis_logs(user_id, limit)]
