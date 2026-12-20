# Rounded-back rule: calibration report

**Data:** MyDeadlift (Conanta & Virginia, 2026, CC BY 4.0), 191 side-view single-rep clips:
correct (83), rounded back (54), knees beyond toes (54). The dataset's own `Split` column is used:
131 training clips, 60 testing clips from 2 subjects never used for tuning.

**Rule:** per rep, take the 90th percentile of the median-filtered (window 5) trunk angle
(mid-hip -> mid-shoulder, degrees from upright; can exceed 90 when the shoulders drop below the hips).
Flag the rep as rounded back if it is greater than **84.5 deg**.
The feature and threshold were picked on the training split only (balanced accuracy 0.875).

**Result of `python -m calibration.evaluate_mydeadlift <dataset>` (full app analyzer, landmarks from MediaPipe 0.10.21):**

| Split | Rounded-back reps flagged | False alarms on other classes |
|---|---|---|
| training (131) | 29 / 34 | 9 / 97 |
| testing, unseen subjects (60) | 18 / 20 | 2 / 40 |

Notes:
- 187 of 191 clips are counted as exactly 1 rep. 4 clips get 0 reps: 2 are tracker failures on the knees class,
  and 2 test clips of rounded back (`PB_S07_R16`, `PB_S07_R20`) stop before the lifter reaches lockout, so no rep
  completes. Those 2 are counted as misses above.
- The test set has only 2 subjects, so the interval around these numbers is wide. Expect roughly 85-90% on new lifters,
  not 100%.
- This is a trunk-lean proxy for rounding. MediaPipe has no spine landmarks, so this is not a spinal-curvature measurement.
- Telling "correct" from "knees beyond toes" is NOT supported. Only the rounded-back rule is validated.
