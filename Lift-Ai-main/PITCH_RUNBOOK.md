# Pitch runbook (deadlift, side view)

## Run it (3 terminals not needed: 2 is enough)
```bash
# 1) backend (Python 3.12)
cd backend && python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example ../.env        # ENABLE_CV_PROCESSING=true, add ANTHROPIC_API_KEY if you have one
uvicorn app.main:app --port 8000

# 2) frontend
cd frontend && npm install && npm run dev      # http://localhost:3000 -> Deadlift
```
In the dashboard: **Change Video** to upload a side-on deadlift, or tap **Pre-analysed samples**
(Correct rep / Rounded-back rep). The samples are real pipeline output saved in `frontend/public/demos/real/`
and work with no backend, so use them if the venue Wi-Fi or a live upload misbehaves.

## What is real now
- Upload -> MediaPipe pose tracking -> rep counting -> per-rep rounded-back verdict -> fault frame with skeleton.
- Score = % of detected reps without a rounded-back flag.
- Coaching text from Claude when `ANTHROPIC_API_KEY` is set (it only sees the measured results), else a template.

## What to say (all true)
- "Detects rounded-back deadlifts from a normal side-on phone video."
- "Calibrated on a public 191-video dataset; on 60 held-out clips from 2 unseen lifters it flagged 18/20 rounded-back
  reps with 2 false alarms in 40 other reps." (Cite: Conanta & Virginia, 2026, MyDeadlift, CC BY 4.0.)
- "Form coach, not a medical tool. Squat and bench are next."

## What NOT to claim
- Spine curvature measurement, injury prevention, accuracy on arbitrary lifters or camera angles,
  knees-beyond-toes detection, front view, squat/bench analysis (those screens still show demo data).
- Bar path and the weekly/progress pages are still sample data.

## Known limits
- Needs a side-on camera, full body in frame, one lifter. Clips must include the pull to lockout.
- Live webcam mode and front view are not built.
