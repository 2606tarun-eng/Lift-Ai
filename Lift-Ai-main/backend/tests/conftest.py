"""Test bootstrap: force deterministic demo-mode settings before the app imports."""

import os

# Environment variables outrank .env values in pydantic-settings, so these keep
# the suite green even when a developer has ENABLE_CV_PROCESSING=true locally.
os.environ["DEMO_MODE"] = "true"
os.environ["ENABLE_CV_PROCESSING"] = "false"
