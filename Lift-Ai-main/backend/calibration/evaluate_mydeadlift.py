"""Evaluate the rounded-back rule on the MyDeadlift dataset (Conanta & Virginia, 2026, CC BY 4.0).

Usage (from ``backend/``)::

    python -m calibration.evaluate_mydeadlift /path/to/MyDeadlift_folder [--cache DIR]

The folder must contain ``Extracted_keypoints.csv`` (it provides the official
train/test split) and the three class folders. Pose landmarks are cached as JSON
in ``--cache`` so re-running after a rule change takes seconds.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

from app.cv.biomechanics import ROUNDED_BACK_TRUNK_P90_DEG, BiomechanicsAnalyzer
from app.cv.pose_tracker import PoseDetection, PoseTracker


def _load(video: Path, cache: Path) -> list[PoseDetection]:
    cached = cache / f"{video.stem}.json"
    if not cached.exists():
        with PoseTracker() as tracker:
            dets = list(tracker.track_video(video, sample_fps=15.0))
        cache.mkdir(parents=True, exist_ok=True)
        cached.write_text(
            json.dumps([{"t": d.timestamp_sec, "c": d.confidence, "lm": d.landmarks} for d in dets])
        )
    raw = json.loads(cached.read_text())
    return [
        PoseDetection(r["t"], {k: tuple(v) for k, v in r["lm"].items()}, r["c"]) for r in raw
    ]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("--cache", type=Path, default=Path("calibration/.cache"))
    args = parser.parse_args()

    with (args.dataset / "Extracted_keypoints.csv").open(newline="", encoding="utf-8") as fh:
        meta: dict[str, tuple[str, str]] = {}
        for row in csv.DictReader(fh, delimiter=";"):
            meta[row["Video"]] = (row["Split"], row["Label"])

    stats: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: defaultdict(int))
    rep_hist: dict[int, int] = defaultdict(int)
    for video in sorted(args.dataset.glob("*/*.mp4")):
        split, label = meta[video.name]
        report = BiomechanicsAnalyzer().analyze(_load(video, args.cache))
        flagged = any(v.rounded_back for v in report.rep_verdicts)
        stats[(split, label)]["n"] += 1
        stats[(split, label)]["flagged"] += int(flagged)
        rep_hist[report.rep_count] += 1

    print(f"threshold: p90 trunk angle > {ROUNDED_BACK_TRUNK_P90_DEG} deg")
    print("reps detected per clip (every dataset clip is exactly 1 rep):", dict(sorted(rep_hist.items())))
    for split in ("training", "testing"):
        pos = stats[(split, "punggung_bungkuk")]
        others = [stats[(split, label)] for label in ("gerakan_benar", "lutut_lebih_jari_kaki")]
        fa, n_other = sum(o["flagged"] for o in others), sum(o["n"] for o in others)
        print(
            f"{split:9s} rounded-back flagged {pos['flagged']}/{pos['n']}  "
            f"false alarms {fa}/{n_other} "
            f"(correct-form only: {stats[(split, 'gerakan_benar')]['flagged']}/{stats[(split, 'gerakan_benar')]['n']})"
        )


if __name__ == "__main__":
    main()
