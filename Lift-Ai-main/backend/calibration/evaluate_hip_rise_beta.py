"""Report how often the BETA early-hip-rise rule flags clips of the MyDeadlift dataset.

IMPORTANT: MyDeadlift has no early-hip-rise labels (classes: correct, rounded back,
knees beyond toes). So this reports FLAG RATES per class, not accuracy. A clip labelled
"correct" may still contain some hip rise, so a flag there is not proven to be wrong.
Sensitivity (does it catch real early hip rise?) is NOT measured.

Usage (from ``backend/``)::

    python -m calibration.evaluate_hip_rise_beta /path/to/MyDeadlift_folder \
        [--cache DIR] [--fps 15] [--budget-sec 240]

Landmarks are cached as JSON in ``--cache``; ``--budget-sec`` stops tracking new
clips after that many seconds so a long run can be resumed by running it again.
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from collections import defaultdict
from pathlib import Path

from app.cv.biomechanics import EARLY_HIP_RISE_RATIO, BiomechanicsAnalyzer
from app.cv.pose_tracker import ANALYSIS_SAMPLE_FPS, PoseDetection, PoseTracker


def _load(video: Path, cache: Path, fps: float) -> list[PoseDetection]:
    cached = cache / f"{video.stem}.json"
    if not cached.exists():
        with PoseTracker() as tracker:
            dets = list(tracker.track_video(video, sample_fps=fps))
        cache.mkdir(parents=True, exist_ok=True)
        cached.write_text(
            json.dumps([{"t": d.timestamp_sec, "c": d.confidence, "lm": d.landmarks} for d in dets])
        )
    raw = json.loads(cached.read_text())
    return [PoseDetection(r["t"], {k: tuple(v) for k, v in r["lm"].items()}, r["c"]) for r in raw]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--cache", type=Path, default=Path("calibration/.cache"))
    parser.add_argument("--fps", type=float, default=ANALYSIS_SAMPLE_FPS)
    parser.add_argument("--budget-sec", type=float, default=240.0)
    args = parser.parse_args()

    with (args.dataset / "Extracted_keypoints.csv").open(newline="", encoding="utf-8") as fh:
        meta = {row["Video"]: (row["Split"], row["Label"]) for row in csv.DictReader(fh, delimiter=";")}

    started = time.time()
    videos = sorted(args.dataset.glob("*/*.mp4"))
    pending = [v for v in videos if not (args.cache / f"{v.stem}.json").exists()]
    for video in pending:
        if time.time() - started > args.budget_sec:
            print(f"time budget reached; {len(pending)} clips were uncached at start. Run again to continue.")
            return
        _load(video, args.cache, args.fps)

    counts: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for video in videos:
        split, label = meta[video.name]
        report = BiomechanicsAnalyzer().analyze(_load(video, args.cache, args.fps))
        status = report.hip_rise_beta.status
        counts[(split, label)]["n"] += 1
        counts[(split, label)][status] += 1

    print(f"BETA early hip rise: flag if hip rise at 20% bar travel > {EARLY_HIP_RISE_RATIO} x bar travel")
    print(f"tracking at {args.fps:g} fps. Flag rate per class (flagged / assessable clips; not assessable in brackets)")
    for split in ("training", "testing"):
        for label in ("gerakan_benar", "lutut_lebih_jari_kaki", "punggung_bungkuk"):
            c = counts[(split, label)]
            assessable = c["flagged"] + c["clear"]
            print(
                f"{split:9s} {label:22s} flagged {c['flagged']:2d}/{assessable:2d}"
                f"   (not assessable: {c['not_assessable']})"
            )


if __name__ == "__main__":
    main()
