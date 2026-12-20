# Demo clips

Drop the three Live Demo Mode clips in this folder (served from `/demos/<name>.mp4`):

| File | Demo case | What it shows | Expected payload |
| --- | --- | --- | --- |
| `good_lift.mp4` | `good_lift` | Five clean deadlift reps with a neutral spine and vertical bar path. | 96% form score, 120 kg peak, 5/5 reps, no paused faults. |
| `lumbar_rounding.mp4` | `lumbar_rounding` | Lumbar angle collapses during the slack pull of rep 2 (paused at **0:03**). | 88% form score, 120 kg peak, 3/5 reps, `lumbar_rounding` snapshot at 3.0 s. |
| `early_hip_rise.mp4` | `early_hip_rise` | Hips shoot up before the bar leaves the floor during rep 2 (paused at **0:03.6**). | 81% form score, 120 kg peak, 4/5 reps, `early_hip_rise` snapshot at 3.6 s. |

## Optional snapshot stills

`ErrorSnapshots` first tries the URLs returned in the payload:

- `public/demos/snapshots/lumbar_rounding_fault.jpg` + `lumbar_rounding_ideal.jpg`
- `public/demos/snapshots/early_hip_rise_fault.jpg` + `early_hip_rise_ideal.jpg`

When a still is missing, the component falls back to a vector stick-diagram
comparison, so the app is fully usable without any media assets.

## Notes

- Clips are **not** required to run the app: `VideoBox` detects a missing file
  and plays the same pose timeline as a simulated stage, driven by the typed
  `frames` array from the API.
- Recommended encoding: H.264 MP4, 1280x720 or 1920x1080, 24-30 fps, side-on
  camera roughly 3 m from the lifter, 8-12 seconds per clip.
- Large clips can be tracked with Git LFS, e.g.
  `git lfs track "frontend/public/demos/*.mp4"`.
- Uploaded user videos never live here - the backend stores them in
  `backend/tmp/uploads` (gitignored) and serves them from `/media/uploads`.
