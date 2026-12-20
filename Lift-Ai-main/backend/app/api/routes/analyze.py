"""Video analysis endpoints: upload, job polling, and demo payloads.

Real computer-vision processing is gated behind ``ENABLE_CV_PROCESSING``.
While it is off (the default), every endpoint returns deterministic, typed
mock payloads modelled on the 120 kg deadlift example (88% form score,
lumbar rounding at 0:03, 3/5 reps) so the frontend can be developed without
heavy CV dependencies or cloud credentials.
"""

from __future__ import annotations

import logging
import math
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any, Final
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile, status

from app.config import get_settings
from app.db.client import persist_analysis_result
from app.schemas.lift import (
    AnalysisResult,
    DemoCase,
    ErrorSnapshot,
    ExerciseType,
    FrameStatus,
    JobStatus,
    JobStatusResponse,
    LiftPhase,
    PoseFrame,
    UploadAccepted,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/analyze", tags=["analyze"])

ALLOWED_VIDEO_EXTENSIONS: Final[frozenset[str]] = frozenset({".mp4", ".mov", ".m4v", ".webm"})
UPLOAD_CHUNK_BYTES: Final[int] = 1024 * 1024
MAX_RETAINED_JOBS: Final[int] = 128

_CYCLE: Final[tuple[LiftPhase, ...]] = ("setup", "slack_pull", "drive", "lockout")
_FRAME_INTERVAL_SEC: Final[float] = 0.6

# phase -> (spine_deg, hip_deg, bar_offset_m, hip_height_norm, wrist_height_norm)
# Hip angles are interior shoulder-hip-knee angles and match the synthetic
# skeleton built by _build_landmarks (about 108 deg at setup -> 164 deg at lockout).
_PHASE_TEMPLATE: Final[dict[LiftPhase, tuple[float, float, float, float, float]]] = {
    "setup": (18.0, 108.0, 0.012, 0.55, 0.76),
    "slack_pull": (13.0, 125.0, 0.018, 0.53, 0.745),
    "drive": (9.0, 146.0, 0.022, 0.50, 0.62),
    "lockout": (4.0, 164.0, 0.006, 0.47, 0.52),
}


# ---------------------------------------------------------------------------
# In-memory job store.
# TODO(prod): replace with Redis/Postgres so polling survives restarts and
# multiple API workers can share job state.
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class JobRecord:
    """Lifecycle record for one analysis job."""

    job_id: str
    status: JobStatus
    result: AnalysisResult | None = None
    error: str | None = None


_JOBS: dict[str, JobRecord] = {}
_JOBS_LOCK = threading.Lock()


def _put_job(record: JobRecord) -> None:
    """Store a job record and evict the oldest entries beyond the retention cap."""
    with _JOBS_LOCK:
        _JOBS[record.job_id] = record
        while len(_JOBS) > MAX_RETAINED_JOBS:
            oldest_job_id = next(iter(_JOBS))
            if oldest_job_id == record.job_id:
                break
            _JOBS.pop(oldest_job_id, None)


def _get_job(job_id: str) -> JobRecord | None:
    """Return a job record by id, if it is still retained."""
    with _JOBS_LOCK:
        return _JOBS.get(job_id)


# ---------------------------------------------------------------------------
# Deterministic mock payloads (used while ENABLE_CV_PROCESSING=false)
# ---------------------------------------------------------------------------


def _build_landmarks(
    phase: LiftPhase,
    spine_deg: float,
    bar_offset_m: float,
    hip_height_override: float | None = None,
) -> dict[str, tuple[float, float, float]]:
    """Synthesise a side-on 2D skeleton so the frontend overlay has realistic data."""
    _, _, _, template_hip_y, wrist_y = _PHASE_TEMPLATE[phase]
    hip_y = template_hip_y if hip_height_override is None else hip_height_override
    lean = math.radians(spine_deg)
    hip_x = 0.46 + (0.54 - hip_y) * 0.9
    shoulder_x = hip_x + math.sin(lean) * 0.23
    shoulder_y = hip_y - math.cos(lean) * 0.23
    bar_x = 0.52 + bar_offset_m * 1.5
    elbow_x = (shoulder_x + bar_x) / 2.0 + 0.012
    elbow_y = (shoulder_y + wrist_y) / 2.0
    spread = 0.012
    points: dict[str, tuple[float, float, float]] = {
        "left_shoulder": (shoulder_x - spread, shoulder_y, 0.0),
        "right_shoulder": (shoulder_x + spread, shoulder_y, 0.0),
        "left_elbow": (elbow_x - spread, elbow_y, 0.0),
        "right_elbow": (elbow_x + spread, elbow_y, 0.0),
        "left_wrist": (bar_x - spread, wrist_y, 0.0),
        "right_wrist": (bar_x + spread, wrist_y, 0.0),
        "left_hip": (hip_x - spread, hip_y, 0.0),
        "right_hip": (hip_x + spread, hip_y, 0.0),
        "left_knee": (0.555 - spread, 0.625, 0.0),
        "right_knee": (0.555 + spread, 0.625, 0.0),
        "left_ankle": (0.52 - spread, 0.88, 0.0),
        "right_ankle": (0.52 + spread, 0.88, 0.0),
        "head": (shoulder_x + 0.035, shoulder_y - 0.065, 0.0),
    }
    return {name: (round(x, 4), round(y, 4), z) for name, (x, y, z) in points.items()}


def _build_mock_frames(demo_case: DemoCase, target_reps: int) -> list[PoseFrame]:
    """Generate ``target_reps`` cycles of setup -> slack_pull -> drive -> lockout."""
    frames: list[PoseFrame] = []
    for rep in range(target_reps):
        for phase_offset, phase in enumerate(_CYCLE):
            index = rep * len(_CYCLE) + phase_offset
            timestamp = round(index * _FRAME_INTERVAL_SEC, 1)
            spine, hip, bar_offset, _, _ = _PHASE_TEMPLATE[phase]
            hip_height_override: float | None = None
            frame_status: FrameStatus = "good"
            if demo_case == "lumbar_rounding" and math.isclose(timestamp, 3.0):
                # Trunk flexes to 41.5 deg; hip-joint angle collapses with it.
                spine, hip, bar_offset, frame_status = 41.5, 96.3, 0.031, "error"
            elif demo_case == "early_hip_rise" and math.isclose(timestamp, 3.6):
                # Hips shoot up ahead of the chest while the bar drifts forward.
                spine, hip, bar_offset, frame_status = 24.0, 138.0, 0.064, "error"
                hip_height_override = 0.485
            frames.append(
                PoseFrame(
                    timestamp_sec=timestamp,
                    phase=phase,
                    spine_angle_deg=spine,
                    hip_angle_deg=hip,
                    bar_path_offset_m=bar_offset,
                    status=frame_status,
                    landmarks=_build_landmarks(phase, spine, bar_offset, hip_height_override),
                )
            )
    return frames


@dataclass(frozen=True, slots=True)
class _DemoProfile:
    form_score_pct: float
    rep_count: int
    errors: tuple[ErrorSnapshot, ...]
    insights: tuple[str, ...]


_DEMO_PROFILES: Final[dict[DemoCase, _DemoProfile]] = {
    "good_lift": _DemoProfile(
        form_score_pct=96.0,
        rep_count=5,
        errors=(),
        insights=(
            "Bar path stays within 2.5 cm of mid-foot across all five reps.",
            "Hip and shoulder rise together through the drive phase.",
            "Lockout is crisp - glutes finish without lumbar hyperextension.",
            "Consistency is competition-ready: keep the same setup timing.",
        ),
    ),
    "lumbar_rounding": _DemoProfile(
        form_score_pct=88.0,
        rep_count=3,
        errors=(
            ErrorSnapshot(
                timestamp_sec=3.0,
                fault_code="lumbar_rounding",
                label="Lumbar Rounding",
                spine_angle_deg=41.5,
                frame_url="/demos/snapshots/lumbar_rounding_fault.jpg",
                ideal_frame_url="/demos/snapshots/lumbar_rounding_ideal.jpg",
            ),
        ),
        insights=(
            "Lumbar angle flexes to 41.5 deg during the slack pull of rep 2 - "
            "23.5 deg beyond your neutral baseline.",
            "Reps 3-5 lose brace tension after the bar breaks the floor.",
            "Bar drifts 3.1 cm forward at the 0:03 mark - pull the slack out before you drive.",
            "Score held at 88%: bracing is the single highest-leverage fix.",
        ),
    ),
    "early_hip_rise": _DemoProfile(
        form_score_pct=81.0,
        rep_count=4,
        errors=(
            ErrorSnapshot(
                timestamp_sec=3.6,
                fault_code="early_hip_rise",
                label="Early Hip Rise",
                spine_angle_deg=24.0,
                frame_url="/demos/snapshots/early_hip_rise_fault.jpg",
                ideal_frame_url="/demos/snapshots/early_hip_rise_ideal.jpg",
            ),
        ),
        insights=(
            "Hips shoot up 0.3 s before the bar leaves the floor in rep 2 - "
            "chest and hips must rise together.",
            "Bar path swings 6.4 cm forward during the drive phase.",
            "Trunk stays pitched at 24 deg while the hips already open to 138 deg at 0:03.6.",
            "Rack pulls and tempo RDLs will reinforce a patient first pull.",
        ),
    ),
}


def build_mock_analysis(
    *,
    demo_case: DemoCase,
    job_id: str,
    exercise: ExerciseType = "deadlift",
    target_reps: int = 5,
    peak_weight_kg: float = 120.0,
    video_url: str | None = None,
) -> AnalysisResult:
    """Build a complete, contract-valid mock analysis result.

    The flagship ``lumbar_rounding`` profile matches the Deadlift example used
    throughout the product brief: 120 kg peak, 88% form score, 3/5 reps and a
    paused lumbar-rounding fault at 0:03.
    """
    profile = _DEMO_PROFILES[demo_case]
    frames = _build_mock_frames(demo_case, target_reps)
    frame_timestamps = {frame.timestamp_sec for frame in frames}
    # Keep snapshots consistent with the generated timeline (e.g. target_reps < 2).
    errors = [error for error in profile.errors if error.timestamp_sec in frame_timestamps]
    return AnalysisResult(
        job_id=job_id,
        exercise=exercise,
        form_score_pct=profile.form_score_pct,
        peak_weight_kg=peak_weight_kg,
        rep_count=min(profile.rep_count, target_reps),
        target_reps=target_reps,
        video_url=video_url or f"/demos/{demo_case}.mp4",
        frames=frames,
        errors=errors,
        insights=list(profile.insights),
    )


# ---------------------------------------------------------------------------
# Real CV pipeline (only reached when ENABLE_CV_PROCESSING=true)
# ---------------------------------------------------------------------------


def _pick_ideal_frame(frames: list[PoseFrame], fault: Any) -> PoseFrame | None:
    """Choose the closest clean frame from the same lift phase as the fault.

    Matches by timestamp (not list index) because frames without usable
    landmarks are skipped by the analyzer while detection indices are not.
    """
    fault_frame = next(
        (frame for frame in frames if math.isclose(frame.timestamp_sec, fault.timestamp_sec)),
        None,
    )
    if fault_frame is None:
        return None
    candidates = [
        frame
        for frame in frames
        if frame.status == "good"
        and frame.phase == fault_frame.phase
        and not math.isclose(frame.timestamp_sec, fault.timestamp_sec)
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda frame: abs(frame.timestamp_sec - fault.timestamp_sec))


def _read_frame(capture: Any, timestamp_sec: float) -> Any:
    """Seek an OpenCV capture to ``timestamp_sec`` and return the decoded BGR frame."""
    import cv2

    capture.set(cv2.CAP_PROP_POS_MSEC, timestamp_sec * 1000.0)
    ok, frame = capture.read()
    if not ok or frame is None:
        raise RuntimeError(f"Could not decode a video frame at {timestamp_sec:.2f}s.")
    return frame


def _build_cv_insights(
    rep_count: int,
    target_reps: int,
    errors: list[ErrorSnapshot],
    verdicts: list[Any],
) -> list[str]:
    """Summarise a real CV report as short, factual coaching insights."""
    if rep_count == 0:
        return [
            "No complete rep was detected. Film side-on with your full body in frame, "
            "and include the pull from the floor to lockout."
        ]
    flagged = [v for v in verdicts if v.rounded_back]
    insights = [
        f"Detected {rep_count} rep{'s' if rep_count != 1 else ''}; "
        f"{rep_count - len(flagged)} with no rounded-back flag."
    ]
    for verdict in flagged[:3]:
        insights.append(
            f"Rep {verdict.rep} ({verdict.start_sec:.1f}-{verdict.end_sec:.1f}s): torso pitched "
            f"to {verdict.peak_trunk_deg:.0f} deg from upright, past the rounded-back threshold."
        )
    if not flagged:
        insights.append("No rounded-back pattern detected: trunk angle stayed in the normal range.")
    insights.append(
        "Trunk-angle estimate from a single side-on camera. It is a form coach, not a medical measurement."
    )
    return insights


def _run_cv_pipeline(
    *,
    job_id: str,
    video_path: Path,
    exercise: ExerciseType,
    target_reps: int,
    peak_weight_kg: float,
) -> AnalysisResult:
    """Track a lift video end-to-end with MediaPipe + OpenCV.

    TODO(prod): move heavy work to a queue worker, calibrate
    ``pixels_per_meter`` from plate diameter or athlete height, detect bar load
    from plates, and publish an annotated overlay video next to the upload.
    """
    settings = get_settings()
    try:
        import cv2
    except Exception as exc:  # pragma: no cover - depends on optional CV stack
        raise RuntimeError(
            "OpenCV is not installed. Run `pip install -r backend/requirements.txt`."
        ) from exc

    from app.cv.biomechanics import BiomechanicsAnalyzer
    from app.cv.pose_tracker import PoseTracker
    from app.cv.snapshots import SnapshotService

    tracker = PoseTracker()
    try:
        detections = list(tracker.track_video(video_path, sample_fps=10.0))
    finally:
        tracker.close()
    if not detections:
        raise RuntimeError("No pose could be tracked in the uploaded video.")

    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise RuntimeError("OpenCV could not open the uploaded video.")
    try:
        analyzer = BiomechanicsAnalyzer(target_reps=target_reps)
        report = analyzer.analyze(detections)

        snapshot_service = SnapshotService(settings.upload_dir / "snapshots")
        errors: list[ErrorSnapshot] = []
        for fault in report.errors:
            fault_detection = detections[fault.frame_index]
            ideal_meta = _pick_ideal_frame(report.frames, fault)
            ideal_detection = (
                next(
                    (
                        detection
                        for detection in detections
                        if math.isclose(
                            detection.timestamp_sec, ideal_meta.timestamp_sec, abs_tol=1e-3
                        )
                    ),
                    None,
                )
                if ideal_meta is not None
                else None
            )
            fault_frame = _read_frame(capture, fault.timestamp_sec)
            ideal_frame = (
                _read_frame(capture, ideal_meta.timestamp_sec) if ideal_meta is not None else None
            )
            errors.append(
                snapshot_service.save_error_snapshot(
                    fault_frame=fault_frame,
                    fault_timestamp_sec=fault.timestamp_sec,
                    fault_code=fault.fault_code,
                    label=fault.label,
                    spine_angle_deg=fault.spine_angle_deg,
                    landmarks=fault_detection.landmarks,
                    ideal_frame=ideal_frame,
                    ideal_landmarks=ideal_detection.landmarks if ideal_detection else None,
                    ideal_spine_angle_deg=ideal_meta.spine_angle_deg if ideal_meta is not None else 0.0,
                )
            )
    finally:
        capture.release()

    return AnalysisResult(
        job_id=job_id,
        exercise=exercise,
        form_score_pct=report.form_score_pct,
        peak_weight_kg=peak_weight_kg,
        rep_count=report.rep_count,
        target_reps=target_reps,
        video_url=f"/media/uploads/{video_path.name}",
        frames=report.frames,
        errors=errors,
        insights=_build_cv_insights(report.rep_count, target_reps, errors, report.rep_verdicts),
    )


def _run_cv_job(
    job_id: str,
    video_path: Path,
    exercise: ExerciseType,
    target_reps: int,
    peak_weight_kg: float,
) -> None:
    """Background task wrapper that records progress and failures on the job."""
    record = _get_job(job_id)
    if record is None:
        return
    with _JOBS_LOCK:
        record.status = "processing"
    try:
        result = _run_cv_pipeline(
            job_id=job_id,
            video_path=video_path,
            exercise=exercise,
            target_reps=target_reps,
            peak_weight_kg=peak_weight_kg,
        )
    except Exception as exc:  # noqa: BLE001 - surface any pipeline failure on the job
        logger.exception("CV pipeline failed for job %s", job_id)
        with _JOBS_LOCK:
            record.status = "failed"
            record.error = f"{type(exc).__name__}: {exc}"
        return
    # Best-effort logging into Supabase's free Postgres tier. No-op when the
    # service-role key is absent, and never allowed to fail the analysis job.
    persist_analysis_result("demo-user", result)
    with _JOBS_LOCK:
        record.status = "completed"
        record.result = result


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@router.post("/upload", response_model=UploadAccepted, status_code=status.HTTP_202_ACCEPTED)
async def upload_video(
    background_tasks: BackgroundTasks,
    file: Annotated[UploadFile, File(description="Lift video (.mp4, .mov, .m4v, .webm)")],
    exercise: Annotated[ExerciseType, Form(description="Exercise being analysed")] = "deadlift",
    target_reps: Annotated[int, Form(ge=1, le=20)] = 5,
    peak_weight_kg: Annotated[float, Form(ge=0, le=1000)] = 120.0,
) -> UploadAccepted:
    """Accept a lift video and return a job handle.

    With CV processing disabled the upload is validated, streamed to a temp
    file, then answered immediately with a completed mock job so the frontend
    upload flow can be exercised end-to-end.
    """
    settings = get_settings()
    job_id = uuid4().hex
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_VIDEO_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_VIDEO_EXTENSIONS))
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported video type '{suffix or 'unknown'}'. Allowed extensions: {allowed}.",
        )

    upload_dir = settings.upload_dir
    upload_dir.mkdir(parents=True, exist_ok=True)
    destination = upload_dir / f"{job_id}{suffix}"
    size_bytes = 0
    try:
        with destination.open("wb") as sink:
            while chunk := await file.read(UPLOAD_CHUNK_BYTES):
                size_bytes += len(chunk)
                if size_bytes > settings.max_upload_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"Video exceeds the {settings.max_upload_mb} MB upload limit.",
                    )
                sink.write(chunk)
    except HTTPException:
        destination.unlink(missing_ok=True)
        raise
    except OSError as exc:
        destination.unlink(missing_ok=True)
        logger.exception("Failed to persist upload for job %s", job_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not store the uploaded video.",
        ) from exc
    finally:
        await file.close()

    if size_bytes == 0:
        destination.unlink(missing_ok=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded video is empty.",
        )

    if not settings.enable_cv_processing:
        result = build_mock_analysis(
            demo_case="lumbar_rounding",
            job_id=job_id,
            exercise=exercise,
            target_reps=target_reps,
            peak_weight_kg=peak_weight_kg,
            video_url=f"/media/uploads/{job_id}{suffix}",
        )
        # Mock mode never plays the clip back, so free the temp file immediately.
        destination.unlink(missing_ok=True)
        _put_job(JobRecord(job_id=job_id, status="completed", result=result))
        return UploadAccepted(job_id=job_id, status="completed")

    _put_job(JobRecord(job_id=job_id, status="queued"))
    background_tasks.add_task(
        _run_cv_job, job_id, destination, exercise, target_reps, peak_weight_kg
    )
    return UploadAccepted(job_id=job_id, status="queued")


@router.get("/demo/{demo_case}", response_model=AnalysisResult)
def get_demo_analysis(demo_case: DemoCase) -> AnalysisResult:
    """Return a deterministic demo payload (Live Demo Mode fallback)."""
    return build_mock_analysis(
        demo_case=demo_case,
        job_id=f"demo-{demo_case}",
        exercise="deadlift",
        target_reps=5,
        peak_weight_kg=120.0,
        video_url=f"/demos/{demo_case}.mp4",
    )


@router.get("/{job_id}", response_model=JobStatusResponse)
def get_analysis_job(job_id: str) -> JobStatusResponse:
    """Poll the status (and result, once completed) of an analysis job."""
    record = _get_job(job_id)
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Analysis job '{job_id}' was not found.",
        )
    return JobStatusResponse(
        job_id=record.job_id,
        status=record.status,
        result=record.result,
        error=record.error,
    )
