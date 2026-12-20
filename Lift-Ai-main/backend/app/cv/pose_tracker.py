"""MediaPipe Pose (33-point) tracking wrapper.

``mediapipe`` and ``opencv-python`` are imported defensively: importing this
module never fails when the CV stack is missing. Constructing or running a
:class:`PoseTracker` without the dependencies raises :class:`PoseTrackerError`
with an actionable message instead.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final

try:  # Optional heavy dependency
    import cv2
except Exception:  # pragma: no cover - import guard
    cv2 = None  # type: ignore[assignment]

try:  # Optional heavy dependency
    import mediapipe as mp
except Exception:  # pragma: no cover - import guard
    mp = None  # type: ignore[assignment]

if TYPE_CHECKING:
    import numpy as np
    from numpy.typing import NDArray

    Frame = NDArray[np.uint8]
else:
    Frame = Any

LandmarkMap = dict[str, tuple[float, float, float]]

# Canonical MediaPipe Pose landmark order (indices 0-32).
POSE_LANDMARK_NAMES: Final[tuple[str, ...]] = (
    "nose",
    "left_eye_inner",
    "left_eye",
    "left_eye_outer",
    "right_eye_inner",
    "right_eye",
    "right_eye_outer",
    "left_ear",
    "right_ear",
    "mouth_left",
    "mouth_right",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_pinky",
    "right_pinky",
    "left_index",
    "right_index",
    "left_thumb",
    "right_thumb",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
    "left_heel",
    "right_heel",
    "left_foot_index",
    "right_foot_index",
)

# Subset required by the biomechanics module.
KEY_LANDMARKS: Final[tuple[str, ...]] = (
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
)


class PoseTrackerError(RuntimeError):
    """Raised when tracking is requested without the CV dependencies."""


@dataclass(frozen=True, slots=True)
class PoseDetection:
    """One sampled pose observation in normalised image coordinates."""

    timestamp_sec: float
    landmarks: LandmarkMap
    confidence: float


class PoseTracker:
    """Stateful MediaPipe Pose tracker for a single video stream.

    Usage::

        with PoseTracker() as tracker:
            for detection in tracker.track_video(Path("clip.mp4")):
                ...

    TODO(prod): switch to the MediaPipe Tasks ``PoseLandmarker`` API (VIDEO
    mode) with a bundled ``pose_landmarker_heavy.task`` model for better
    occlusion handling under barbells.
    """

    def __init__(
        self,
        *,
        model_complexity: int = 1,
        min_detection_confidence: float = 0.5,
        min_tracking_confidence: float = 0.5,
        smooth_landmarks: bool = True,
    ) -> None:
        self._model_complexity = model_complexity
        self._min_detection_confidence = min_detection_confidence
        self._min_tracking_confidence = min_tracking_confidence
        self._smooth_landmarks = smooth_landmarks
        self._pose: Any | None = None

    @staticmethod
    def dependencies_available() -> bool:
        """Return True when both MediaPipe and OpenCV can be imported."""
        return mp is not None and cv2 is not None

    def _ensure_model(self) -> None:
        if mp is None or cv2 is None:
            raise PoseTrackerError(
                "MediaPipe Pose tracking requires `mediapipe` and `opencv-python-headless`. "
                "Install them with `pip install -r backend/requirements.txt`."
            )
        if self._pose is None:
            self._pose = mp.solutions.pose.Pose(
                static_image_mode=False,
                model_complexity=self._model_complexity,
                smooth_landmarks=self._smooth_landmarks,
                min_detection_confidence=self._min_detection_confidence,
                min_tracking_confidence=self._min_tracking_confidence,
            )

    def estimate(self, frame: Frame, timestamp_sec: float) -> PoseDetection | None:
        """Run pose estimation on one BGR frame and return named landmarks.

        Returns ``None`` when no person is detected in the frame.
        """
        self._ensure_model()
        assert cv2 is not None and self._pose is not None
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        rgb.flags.writeable = False
        results = self._pose.process(rgb)
        pose_landmarks = results.pose_landmarks
        if pose_landmarks is None:
            return None
        raw = pose_landmarks.landmark
        landmarks: LandmarkMap = {
            name: (float(point.x), float(point.y), float(point.z))
            for name, point in zip(POSE_LANDMARK_NAMES, raw, strict=False)
        }
        visibility = [float(point.visibility) for point in raw]
        confidence = sum(visibility) / len(visibility) if visibility else 0.0
        return PoseDetection(
            timestamp_sec=timestamp_sec,
            landmarks=landmarks,
            confidence=confidence,
        )

    def track_video(self, video_path: Path, *, sample_fps: float = 15.0) -> Iterator[PoseDetection]:
        """Yield pose detections sampled from ``video_path`` at roughly ``sample_fps``."""
        if cv2 is None or mp is None:
            raise PoseTrackerError(
                "Video tracking requires `mediapipe` and `opencv-python-headless`. "
                "Install them with `pip install -r backend/requirements.txt`."
            )
        capture = cv2.VideoCapture(str(video_path))
        if not capture.isOpened():
            capture.release()
            raise PoseTrackerError(f"OpenCV could not open video: {video_path}")
        source_fps = capture.get(cv2.CAP_PROP_FPS) or 30.0
        frame_step = max(1, int(round(source_fps / max(sample_fps, 1.0))))
        frame_index = 0
        try:
            self._ensure_model()
            while True:
                ok, frame = capture.read()
                if not ok:
                    break
                if frame_index % frame_step == 0:
                    timestamp = frame_index / source_fps
                    detection = self.estimate(frame, timestamp)
                    if detection is not None:
                        yield detection
                frame_index += 1
        finally:
            capture.release()

    def close(self) -> None:
        """Release the underlying MediaPipe graph, if it was created."""
        if self._pose is not None:
            self._pose.close()
            self._pose = None

    def __enter__(self) -> PoseTracker:
        self._ensure_model()
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.close()
