"""Shared Pydantic v2 contracts for LiftGuard AI.

Keep this module strictly aligned with ``frontend/src/types/index.ts``.
Field names are snake_case on the wire; the TypeScript types mirror them
verbatim so payloads can be exchanged without translation layers.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ExerciseType = Literal["deadlift", "back_squat", "bench_press"]
LiftPhase = Literal["setup", "slack_pull", "drive", "lockout"]
DemoCase = Literal["good_lift", "lumbar_rounding", "early_hip_rise"]
FaultCode = Literal["lumbar_rounding", "weak_slack_pull", "early_hip_rise", "lockout_stall"]
FrameStatus = Literal["good", "warning", "error"]
JobStatus = Literal["queued", "processing", "completed", "failed"]
Weekday = Literal["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

LandmarkTuple = tuple[float, float, float]
LandmarkMap = dict[str, LandmarkTuple]


class LiftModel(BaseModel):
    """Base model: unknown fields are rejected so contract drift fails loudly."""

    model_config = ConfigDict(extra="forbid")


class PoseFrame(LiftModel):
    """One sampled pose observation in the analysis timeline."""

    timestamp_sec: float = Field(ge=0)
    phase: LiftPhase
    spine_angle_deg: float = Field(ge=0, le=180)
    hip_angle_deg: float = Field(ge=0, le=180)
    bar_path_offset_m: float
    status: FrameStatus
    landmarks: LandmarkMap


class ErrorSnapshot(LiftModel):
    """Auto-paused mistake frame paired with its ideal baseline overlay."""

    timestamp_sec: float = Field(ge=0)
    fault_code: FaultCode
    label: str
    spine_angle_deg: float = Field(ge=0, le=180)
    frame_url: str
    ideal_frame_url: str


class AnalysisResult(LiftModel):
    """Complete analysis payload returned by upload polling and demo mode."""

    job_id: str
    exercise: ExerciseType
    form_score_pct: float = Field(ge=0, le=100)
    peak_weight_kg: float = Field(ge=0)
    rep_count: int = Field(ge=0)
    target_reps: int = Field(ge=1)
    video_url: str
    frames: list[PoseFrame]
    errors: list[ErrorSnapshot]
    insights: list[str]


class AccessoryDrill(LiftModel):
    """One corrective exercise prescribed by the Smart Accessory Coach."""

    name: str
    sets_reps: str
    target_weakness: str
    rationale: str


class WeeklyDay(LiftModel):
    """Mon-Sun activity flag used by the weekly consistency tracker."""

    day: Weekday
    done: bool


class TrendPoint(LiftModel):
    """One week of the dual Strength vs Form Score trend."""

    week_label: str
    weight_kg: float = Field(ge=0)
    form_score_pct: float = Field(ge=0, le=100)


class AnalyticsSummary(LiftModel):
    """Progress analytics payload backing the /progress route."""

    form_score_pct: float = Field(ge=0, le=100)
    form_score_delta_pct: float
    peak_weight_kg: float = Field(ge=0)
    monthly_weight_delta_kg: float
    weekly_consistency_done: int = Field(ge=0)
    weekly_consistency_total: int = Field(ge=1)
    weekly_days: list[WeeklyDay]
    trend_points: list[TrendPoint]
    projected_next_month_kg: float = Field(ge=0)


# -- Transport envelopes (mirrored in frontend/src/types/index.ts) -------------


class UploadAccepted(LiftModel):
    """Returned by POST /api/v1/analyze/upload."""

    job_id: str
    status: JobStatus


class JobStatusResponse(LiftModel):
    """Returned by GET /api/v1/analyze/{job_id}."""

    job_id: str
    status: JobStatus
    result: AnalysisResult | None = None
    error: str | None = None


class CoachRecommendationRequest(LiftModel):
    """Body for POST /api/v1/coach/recommendations."""

    exercise: ExerciseType = "deadlift"
    fault_codes: list[FaultCode] = Field(default_factory=list, max_length=8)


class CoachRecommendationResponse(LiftModel):
    """Response for POST /api/v1/coach/recommendations."""

    exercise: ExerciseType
    drills: list[AccessoryDrill]


class CoachExplainRequest(LiftModel):
    """Body for POST /api/v1/coach/explain (measured results in, coaching text out)."""

    exercise: ExerciseType = "deadlift"
    form_score_pct: float = Field(ge=0, le=100)
    rep_count: int = Field(ge=0)
    fault_codes: list[FaultCode] = Field(default_factory=list, max_length=8)
    insights: list[str] = Field(default_factory=list, max_length=12)


class CoachExplainResponse(LiftModel):
    """Plain-language coaching summary; ``source`` says whether Gemini or a template wrote it."""

    summary: str
<<<<<<< HEAD
    source: Literal["snowflake_cortex", "claude", "gemini", "template"]
=======
    source: Literal["gemini", "template"]
>>>>>>> 54fc4c1 (Switch coaching to Gemini via AICredits)


class HealthResponse(LiftModel):
    """Returned by GET /health."""

    status: Literal["ok"]
    service: str
    version: str
    environment: str
    demo_mode: bool
    cv_processing_enabled: bool
