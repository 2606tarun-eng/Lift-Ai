"""Auto-pause error snapshots: mistake frame + ideal baseline overlay."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import TYPE_CHECKING, Any

from app.cv.overlay_renderer import OverlayRenderer
from app.schemas.lift import ErrorSnapshot, FaultCode

if TYPE_CHECKING:
    import numpy as np
    from numpy.typing import NDArray

    Frame = NDArray[np.uint8]
else:
    Frame = Any

LandmarkMap = Mapping[str, tuple[float, float, float]]

try:  # Optional heavy dependency (needed only when writing JPEGs)
    import cv2
except Exception:  # pragma: no cover - import guard
    cv2 = None  # type: ignore[assignment]


class SnapshotError(RuntimeError):
    """Raised when a snapshot cannot be written."""


class SnapshotService:
    """Persist fault/ideal JPEG pairs and return typed :class:`ErrorSnapshot` records.

    Files are written to ``output_dir`` and exposed through ``base_url`` (the
    API mounts the upload directory at ``/media/uploads``).
    """

    def __init__(
        self,
        output_dir: Path,
        *,
        base_url: str = "/media/uploads/snapshots",
        jpeg_quality: int = 88,
    ) -> None:
        self._output_dir = output_dir
        self._base_url = base_url.rstrip("/")
        self._jpeg_quality = jpeg_quality
        self._renderer = OverlayRenderer()

    def save_error_snapshot(
        self,
        *,
        fault_frame: Frame,
        fault_timestamp_sec: float,
        fault_code: FaultCode,
        label: str,
        spine_angle_deg: float,
        landmarks: LandmarkMap,
        ideal_frame: Frame | None = None,
        ideal_landmarks: LandmarkMap | None = None,
        ideal_spine_angle_deg: float = 14.0,
    ) -> ErrorSnapshot:
        """Write ``<fault>_<ms>_fault.jpg`` and ``<fault>_<ms>_ideal.jpg``.

        ``ideal_frame`` / ``ideal_landmarks`` come from the cleanest rep in the
        same phase; when omitted, the fault frame is reused as the backdrop so
        the athlete can still compare the rust fault cue with the sage baseline.
        """
        if cv2 is None:
            raise SnapshotError("Saving snapshots requires OpenCV (opencv-python-headless).")
        self._output_dir.mkdir(parents=True, exist_ok=True)
        stamp_ms = int(round(fault_timestamp_sec * 1000))
        stem = f"{fault_code}_{stamp_ms}"
        fault_name = f"{stem}_fault.jpg"
        ideal_name = f"{stem}_ideal.jpg"

        mistake = self._renderer.render(
            fault_frame,
            landmarks,
            status="error",
            hud={"spine": f"TRUNK  {spine_angle_deg:.1f} deg", "cue": "FAULT FRAME"},
        )
        self._write_jpeg(self._output_dir / fault_name, mistake)

        baseline_source = fault_frame if ideal_frame is None else ideal_frame
        baseline = self._renderer.render(
            baseline_source,
            ideal_landmarks or landmarks,
            status="good",
            hud={"spine": f"TRUNK  {ideal_spine_angle_deg:.1f} deg", "cue": "IDEAL BASELINE"},
        )
        self._write_jpeg(self._output_dir / ideal_name, baseline)

        return ErrorSnapshot(
            timestamp_sec=round(fault_timestamp_sec, 3),
            fault_code=fault_code,
            label=label,
            spine_angle_deg=round(spine_angle_deg, 2),
            frame_url=f"{self._base_url}/{fault_name}",
            ideal_frame_url=f"{self._base_url}/{ideal_name}",
        )

    def _write_jpeg(self, path: Path, frame: Frame) -> None:
        if cv2 is None:
            raise SnapshotError("Saving snapshots requires OpenCV (opencv-python-headless).")
        ok = cv2.imwrite(
            str(path), frame, [int(cv2.IMWRITE_JPEG_QUALITY), int(self._jpeg_quality)]
        )
        if not ok:
            raise SnapshotError(f"OpenCV failed to write snapshot: {path}")
