"""Unit tests for trunk angle, rep segmentation and the rounded-back rule."""

from __future__ import annotations

import math

from app.cv.biomechanics import (
    ROUNDED_BACK_TRUNK_P90_DEG,
    BiomechanicsAnalyzer,
    is_rounded_back,
    median_filter,
    segment_reps,
    trunk_angle_deg,
)
from app.cv.pose_tracker import PoseDetection


def _pose(t: float, trunk_deg: float) -> PoseDetection:
    """Side-on skeleton whose mid-hip -> mid-shoulder vector is ``trunk_deg`` from upright."""
    hip = (0.5, 0.5)
    r = 0.25
    shoulder = (hip[0] + r * math.sin(math.radians(trunk_deg)), hip[1] - r * math.cos(math.radians(trunk_deg)))
    lm = {
        "left_shoulder": (*shoulder, 0.0),
        "right_shoulder": (*shoulder, 0.0),
        "left_hip": (*hip, 0.0),
        "right_hip": (*hip, 0.0),
        "left_knee": (0.55, 0.7, 0.0),
        "right_knee": (0.55, 0.7, 0.0),
    }
    return PoseDetection(timestamp_sec=t, landmarks=lm, confidence=0.9)


def _rep_series(peak: float) -> list[float]:
    """bent -> upright -> bent, like one MyDeadlift clip."""
    down = [peak - (peak - 2) * i / 10 for i in range(11)]
    return down + down[::-1][1:]


def test_trunk_angle_upright_and_horizontal_and_dropped() -> None:
    upright, flat, dropped = (trunk_angle_deg(_pose(0, a).landmarks) for a in (0, 90, 97))
    assert upright is not None and flat is not None and dropped is not None
    assert math.isclose(upright, 0, abs_tol=1e-6)
    assert math.isclose(flat, 90, abs_tol=1e-6)
    assert dropped > 90


def test_median_filter_removes_single_frame_glitch() -> None:
    assert median_filter([10, 10, 150, 10, 10])[2] == 10


def test_segments_one_rep_for_bent_upright_bent() -> None:
    windows = segment_reps(median_filter(_rep_series(80)))
    assert len(windows) == 1
    assert windows[0].start == 0


def test_segments_two_reps_and_rejects_flat_series() -> None:
    series = _rep_series(80) + _rep_series(80)[1:]
    assert len(segment_reps(median_filter(series))) == 2
    assert segment_reps([40.0] * 30) == []


def test_rule_flags_high_trunk_pitch_only() -> None:
    assert is_rounded_back(_rep_series(95))[0] is True
    assert is_rounded_back(_rep_series(70))[0] is False
    assert ROUNDED_BACK_TRUNK_P90_DEG > 80


def test_analyzer_reports_verdicts_fault_and_score() -> None:
    clean = BiomechanicsAnalyzer().analyze(_pose(i / 15, a) for i, a in enumerate(_rep_series(70)))
    assert (clean.rep_count, clean.form_score_pct, clean.errors) == (1, 100.0, [])
    bad = BiomechanicsAnalyzer().analyze(_pose(i / 15, a) for i, a in enumerate(_rep_series(95)))
    assert bad.rep_count == 1 and bad.form_score_pct == 0.0
    assert [e.fault_code for e in bad.errors] == ["lumbar_rounding"]
    assert any(f.status == "error" for f in bad.frames)
