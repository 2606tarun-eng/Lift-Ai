"""OpenCV stick-diagram overlay renderer using sage / amber / rust cue colours."""

from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Final

from app.schemas.lift import FrameStatus, LiftPhase

try:  # Optional heavy dependency
    import cv2
except Exception:  # pragma: no cover - import guard
    cv2 = None  # type: ignore[assignment]

if TYPE_CHECKING:
    import numpy as np
    from numpy.typing import NDArray

    Frame = NDArray[np.uint8]
else:
    Frame = Any

LandmarkMap = Mapping[str, tuple[float, float, float]]
BGR = tuple[int, int, int]

# BGR constants mirroring frontend/src/figma/tokens.css.
COLOR_SAGE: Final[BGR] = (139, 168, 143)  # #8FA88B - good / neutral cue
COLOR_AMBER: Final[BGR] = (104, 155, 185)  # #B99B68 - watch zone
COLOR_RUST: Final[BGR] = (80, 100, 187)  # #BB6450 - error cue
COLOR_CHALK: Final[BGR] = (236, 241, 242)  # #F2F1EC - text / HUD
COLOR_OBSIDIAN: Final[BGR] = (11, 10, 9)  # #090A0B - outlines / HUD backing

STATUS_COLORS: Final[dict[FrameStatus, BGR]] = {
    "good": COLOR_SAGE,
    "warning": COLOR_AMBER,
    "error": COLOR_RUST,
}

SKELETON_CONNECTIONS: Final[tuple[tuple[str, str], ...]] = (
    ("left_shoulder", "right_shoulder"),
    ("left_hip", "right_hip"),
    ("left_shoulder", "left_hip"),
    ("right_shoulder", "right_hip"),
    ("left_shoulder", "left_elbow"),
    ("left_elbow", "left_wrist"),
    ("right_shoulder", "right_elbow"),
    ("right_elbow", "right_wrist"),
    ("left_hip", "left_knee"),
    ("left_knee", "left_ankle"),
    ("right_hip", "right_knee"),
    ("right_knee", "right_ankle"),
)


class OverlayRendererError(RuntimeError):
    """Raised when rendering is requested without OpenCV installed."""


class OverlayRenderer:
    """Draw a status-coloured pose skeleton and optional HUD onto video frames."""

    def __init__(
        self,
        *,
        line_thickness: int = 3,
        joint_radius: int = 5,
        hud_opacity: float = 0.72,
    ) -> None:
        self._line_thickness = line_thickness
        self._joint_radius = joint_radius
        self._hud_opacity = hud_opacity

    @staticmethod
    def dependencies_available() -> bool:
        """Return True when OpenCV can be imported."""
        return cv2 is not None

    @staticmethod
    def color_for_status(status: FrameStatus) -> BGR:
        """Sage for good, amber for warning, rust for error."""
        return STATUS_COLORS[status]

    def render(
        self,
        frame: Frame,
        landmarks: LandmarkMap,
        *,
        status: FrameStatus = "good",
        phase: LiftPhase | None = None,
        hud: Mapping[str, str] | None = None,
        show_joints: bool = True,
    ) -> Frame:
        """Return an annotated copy of ``frame`` (BGR ``uint8`` ndarray).

        ``landmarks`` uses normalised MediaPipe coordinates (0..1 for x/y). An
        optional ``head`` key is drawn as a ring for the UI's synthetic poses.
        """
        if cv2 is None:
            raise OverlayRendererError(
                "Overlay rendering requires OpenCV (opencv-python-headless)."
            )
        canvas = frame.copy()
        height, width = canvas.shape[:2]
        color = self.color_for_status(status)

        def to_pixel(name: str) -> tuple[int, int] | None:
            value = landmarks.get(name)
            if value is None:
                return None
            px = int(round(max(0.0, min(1.0, value[0])) * width))
            py = int(round(max(0.0, min(1.0, value[1])) * height))
            return px, py

        # Bones: dark under-stroke keeps the cue colour legible on any footage.
        for start_name, end_name in SKELETON_CONNECTIONS:
            start, end = to_pixel(start_name), to_pixel(end_name)
            if start is None or end is None:
                continue
            cv2.line(canvas, start, end, COLOR_OBSIDIAN, self._line_thickness + 2, cv2.LINE_AA)
            cv2.line(canvas, start, end, color, self._line_thickness, cv2.LINE_AA)

        if show_joints:
            joint_names = {name for edge in SKELETON_CONNECTIONS for name in edge}
            for name in sorted(joint_names):
                point = to_pixel(name)
                if point is None:
                    continue
                cv2.circle(canvas, point, self._joint_radius + 1, COLOR_OBSIDIAN, -1, cv2.LINE_AA)
                cv2.circle(canvas, point, self._joint_radius, color, -1, cv2.LINE_AA)

        head = to_pixel("head")
        if head is not None and show_joints:
            cv2.circle(canvas, head, int(width * 0.020), COLOR_OBSIDIAN, -1, cv2.LINE_AA)
            cv2.circle(
                canvas, head, int(width * 0.016), color, max(1, self._line_thickness - 1), cv2.LINE_AA
            )

        if hud or phase:
            self._draw_hud(canvas, hud or {}, phase, color)
        return canvas

    def _draw_hud(
        self,
        canvas: Frame,
        hud: Mapping[str, str],
        phase: LiftPhase | None,
        accent: BGR,
    ) -> None:
        """Blend a translucent obsidian HUD panel into the top-left corner."""
        assert cv2 is not None
        _, width = canvas.shape[:2]
        lines: list[str] = []
        if phase:
            lines.append(f"PHASE  {phase.replace('_', ' ').upper()}")
        lines.extend(str(value) for value in hud.values())
        if not lines:
            return

        scale = max(0.5, min(1.0, width / 1280.0))
        thickness = max(1, int(round(2 * scale)))
        line_height = int(round(30 * scale))
        padding = int(round(14 * scale))
        text_widths = [
            cv2.getTextSize(line, cv2.FONT_HERSHEY_SIMPLEX, scale, thickness)[0][0]
            for line in lines
        ]
        box_width = max(text_widths) + padding * 2
        box_height = line_height * len(lines) + padding * 2

        overlay = canvas.copy()
        cv2.rectangle(
            overlay,
            (padding, padding),
            (padding + box_width, padding + box_height),
            COLOR_OBSIDIAN,
            -1,
        )
        cv2.addWeighted(
            overlay, self._hud_opacity, canvas, 1.0 - self._hud_opacity, 0.0, canvas
        )
        cv2.rectangle(
            canvas,
            (padding, padding),
            (padding + box_width, padding + box_height),
            accent,
            1,
            cv2.LINE_AA,
        )
        for index, line in enumerate(lines):
            baseline_y = padding * 2 + line_height * index + int(line_height * 0.62)
            cv2.putText(
                canvas,
                line,
                (padding * 2, baseline_y),
                cv2.FONT_HERSHEY_SIMPLEX,
                scale,
                COLOR_CHALK,
                thickness,
                cv2.LINE_AA,
            )
