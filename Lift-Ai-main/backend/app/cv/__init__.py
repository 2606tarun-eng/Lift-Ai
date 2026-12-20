"""Computer-vision helpers: MediaPipe Pose tracking, biomechanics, overlays, snapshots.

Heavy dependencies (``mediapipe``, ``opencv-python-headless``, ``numpy``) are
optional at import time. Nothing in this package raises on import when they
are missing, so the FastAPI app boots and serves demo payloads regardless.
"""
