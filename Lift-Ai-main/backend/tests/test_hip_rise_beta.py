"""Tests for the BETA early-hip-rise rule (synthetic skeletons; NOT a validation).

The rule is unvalidated on real data (no labelled hip-rise clips exist in
MyDeadlift), so these tests only check the logic: hips and bar rising together are not
flagged, hips shooting up first are, and the beta never touches the form score.
"""

from __future__ import annotations

import math

from app.cv.biomechanics import EARLY_HIP_RISE_RATIO, BiomechanicsAnalyzer
from app.cv.pose_tracker import PoseDetection

BAR_BOTTOM, BAR_TOP = 0.80, 0.50  # image y (grows downward): bar travel 0.30
HIP_BOTTOM = 0.60


def _pose(t: float, trunk_deg: float, hip_y: float, wrist_y: float | None) -> PoseDetection:
    r = 0.25
    shoulder = (0.5 + r * math.sin(math.radians(trunk_deg)), hip_y - r * math.cos(math.radians(trunk_deg)))
    lm = {
        "left_shoulder": (*shoulder, 0.0),
        "right_shoulder": (*shoulder, 0.0),
        "left_hip": (0.5, hip_y, 0.0),
        "right_hip": (0.5, hip_y, 0.0),
        "left_knee": (0.55, 0.78, 0.0),
        "right_knee": (0.55, 0.78, 0.0),
    }
    if wrist_y is not None:
        lm["left_wrist"] = (0.52, wrist_y, 0.0)
        lm["right_wrist"] = (0.52, wrist_y, 0.0)
    return PoseDetection(timestamp_sec=t, landmarks=lm, confidence=0.9)


def _lift(
    *, hip_gain: float, peak_trunk: float = 70.0, bar_travel: float = 0.30, with_wrist: bool = True
) -> list[PoseDetection]:
    """One bottom -> lockout -> bottom rep. ``hip_gain`` > 1 makes the hips rise ahead of the bar."""
    steps = 20
    poses: list[PoseDetection] = []
    index = 0
    for _ in range(3):  # settle at the bottom
        poses.append(_pose(index / 10, peak_trunk, HIP_BOTTOM, BAR_BOTTOM if with_wrist else None))
        index += 1
    for k in range(1, steps + 1):  # pull
        p = k / steps
        trunk = peak_trunk - (peak_trunk - 2.0) * p
        bar = BAR_BOTTOM - bar_travel * p
        hip = HIP_BOTTOM - 0.30 * min(1.0, p * hip_gain)
        poses.append(_pose(index / 10, trunk, hip, bar if with_wrist else None))
        index += 1
    for k in range(1, steps + 1):  # lower
        p = 1 - k / steps
        trunk = peak_trunk - (peak_trunk - 2.0) * p
        poses.append(
            _pose(index / 10, trunk, HIP_BOTTOM - 0.30 * p, BAR_BOTTOM - bar_travel * p if with_wrist else None)
        )
        index += 1
    return poses


def test_hips_and_bar_rising_together_is_clear() -> None:
    beta = BiomechanicsAnalyzer().analyze(_lift(hip_gain=1.0)).hip_rise_beta
    assert beta.status == "clear"
    assert beta.reps_assessed == 1 and beta.flagged_reps == []
    assert beta.worst_ratio is not None and beta.worst_ratio < EARLY_HIP_RISE_RATIO


def test_hips_shooting_up_first_is_flagged_with_a_time() -> None:
    beta = BiomechanicsAnalyzer().analyze(_lift(hip_gain=4.0)).hip_rise_beta
    assert beta.status == "flagged"
    assert beta.flagged_reps == [1]
    assert beta.timestamp_sec is not None and beta.timestamp_sec > 0
    assert beta.worst_ratio is not None and beta.worst_ratio > EARLY_HIP_RISE_RATIO


def test_not_assessable_without_wrists_or_without_bar_movement() -> None:
    no_wrist = BiomechanicsAnalyzer().analyze(_lift(hip_gain=4.0, with_wrist=False)).hip_rise_beta
    assert no_wrist.status == "not_assessable" and no_wrist.reps_assessed == 0
    still_bar = BiomechanicsAnalyzer().analyze(_lift(hip_gain=4.0, bar_travel=0.02)).hip_rise_beta
    assert still_bar.status == "not_assessable"


def test_beta_never_changes_score_or_fault_list() -> None:
    clean = BiomechanicsAnalyzer().analyze(_lift(hip_gain=1.0))
    early = BiomechanicsAnalyzer().analyze(_lift(hip_gain=4.0))
    assert early.hip_rise_beta.status == "flagged"
    assert (early.form_score_pct, early.rep_count, early.errors) == (
        clean.form_score_pct,
        clean.rep_count,
        clean.errors,
    )
    assert all(e.fault_code == "lumbar_rounding" for e in early.errors)
