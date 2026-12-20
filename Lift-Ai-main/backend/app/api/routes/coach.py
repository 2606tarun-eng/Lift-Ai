"""Smart Accessory Coach: maps biomechanical fault codes to corrective drills."""

from __future__ import annotations

import logging
import os
import re
from collections.abc import Callable
from typing import Final

import httpx
from fastapi import APIRouter

from app.config import get_settings

from app.schemas.lift import (
    AccessoryDrill,
    CoachExplainRequest,
    CoachExplainResponse,
    CoachRecommendationRequest,
    CoachRecommendationResponse,
    FaultCode,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/coach", tags=["coach"])

FAULT_LABELS: Final[dict[FaultCode, str]] = {
    "lumbar_rounding": "Lumbar Rounding",
    "weak_slack_pull": "Weak Slack Pull",
    "early_hip_rise": "Early Hip Rise",
    "lockout_stall": "Lockout Stall",
}

# Ordered from the floor to lockout so multi-fault plans read like a session.
FAULT_SEQUENCE: Final[tuple[FaultCode, ...]] = (
    "weak_slack_pull",
    "lumbar_rounding",
    "early_hip_rise",
    "lockout_stall",
)

DRILL_CATALOG: Final[dict[FaultCode, AccessoryDrill]] = {
    "weak_slack_pull": AccessoryDrill(
        name="Slack Pull Drills",
        sets_reps="4x4",
        target_weakness=FAULT_LABELS["weak_slack_pull"],
        rationale=(
            "Take 3-5 seconds to pull the slack out of the bar before the plates break "
            "the floor. Teaches lat and triceps tension so the bar never drifts forward "
            "at liftoff."
        ),
    ),
    "lumbar_rounding": AccessoryDrill(
        name="Back Extensions",
        sets_reps="3x12",
        target_weakness=FAULT_LABELS["lumbar_rounding"],
        rationale=(
            "Build lumbar erector and glute endurance so the trunk holds its neutral "
            "angle once the bar breaks the floor. Squeeze the glutes at the top instead "
            "of arching."
        ),
    ),
    "early_hip_rise": AccessoryDrill(
        name="Romanian Deadlifts",
        sets_reps="3x8",
        target_weakness=FAULT_LABELS["early_hip_rise"],
        rationale=(
            "Eccentric hamstring and glute control keeps the chest and hips rising "
            "together. Pause for one second at mid-shin to reinforce a patient first pull."
        ),
    ),
    "lockout_stall": AccessoryDrill(
        name="Rack Pulls",
        sets_reps="4x5",
        target_weakness=FAULT_LABELS["lockout_stall"],
        rationale=(
            "Overload the top half of the pull from just below the knee to build glute "
            "drive and upper-back strength through the final hip extension."
        ),
    ),
}


@router.post("/recommendations", response_model=CoachRecommendationResponse)
def recommend_accessories(payload: CoachRecommendationRequest) -> CoachRecommendationResponse:
    """Return de-duplicated drills for the supplied fault codes, in pull order."""
    requested = set(payload.fault_codes)
    drills = [DRILL_CATALOG[code] for code in FAULT_SEQUENCE if code in requested]
    return CoachRecommendationResponse(exercise=payload.exercise, drills=drills)


_COACH_SYSTEM: Final[str] = (
    "You are a concise, encouraging strength coach inside a deadlift form-check app. "
    "You are given MEASURED results from a pose-tracking pipeline. Explain them in plain "
    "language in 3-4 short sentences: what was found, why it matters, and one or two "
    "concrete cues or drills. Use only the numbers provided; never invent measurements. "
    "The tool estimates trunk angle from one side-on camera, so it is a form coach, not a "
    "medical or injury-diagnosis tool. Do not give medical advice."
)


def _template_summary(payload: CoachExplainRequest) -> str:
    """Deterministic coaching text used when no Claude API key is configured."""
    if payload.rep_count == 0:
        return (
            "No complete rep was detected. Film side-on with your whole body in frame, "
            "and include the pull from the floor to lockout."
        )
    if "lumbar_rounding" in payload.fault_codes:
        return (
            f"Your torso pitched forward further than the normal range on {payload.rep_count} "
            f"detected rep(s), which our tracker reads as a rounded back (form score "
            f"{payload.form_score_pct:.0f}%). Before the bar leaves the floor, brace your core "
            "and pull your chest up. Back extensions and Romanian deadlifts will build the "
            "strength to hold that position."
        )
    return (
        f"No rounded-back pattern was detected across {payload.rep_count} rep(s) "
        f"(form score {payload.form_score_pct:.0f}%). Keep the same setup and bracing on the "
        "next set."
    )


def _measured_text(payload: CoachExplainRequest) -> str:
    return (
        f"Exercise: {payload.exercise}\n"
        f"Form score: {payload.form_score_pct:.0f}%\n"
        f"Reps detected: {payload.rep_count}\n"
        f"Fault codes: {', '.join(payload.fault_codes) or 'none'}\n"
        "Findings:\n" + "\n".join(f"- {line}" for line in payload.insights)
    )


def _call_claude(api_key: str, model: str, measured: str) -> str:
    response = httpx.post(
        "https://api.anthropic.com/v1/messages",
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        json={
            "model": model,
            "max_tokens": 350,
            "system": _COACH_SYSTEM,
            "messages": [{"role": "user", "content": measured}],
        },
        timeout=20.0,
    )
    response.raise_for_status()
    return "".join(
        block.get("text", "")
        for block in response.json().get("content", [])
        if block.get("type") == "text"
    ).strip()


def _call_gemini(api_key: str, model: str, measured: str) -> str:
    response = httpx.post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        headers={"x-goog-api-key": api_key, "content-type": "application/json"},
        json={
            "systemInstruction": {"parts": [{"text": _COACH_SYSTEM}]},
            "contents": [{"role": "user", "parts": [{"text": measured}]}],
            "generationConfig": {"maxOutputTokens": 350},
        },
        timeout=20.0,
    )
    response.raise_for_status()
    candidates = response.json().get("candidates", [])
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    return "".join(part.get("text", "") for part in parts).strip()


def _call_cortex(measured: str) -> str:
    """Coaching via Snowflake Cortex AI (sponsor service, free-trial credits).

    Only measured results are sent to the model - never personal data or the
    video itself. Requires SNOWFLAKE_ACCOUNT / USER / PASSWORD (and optionally
    WAREHOUSE / ROLE); the model is configurable with SNOWFLAKE_CORTEX_MODEL.
    """
    settings = get_settings()
    model = os.getenv("SNOWFLAKE_CORTEX_MODEL", "mistral-large2")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", model):
        raise ValueError("Invalid SNOWFLAKE_CORTEX_MODEL")
    prompt = f"{_COACH_SYSTEM}\n\nMEASURED RESULTS:\n{measured}\n\nCoaching text (3-4 short sentences):"

    from snowflake.connector import connect

    connection = connect(
        account=settings.snowflake_account,
        user=settings.snowflake_user,
        password=settings.snowflake_password,
        role=settings.snowflake_role or None,
        warehouse=settings.snowflake_warehouse or None,
        database=settings.snowflake_database,
        schema=settings.snowflake_schema,
        application="liftguard_ai_coach",
    )
    try:
        cursor = connection.cursor()
        cursor.execute(
            f"SELECT SNOWFLAKE.CORTEX.COMPLETE('{model}', ?)",
            (prompt,),
        )
        row = cursor.fetchone()
        return str(row[0]).strip() if row and row[0] else ""
    finally:
        connection.close()


@router.post("/explain", response_model=CoachExplainResponse)
def explain_results(payload: CoachExplainRequest) -> CoachExplainResponse:
    """Turn measured results into coaching text (Cortex, Claude, Gemini, template)."""
    settings = get_settings()
    measured = _measured_text(payload)
    attempts: list[tuple[str, Callable[[], str]]] = []
    if settings.snowflake_account and settings.snowflake_user and settings.snowflake_password:
        attempts.append(("snowflake_cortex", lambda: _call_cortex(measured)))
    if settings.anthropic_api_key:
        attempts.append(
            (
                "claude",
                lambda: _call_claude(settings.anthropic_api_key, settings.anthropic_model, measured),
            )
        )
    if settings.gemini_api_key:
        attempts.append(
            (
                "gemini",
                lambda: _call_gemini(settings.gemini_api_key, settings.gemini_model, measured),
            )
        )
    for source, generate in attempts:
        try:
            text = generate()
            if text:
                return CoachExplainResponse(summary=text, source=source)  # type: ignore[arg-type]
        except Exception:  # noqa: BLE001 - coaching text must never break the analysis flow
            logger.exception("%s coaching call failed", source)
    return CoachExplainResponse(summary=_template_summary(payload), source="template")
