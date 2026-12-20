"""Progress analytics endpoints.

In production these numbers come from Snowflake (see
``analytics/sql/projections.sql`` and ``analytics/jobs/sync_snowflake.py``).
Until that pipeline is connected, the endpoint serves typed demo fixtures that
mirror the frontend's offline fallback payloads one-for-one.
"""

from __future__ import annotations

from typing import Annotated, Final

from fastapi import APIRouter, Query

from app.schemas.lift import AnalyticsSummary, ExerciseType, TrendPoint, WeeklyDay, Weekday

router = APIRouter(prefix="/analytics", tags=["analytics"])

WEEKDAYS: Final[tuple[Weekday, ...]] = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _week(*done_days: Weekday) -> list[WeeklyDay]:
    """Build a Mon-Sun activity list with the given days marked as done."""
    done = set(done_days)
    return [WeeklyDay(day=day, done=day in done) for day in WEEKDAYS]


def _trend(*rows: tuple[str, float, float]) -> list[TrendPoint]:
    """Build trend points from ``(week_label, weight_kg, form_score_pct)`` tuples."""
    return [
        TrendPoint(week_label=label, weight_kg=weight, form_score_pct=score)
        for label, weight, score in rows
    ]


_ANALYTICS: Final[dict[ExerciseType, AnalyticsSummary]] = {
    "deadlift": AnalyticsSummary(
        form_score_pct=88.0,
        form_score_delta_pct=3.5,
        peak_weight_kg=120.0,
        monthly_weight_delta_kg=7.5,
        weekly_consistency_done=4,
        weekly_consistency_total=5,
        weekly_days=_week("Mon", "Wed", "Fri", "Sat"),
        trend_points=_trend(
            ("W1", 112.5, 79.0),
            ("W2", 112.5, 80.5),
            ("W3", 115.0, 82.0),
            ("W4", 117.5, 83.0),
            ("W5", 117.5, 85.5),
            ("W6", 120.0, 86.0),
            ("W7", 120.0, 87.0),
            ("W8", 120.0, 88.0),
        ),
        projected_next_month_kg=127.5,
    ),
    "back_squat": AnalyticsSummary(
        form_score_pct=91.0,
        form_score_delta_pct=2.4,
        peak_weight_kg=140.0,
        monthly_weight_delta_kg=5.0,
        weekly_consistency_done=5,
        weekly_consistency_total=5,
        weekly_days=_week("Mon", "Wed", "Thu", "Fri", "Sat"),
        trend_points=_trend(
            ("W1", 132.5, 86.0),
            ("W2", 135.0, 87.0),
            ("W3", 135.0, 88.0),
            ("W4", 137.5, 88.5),
            ("W5", 137.5, 89.5),
            ("W6", 140.0, 90.0),
            ("W7", 140.0, 90.5),
            ("W8", 140.0, 91.0),
        ),
        projected_next_month_kg=145.0,
    ),
    "bench_press": AnalyticsSummary(
        form_score_pct=84.5,
        form_score_delta_pct=-1.0,
        peak_weight_kg=85.0,
        monthly_weight_delta_kg=2.5,
        weekly_consistency_done=3,
        weekly_consistency_total=5,
        weekly_days=_week("Mon", "Thu", "Fri"),
        trend_points=_trend(
            ("W1", 82.5, 86.0),
            ("W2", 82.5, 85.5),
            ("W3", 85.0, 86.5),
            ("W4", 85.0, 85.0),
            ("W5", 82.5, 84.0),
            ("W6", 85.0, 85.0),
            ("W7", 85.0, 84.5),
            ("W8", 85.0, 84.5),
        ),
        projected_next_month_kg=87.5,
    ),
}


@router.get("/summary", response_model=AnalyticsSummary)
def get_analytics_summary(
    exercise: Annotated[ExerciseType, Query(description="Exercise to summarise")] = "deadlift",
) -> AnalyticsSummary:
    """Return weekly Mon-Sun consistency, dual Strength vs Form trend and projection."""
    return _ANALYTICS[exercise]
