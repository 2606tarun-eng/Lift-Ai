"""Angle, phase, rep-counting and form-scoring logic for the deadlift.

Everything here is pure Python + typed Pydantic contracts, so it can be unit
tested without MediaPipe or OpenCV installed.

Rounded-back detection (the one validated fault)
-----------------------------------------------
MediaPipe has no spine landmarks, so "rounded back" is detected with a proxy
that matches how the public MyDeadlift dataset labels it: how far the trunk
(mid-shoulder -> mid-hip) is pitched from vertical. For each rep we take the
90th percentile of the median-filtered trunk angle and flag the rep when it
exceeds :data:`ROUNDED_BACK_TRUNK_P90_DEG`. The threshold was chosen on the
dataset's training split only; see ``backend/calibration/`` for the report.
This is a trunk-lean proxy, NOT a measurement of spinal curvature.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final, Literal

from app.schemas.lift import FaultCode, FrameStatus, LiftPhase, PoseFrame

if TYPE_CHECKING:
    from app.cv.pose_tracker import PoseDetection

LandmarkMap = Mapping[str, tuple[float, float, float]]
Side = Literal["left", "right"]

PHASE_ORDER: Final[tuple[LiftPhase, ...]] = ("setup", "slack_pull", "drive", "lockout")

# Calibrated on MyDeadlift (train split, 131 clips, side view). The rule is
# "p90 of median-filtered trunk-from-vertical angle over a rep > threshold".
ROUNDED_BACK_TRUNK_P90_DEG: Final[float] = 84.5
ROUNDED_BACK_WARN_MARGIN_DEG: Final[float] = 4.0
TRUNK_ANGLE_CAP_DEG: Final[float] = 110.0  # clip tracker glitch frames
MEDIAN_FILTER_WINDOW: Final[int] = 5
MIN_REP_RANGE_DEG: Final[float] = 25.0  # trunk must move at least this much to count reps

# BETA rule (unvalidated on labelled hip-rise clips): at 20% of bar travel,
# hips should not rise more than 2x as far as the bar. Informational only -
# it never changes the form score or the fault list.
EARLY_HIP_RISE_RATIO: Final[float] = 2.0
MIN_BAR_TRAVEL_NORM: Final[float] = 0.05  # too little visible bar travel to assess

# Legacy lean thresholds, only used by the generic frame helpers below.
SPINE_WARN_DEG: Final[float] = 24.0
SPINE_ERROR_DEG: Final[float] = 32.0
BAR_WARN_M: Final[float] = 0.035
BAR_ERROR_M: Final[float] = 0.06

# Interior hip-joint angle thresholds (shoulder-hip-knee) that advance and
# retreat the phase state machine: roughly 108 deg at setup, 125 deg at slack
# pull, 146 deg at drive and 164 deg at lockout. Enter thresholds sit above
# fallback thresholds to create hysteresis.
_PHASE_ENTER: Final[dict[LiftPhase, float]] = {
    "slack_pull": 116.0,
    "drive": 136.0,
    "lockout": 157.0,
}
_PHASE_FALLBACK: Final[dict[LiftPhase, float]] = {
    "setup": 0.0,
    "slack_pull": 110.0,
    "drive": 130.0,
    "lockout": 150.0,
}

_FAULT_LABELS: Final[dict[FaultCode, str]] = {
    "lumbar_rounding": "Lumbar Rounding",
    "weak_slack_pull": "Weak Slack Pull",
    "early_hip_rise": "Early Hip Rise",
    "lockout_stall": "Lockout Stall",
}


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------


def _point(landmarks: LandmarkMap, name: str) -> tuple[float, float] | None:
    value = landmarks.get(name)
    if value is None:
        return None
    return value[0], value[1]


def select_side(landmarks: LandmarkMap, preferred: Side = "left") -> Side | None:
    """Pick the camera-facing side; fall back to the other side when occluded."""
    required = ("shoulder", "wrist", "hip", "knee")
    fallback: Side = "right" if preferred == "left" else "left"
    for side in (preferred, fallback):
        if all(f"{side}_{joint}" in landmarks for joint in required):
            return side
    return None


def angle_deg(a: Sequence[float], b: Sequence[float], c: Sequence[float]) -> float:
    """Interior angle ABC in degrees using 2D x/y coordinates."""
    v1 = (a[0] - b[0], a[1] - b[1])
    v2 = (c[0] - b[0], c[1] - b[1])
    n1 = math.hypot(*v1)
    n2 = math.hypot(*v2)
    if n1 == 0.0 or n2 == 0.0:
        return 0.0
    cosine = max(-1.0, min(1.0, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)))
    return math.degrees(math.acos(cosine))


def spine_angle_deg(shoulder: Sequence[float], hip: Sequence[float]) -> float:
    """Trunk inclination from vertical in degrees (0 deg upright, 90 deg horizontal).

    MediaPipe Pose has no spinal landmarks, so lumbar rounding is approximated
    by trunk flexion leaving the neutral corridor (see :func:`evaluate_frame_status`).

    TODO(prod): blend shoulder-hip inclination with ear-shoulder offset to
    separate hip hinge from local lumbar flexion.
    """
    dx = abs(shoulder[0] - hip[0])
    dy = abs(shoulder[1] - hip[1])
    if dx == 0.0 and dy == 0.0:
        return 0.0
    return math.degrees(math.atan2(dx, dy))


def hip_angle_deg(
    shoulder: Sequence[float], hip: Sequence[float], knee: Sequence[float]
) -> float:
    """Interior hip-joint angle in degrees (about 108 deg at setup, 164 deg at lockout)."""
    return angle_deg(shoulder, hip, knee)


def bar_path_offset_m(bar_x_px: float, midfoot_x_px: float, pixels_per_meter: float) -> float:
    """Horizontal bar displacement from mid-foot in metres (+ = forward/right)."""
    if pixels_per_meter <= 0.0:
        raise ValueError("pixels_per_meter must be positive")
    return (bar_x_px - midfoot_x_px) / pixels_per_meter


def evaluate_frame_status(
    spine_angle: float,
    bar_offset_m: float,
    *,
    spine_warn_deg: float = SPINE_WARN_DEG,
    spine_error_deg: float = SPINE_ERROR_DEG,
    bar_warn_m: float = BAR_WARN_M,
    bar_error_m: float = BAR_ERROR_M,
) -> FrameStatus:
    """Classify a frame as good (sage), warning (amber) or error (rust)."""
    if spine_angle >= spine_error_deg or abs(bar_offset_m) >= bar_error_m:
        return "error"
    if spine_angle >= spine_warn_deg or abs(bar_offset_m) >= bar_warn_m:
        return "warning"
    return "good"


def classify_fault(
    *, phase: LiftPhase, spine_angle: float, hip_angle: float, bar_offset_m: float
) -> FaultCode:
    """Map an out-of-corridor frame to the most likely coaching fault.

    TODO(prod): replace these heuristics with thresholds fitted on labelled clips.
    """
    if spine_angle >= SPINE_ERROR_DEG:
        return "lumbar_rounding"
    if phase in ("setup", "slack_pull") and abs(bar_offset_m) >= BAR_ERROR_M:
        return "weak_slack_pull"
    if phase == "drive" and hip_angle >= _PHASE_ENTER["drive"] and spine_angle >= 16.0:
        # Hips have opened into the drive while the trunk is still pitched forward.
        return "early_hip_rise"
    if phase == "lockout":
        return "lockout_stall"
    return "weak_slack_pull"


# ---------------------------------------------------------------------------
# State machines
# ---------------------------------------------------------------------------


class PhaseClassifier:
    """Finite-state phase tracker driven by hip extension.

    ``setup`` -> ``slack_pull`` -> ``drive`` -> ``lockout`` as the hip opens
    from roughly 108 deg to 164 deg, retreating only after hysteresis margins.
    """

    def __init__(self) -> None:
        self._index = 0

    @property
    def phase(self) -> LiftPhase:
        """Current phase."""
        return PHASE_ORDER[self._index]

    def reset(self) -> None:
        """Return to ``setup`` (call between sets)."""
        self._index = 0

    def update(self, hip_angle: float) -> LiftPhase:
        """Advance or retreat the phase for a new hip-joint angle and return it."""
        while self._index < len(PHASE_ORDER) - 1:
            next_phase = PHASE_ORDER[self._index + 1]
            if hip_angle < _PHASE_ENTER[next_phase]:
                break
            self._index += 1
        while self._index > 0 and hip_angle < _PHASE_FALLBACK[PHASE_ORDER[self._index]]:
            self._index -= 1
        return self.phase


class RepCounter:
    """Counts a rep when ``lockout`` is reached after a setup/slack-pull phase."""

    def __init__(self) -> None:
        self._count = 0
        self._previous_phase: LiftPhase = "setup"
        self._armed = True

    @property
    def count(self) -> int:
        """Completed reps so far."""
        return self._count

    def update(self, phase: LiftPhase) -> int:
        """Feed the phase for the current frame and return the updated rep count."""
        if phase in ("setup", "slack_pull"):
            self._armed = True
        elif phase == "lockout" and self._armed and self._previous_phase != "lockout":
            self._count += 1
            self._armed = False
        self._previous_phase = phase
        return self._count


# ---------------------------------------------------------------------------
# Trunk angle, rep segmentation and the rounded-back rule
# ---------------------------------------------------------------------------


def _mid(landmarks: LandmarkMap, left: str, right: str) -> tuple[float, float] | None:
    """Midpoint of a left/right landmark pair, or whichever side exists."""
    a, b = _point(landmarks, left), _point(landmarks, right)
    if a is not None and b is not None:
        return (a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0
    return a or b


def trunk_angle_deg(landmarks: LandmarkMap) -> float | None:
    """Trunk pitch from upright in degrees (mid-hip -> mid-shoulder).

    0 deg is upright, 90 deg is horizontal and values above 90 mean the
    shoulders have dropped below the hips. Image y grows downward, so the
    vertical component is ``hip_y - shoulder_y``.
    """
    shoulder = _mid(landmarks, "left_shoulder", "right_shoulder")
    hip = _mid(landmarks, "left_hip", "right_hip")
    if shoulder is None or hip is None:
        return None
    return math.degrees(math.atan2(abs(shoulder[0] - hip[0]), hip[1] - shoulder[1]))


def median_filter(values: Sequence[float], window: int = MEDIAN_FILTER_WINDOW) -> list[float]:
    """Sliding median (edge-clamped); removes one-frame tracker glitches."""
    half = window // 2
    out: list[float] = []
    for i in range(len(values)):
        chunk = sorted(values[max(0, i - half) : i + half + 1])
        out.append(chunk[len(chunk) // 2])
    return out


def percentile(values: Sequence[float], q: float) -> float:
    """Linear-interpolated percentile (q in 0..100), matching numpy's default."""
    ordered = sorted(values)
    if not ordered:
        return 0.0
    pos = (len(ordered) - 1) * q / 100.0
    lo, hi = math.floor(pos), math.ceil(pos)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo)


@dataclass(frozen=True, slots=True)
class RepWindow:
    """One rep cycle (bottom -> lockout -> bottom) as indices into the filtered series."""

    start: int
    end: int
    lockout: int


def segment_reps(trunk: Sequence[float]) -> list[RepWindow]:
    """Find reps in a filtered trunk-angle series with per-clip adaptive hysteresis.

    Each time the trunk goes from bent to upright (a lockout) one rep is
    counted. Thresholds sit at 65% / 35% of the clip's own angle range, so the
    logic works for floor pulls, touch-and-go sets and clips that start
    mid-movement. A rep window runs from the bottom before the lockout to the
    bottom after it, so the lowering phase is judged too; the first window
    starts at the clip start and the last ends at the clip end. Series that
    barely move, or never reach lockout, yield no reps.
    """
    if len(trunk) < 3:
        return []
    low, high = min(trunk), max(trunk)
    span = high - low
    if span < MIN_REP_RANGE_DEG:
        return []
    bent_at = low + 0.65 * span
    upright_at = low + 0.35 * span

    lockouts: list[int] = []
    state = "unknown"
    run_start = 0
    for i, value in enumerate(trunk):
        if value >= bent_at:
            if state == "upright":
                lockouts.append(min(range(run_start, i), key=lambda k: trunk[k]))
            state = "bent"
        elif value <= upright_at and state == "bent":
            state = "upright"
            run_start = i
    if state == "upright":
        lockouts.append(min(range(run_start, len(trunk)), key=lambda k: trunk[k]))
    if not lockouts:
        return []

    boundaries = [0]
    for previous, following in zip(lockouts, lockouts[1:], strict=False):
        boundaries.append(max(range(previous, following + 1), key=lambda k: trunk[k]))
    boundaries.append(len(trunk) - 1)
    return [
        RepWindow(start=boundaries[n], end=boundaries[n + 1], lockout=lockout)
        for n, lockout in enumerate(lockouts)
    ]


def is_rounded_back(rep_trunk: Sequence[float]) -> tuple[bool, float]:
    """Apply the calibrated rule to one rep; returns (flagged, p90_angle)."""
    p90 = percentile(rep_trunk, 90.0)
    return p90 > ROUNDED_BACK_TRUNK_P90_DEG, p90


@dataclass(frozen=True, slots=True)
class HipRiseBeta:
    """Informational result of the early-hip-rise BETA rule (never affects score)."""

    status: Literal["clear", "flagged", "not_assessable"]
    reps_assessed: int
    flagged_reps: list[int]  # 1-based
    timestamp_sec: float | None
    worst_ratio: float | None


def assess_hip_rise(
    usable: Sequence[tuple[int, PoseDetection, float, float]],
    windows: Sequence[RepWindow],
) -> HipRiseBeta:
    """Compare hip rise against bar rise during the first 20% of each pull.

    Uses normalised image y (grows downward): the bottom of a rep has the
    largest y. A rep is flagged when the hips rise more than
    ``EARLY_HIP_RISE_RATIO`` times as far as the bar. Returns
    ``not_assessable`` when wrists are missing or the bar barely moves.
    """
    assessed = 0
    flagged: list[int] = []
    worst: float | None = None
    flagged_ts: float | None = None

    for rep_number, window in enumerate(windows, start=1):
        bar_y: list[float] = []
        hip_y: list[float] = []
        times: list[float] = []
        for index in range(window.start, window.end + 1):
            detection = usable[index][1]
            bar = _mid(detection.landmarks, "left_wrist", "right_wrist")
            hip = _mid(detection.landmarks, "left_hip", "right_hip")
            if bar is None or hip is None:
                continue
            bar_y.append(bar[1])
            hip_y.append(hip[1])
            times.append(float(detection.timestamp_sec))
        if not bar_y:
            continue

        bar_bottom, bar_top = max(bar_y), min(bar_y)
        travel = bar_bottom - bar_top
        if travel < MIN_BAR_TRAVEL_NORM:
            continue
        hip_bottom = max(hip_y)
        ratios = [
            (hip_bottom - hip_y[i]) / (bar_bottom - bar_y[i])
            for i in range(len(bar_y))
            if bar_bottom - bar_y[i] > 1e-6
        ]
        if not ratios:
            continue
        assessed += 1
        ratio = max(ratios)
        worst = ratio if worst is None else max(worst, ratio)
        if ratio > EARLY_HIP_RISE_RATIO:
            flagged.append(rep_number)
            if flagged_ts is None:
                target = bar_bottom - 0.2 * travel
                first = next(i for i, value in enumerate(bar_y) if value <= target)
                flagged_ts = round(times[first], 3)

    status: Literal["clear", "flagged", "not_assessable"]
    if assessed == 0:
        status = "not_assessable"
    elif flagged:
        status = "flagged"
    else:
        status = "clear"
    return HipRiseBeta(
        status=status,
        reps_assessed=assessed,
        flagged_reps=flagged,
        timestamp_sec=flagged_ts,
        worst_ratio=round(worst, 3) if worst is not None else None,
    )


# ---------------------------------------------------------------------------
# Report + analyzer
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class DetectedFault:
    """An error frame worth pausing on, linked back to its detection index."""

    frame_index: int
    timestamp_sec: float
    fault_code: FaultCode
    label: str
    spine_angle_deg: float


@dataclass(frozen=True, slots=True)
class RepVerdict:
    """Per-rep result of the rounded-back rule."""

    rep: int  # 1-based
    start_sec: float
    end_sec: float
    peak_trunk_deg: float  # p90 of the filtered trunk angle (the rule's feature)
    rounded_back: bool


@dataclass(slots=True)
class BiomechanicsReport:
    """Typed output of :class:`BiomechanicsAnalyzer`."""

    frames: list[PoseFrame]
    errors: list[DetectedFault]
    rep_count: int
    target_reps: int
    form_score_pct: float
    rep_verdicts: list[RepVerdict]
    hip_rise_beta: HipRiseBeta


class BiomechanicsAnalyzer:
    """Convert pose detections into contract-ready frames, reps, verdicts and a score."""

    def __init__(self, *, target_reps: int = 5, preferred_side: Side = "left") -> None:
        self._target_reps = target_reps
        self._preferred_side = preferred_side  # kept for API compatibility

    def analyze(
        self,
        detections: Iterable[PoseDetection],
        *,
        frame_width_px: int = 0,
        pixels_per_meter: float = 0.0,
        midfoot_x_norm: float = 0.52,
    ) -> BiomechanicsReport:
        """Analyse a time-ordered stream of detections for one side-on lift set.

        Score: percentage of detected reps that were NOT flagged as rounded
        back. ``frame_width_px``, ``pixels_per_meter`` and ``midfoot_x_norm``
        are accepted for compatibility; bar-path distance needs calibration we
        do not have, so ``bar_path_offset_m`` is reported as 0.
        """
        del frame_width_px, pixels_per_meter, midfoot_x_norm
        phase_classifier = PhaseClassifier()
        usable: list[tuple[int, PoseDetection, float, float]] = []  # (det idx, det, trunk, hip)
        for frame_index, detection in enumerate(detections):
            landmarks = detection.landmarks
            trunk = trunk_angle_deg(landmarks)
            shoulder = _mid(landmarks, "left_shoulder", "right_shoulder")
            hip = _mid(landmarks, "left_hip", "right_hip")
            knee = _mid(landmarks, "left_knee", "right_knee")
            if trunk is None or shoulder is None or hip is None or knee is None:
                continue
            usable.append(
                (frame_index, detection, min(trunk, TRUNK_ANGLE_CAP_DEG), hip_angle_deg(shoulder, hip, knee))
            )
        if not usable:
            raise ValueError("No usable pose landmarks were found; cannot analyse this video.")

        trunk_filtered = median_filter([item[2] for item in usable])
        windows = segment_reps(trunk_filtered)

        verdicts: list[RepVerdict] = []
        errors: list[DetectedFault] = []
        frame_status: list[FrameStatus] = ["good"] * len(usable)
        warn_at = ROUNDED_BACK_TRUNK_P90_DEG - ROUNDED_BACK_WARN_MARGIN_DEG
        for number, window in enumerate(windows, start=1):
            rep_slice = trunk_filtered[window.start : window.end + 1]
            flagged, p90 = is_rounded_back(rep_slice)
            verdicts.append(
                RepVerdict(
                    rep=number,
                    start_sec=round(usable[window.start][1].timestamp_sec, 3),
                    end_sec=round(usable[window.end][1].timestamp_sec, 3),
                    peak_trunk_deg=round(p90, 1),
                    rounded_back=flagged,
                )
            )
            if not flagged:
                continue
            for i in range(window.start, window.end + 1):
                if trunk_filtered[i] >= warn_at:
                    frame_status[i] = "warning"
            peak_i = max(range(window.start, window.end + 1), key=lambda i: trunk_filtered[i])
            frame_status[peak_i] = "error"
            errors.append(
                DetectedFault(
                    frame_index=usable[peak_i][0],
                    timestamp_sec=round(usable[peak_i][1].timestamp_sec, 3),
                    fault_code="lumbar_rounding",
                    label=_FAULT_LABELS["lumbar_rounding"],
                    spine_angle_deg=round(min(trunk_filtered[peak_i], 180.0), 2),
                )
            )

        frames: list[PoseFrame] = []
        for i, (_, detection, _, hip_joint) in enumerate(usable):
            frames.append(
                PoseFrame(
                    timestamp_sec=round(detection.timestamp_sec, 3),
                    phase=phase_classifier.update(hip_joint),
                    spine_angle_deg=round(max(0.0, min(trunk_filtered[i], 180.0)), 2),
                    hip_angle_deg=round(max(0.0, min(hip_joint, 180.0)), 2),
                    bar_path_offset_m=0.0,
                    status=frame_status[i],
                    landmarks=dict(detection.landmarks),
                )
            )

        rep_count = len(verdicts)
        clean = sum(1 for verdict in verdicts if not verdict.rounded_back)
        form_score_pct = round(100.0 * clean / rep_count, 1) if rep_count else 0.0
        return BiomechanicsReport(
            frames=frames,
            errors=errors,
            rep_count=rep_count,
            target_reps=self._target_reps,
            form_score_pct=form_score_pct,
            rep_verdicts=verdicts,
            hip_rise_beta=assess_hip_rise(usable, windows),
        )
