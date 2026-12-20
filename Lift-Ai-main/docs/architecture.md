# LiftGuard AI — Architecture

## 1. System at a glance

LiftGuard AI is a five-stage pipeline hidden behind a calm monochrome UI:
**Next.js → FastAPI → MediaPipe/OpenCV → Supabase → Snowflake**.

```mermaid
flowchart LR
    subgraph Browser["Browser (Vercel)"]
        FE["Next.js App Router route wrappers\nfrontend/src/app/*/page.tsx"]
        FIG["Imported Figma Make UI\nfrontend/src/figma/app/*\nLiftGuardApp + LiftGuardProvider\n(tokens.css · public/lifts)"]
        SVC["Typed services (wiring point)\nservices/api.ts · supabase.ts"]
        FE --> FIG
        FIG -. "next step: demo / coach / analytics" .-> SVC
    end

    subgraph API["FastAPI (Render / Docker)"]
        MAIN["app/main.py\nCORS · /health · /api/v1"]
        AN["routes/analyze.py"]
        CO["routes/coach.py"]
        ANA["routes/analytics.py"]
        CV["app/cv/*\npose_tracker · biomechanics\noverlay_renderer · snapshots"]
        DB["app/db/client.py"]
        MAIN --> AN & CO & ANA
        AN -. "ENABLE_CV_PROCESSING=true" .-> CV
        AN -. "optional" .-> DB
    end

    subgraph Data["Data plane"]
        SB[("Supabase\nPostgres + Auth + Storage\nlift_sessions · rep_metrics\nerror_snapshots · accessory_plans")]
        SF[("Snowflake\nLIFTGUARD.ANALYTICS\ndim_exercises · fact_lift_sessions\nfact_rep_metrics · fact_error_events")]
        JOB["analytics/jobs/sync_snowflake.py\nidempotent MERGE sync"]
    end

    SVC -- "JSON / multipart\n/api/v1/*" --> MAIN
    SVC -. "optional auth + reads\n(anon key)" .-> SB
    DB -- "service-role writes\n(TODO boundary)" --> SB
    SB -- "incremental read\nupdated_at >= now - lookback" --> JOB
    JOB -- "MERGE upserts" --> SF
    ANA -- "projections.sql\n(demo fixture until wired)" --> SF
```

## 2. Request flows

### 2.1 Loading → exercise selection → dashboard (Figma Make UI)

The real UI is the Figma Make export imported from `code (1).zip` and ported to
`frontend/src/figma/app/` (`LiftGuardApp.tsx` + `state.tsx`). Each Next.js route
is a thin server wrapper that mounts `<LiftGuardApp />`, and the root layout
wraps every page in `<LiftGuardProvider>`.

1. `/` mounts the boot screen ("Initializing MediaPipe Pose & Biomechanics
   Engine..."), draws the `animate-boot` bar and calls `router.replace('/select')`
   after 1.5 s. The Continue button calls `go('/select')`.
2. `/select` renders the "Choose your lift" landing (Deadlift, Back Squat,
   Bench Press artwork from `public/lifts/*.webp`). Choosing a lift updates the
   shared store (`liftId`, resets `time`/`clip`) and pushes `/dashboard`.
3. Workspace routes (`/dashboard`, `/accessory-coach`, `/progress`,
   `/how-it-works`, `/community`) share the sidebar/top-bar shell from the Figma
   export. `LiftGuardApp` picks the active view from `usePathname()`; navigation
   uses `useRouter().push()`, so deep links, refresh and back/forward work.
4. `LiftGuardProvider` (mounted once in `src/app/layout.tsx`) keeps the state
   that must survive route changes: `liftId`, `mode`, `time`, `clip`, `overlay`,
   `autoPause`, `particlesOn`, `saved`, `collapsed`. Local-video object URLs are
   revoked on change/unmount; dialogs, mobile nav and replay keys stay local.
5. The UI currently uses the Figma prototype's own demo data model (three demo
   modes, illustrative pose metrics, sample drills/analytics/community, demo
   profile) and plays user-selected videos locally without uploading. Demo
   footage artwork is served from `public/lifts/`.
6. Wiring point for real data: map Figma ids to the shared contracts
   (`squat → back_squat`, `bench → bench_press`, `Good Lift → good_lift`, …) and
   call `services/api.ts` (`getDemoAnalysisWithFallback`,
   `getCoachRecommendationsWithFallback`, `getAnalyticsSummaryWithFallback`,
   `uploadVideo` + `waitForAnalysis`). The backend flows in 2.2-2.4 already
   serve the matching typed payloads.

> The earlier placeholder components in `frontend/src/components/` (`VideoBox`,
> `ErrorSnapshots`, `Sidebar`, …) and the localStorage-based demo fetch are no
> longer mounted; they remain in the repo as a reference/API example.

### 2.2 Upload → analysis job

```
POST /api/v1/analyze/upload  (multipart: file, exercise, target_reps, peak_weight_kg)
  → 202 { job_id, status: "queued" | "completed" }
GET  /api/v1/analyze/{job_id}
  → 200 { job_id, status, result: AnalysisResult | null, error }
```

- **`ENABLE_CV_PROCESSING=false` (default):** the upload is extension-checked,
  streamed to `UPLOAD_DIR`, size-limited (`MAX_UPLOAD_MB`), then discarded and
  answered with a completed mock job modelled on the Deadlift example
  (120 kg peak, 88% form score, 3/5 reps, lumbar rounding at 0:03).
- **`ENABLE_CV_PROCESSING=true`:** the file is kept, a background task runs
  `PoseTracker.track_video` → `BiomechanicsAnalyzer.analyze` →
  `SnapshotService.save_error_snapshot` (OpenCV overlay JPEGs under
  `UPLOAD_DIR/snapshots`, served at `/media/uploads/snapshots/...`), and the job
  completes with a real `AnalysisResult`. Missing CV packages fail the job with
  a readable error instead of crashing the API.
- Job records live in an in-memory, lock-protected dictionary capped at 128
  entries. **TODO(prod):** move job state to Redis/Postgres and run CV in a
  dedicated worker queue; calibrate `pixels_per_meter` (plate diameter or
  athlete height), detect bar load from plates and render an annotated video.

### 2.3 Smart Accessory Coach

`POST /api/v1/coach/recommendations` accepts `{ exercise, fault_codes[] }` and
returns de-duplicated `AccessoryDrill`s in pull order (floor → lockout):

| Fault code | Drill | Sets × reps |
| --- | --- | --- |
| `weak_slack_pull` | Slack Pull Drills | 4x4 |
| `lumbar_rounding` | Back Extensions | 3x12 |
| `early_hip_rise` | Romanian Deadlifts | 3x8 |
| `lockout_stall` | Rack Pulls | 4x5 |

`/accessory-coach` pre-selects the faults implied by the demo case in view and
lets the athlete toggle any code; the offline fallback mirrors the catalog.

### 2.4 Progress analytics

`GET /api/v1/analytics/summary?exercise=deadlift` returns `AnalyticsSummary`:
headline metrics, Mon–Sun `weekly_days`, eight `trend_points` (peak kg + form
score %) and `projected_next_month_kg`. Until Snowflake credentials are wired,
the endpoint serves typed fixtures. The SQL it is designed against lives in
`analytics/sql/projections.sql`:

1. **Weekly consistency** — expand the current Monday-based week to seven rows
   and flag days with at least one session.
2. **Dual trend** — weekly `MAX(peak_weight_kg)` and `AVG(form_score_pct)` over
   the last eight weeks.
3. **Monthly projection** — OLS fit (`REGR_SLOPE` / `REGR_INTERCEPT`) over the
   eight weekly peaks, projected four weeks ahead.
4. **Form delta** — current four weeks vs the previous four weeks.

### 2.5 Supabase → Snowflake sync

`analytics/jobs/sync_snowflake.py` reads sessions with
`updated_at >= now() - lookback` from `SUPABASE_DB_URL` (psycopg, dict rows),
normalises timestamps to naive UTC, and MERGEs into Snowflake in dependency
order: `dim_exercises` → `fact_lift_sessions` → `fact_rep_metrics` →
`fact_error_events`. Every write is keyed on stable ids, so retries and
overlapping lookback windows are safe. `--dry-run` reads Postgres only.

## 3. Shared data contracts

`backend/app/schemas/lift.py` (Pydantic v2, `extra="forbid"`) and
`frontend/src/types/index.ts` are aligned field-for-field on the snake_case
wire format:

- **Enums:** `ExerciseType`, `LiftPhase`, `DemoCase`, `FaultCode`,
  `FrameStatus`, `JobStatus`, `Weekday`.
- **Core models:** `PoseFrame`, `ErrorSnapshot`, `AnalysisResult`,
  `AccessoryDrill`, `WeeklyDay`, `TrendPoint`, `AnalyticsSummary`.
- **Transport envelopes:** `UploadAccepted`, `JobStatusResponse`,
  `CoachRecommendationRequest/Response`, `HealthResponse`.

Changing a field means changing both files in the same commit; the backend
tests assert the flagship payloads so drift fails CI.

## 4. Persistence model

| Postgres (`001_init.sql`) | Snowflake (`schema.sql`) | Grain |
| --- | --- | --- |
| `profiles` | — (auth lives in Supabase) | one row per auth user |
| `lift_sessions` | `fact_lift_sessions` + `dim_exercises` | one analysed set |
| `rep_metrics` | `fact_rep_metrics` | one sampled pose frame |
| `error_snapshots` | `fact_error_events` | one paused fault event |
| `accessory_plans` | — (operational, not analytics) | one coach plan per session |

Postgres tables enable Row Level Security keyed on `auth.uid()`; the backend
uses the service-role key for server-side writes (bypasses RLS). The sync job
reads through `SUPABASE_DB_URL` with a read-only role in production.

## 5. Theme & Figma isolation

- The imported Figma Make UI lives only in `frontend/src/figma/app/`
  (`LiftGuardApp.tsx`, `state.tsx`) and is mounted from the thin wrappers in
  `src/app/<route>/page.tsx`. `src/app/layout.tsx` mounts `LiftGuardProvider`.
  Services and types never import from `src/figma/`.
- Raw design tokens live only in `frontend/src/figma/tokens.css` (Figma palette:
  obsidian `#101112`, rail `#151617`, panel `#22262a`, raised `#2a2e32`, inset
  `#191c1f`, line `#34373a`, card-edge `#41474e`, chalk `#f1f0ed`, muted
  `#aeb1b4`, sage `#b3c4a8`, rust `#e4a193`); Tailwind v4 maps them in
  `src/app/globals.css` (`bg-panel`, `bg-rail`, `border-line`, `text-muted`,
  `text-sage`, `text-rust`, `rounded-card`, `shadow-card`, `font-display`,
  `animate-boot`, …). Legacy scaffold tokens stay mapped for the unused
  placeholder components.
- Typography: Inter (`font-sans`, 14px base, tabular numerals) and Barlow
  Condensed (`font-display`) self-hosted via `next/font/google` in the root
  layout, with CSS variables consumed by `tokens.css`.
- Palette discipline: monochrome matte surfaces, chalk ink, hairline borders.
  Sage = positive or neutral form cue, rust = error cue. No neon, pink or purple.
- Static assets: `frontend/public/lifts/*.webp` (artwork/footage stills) and
  `frontend/src/app/icon.png` come from the Figma export zip.

## 6. Deployment topology

| Component | Target | Notes |
| --- | --- | --- |
| Frontend | Vercel (`infra/vercel.json`) | Root directory `frontend`, `NEXT_PUBLIC_API_BASE_URL` → Render URL |
| Backend | Render (`infra/render.yaml`) | Docker-free Python runtime, health check `/health`, `FRONTEND_ORIGINS` set to Vercel origins |
| Database / Auth / Storage | Supabase | Run `001_init.sql` in the SQL editor |
| Warehouse | Snowflake | Run `analytics/sql/schema.sql`; schedule `sync_snowflake.py` (Render cron job / GitHub Actions) |
| Local | `docker-compose.yml` | Backend by default; add `--profile frontend` for the web app |

## 7. Failure modes & safeguards

- **Figma demo mode** → the UI runs entirely on the Figma export's built-in
  sample data, so the frontend works even when the API is not running.
- **Missing artwork** → `LiftImage` in the Figma UI falls back to an icon
  placeholder; local video files that cannot be decoded show a readable error.
- **API unreachable (once wired)** → `services/api.ts` `…WithFallback` helpers
  return offline fixtures identical to the backend demo payloads.
- **CV stack missing** → `app/cv/*` imports are guarded; only enabling
  `ENABLE_CV_PROCESSING=true` and calling the pipeline raises.
- **Supabase / Snowflake unset** → `db/client.py` returns `None`; the sync job
  exits with code 2 and a list of missing variables.
- **Oversized or wrong-type uploads** → rejected before any heavy processing
  (415 / 413 / 400) and temp files are removed.

## 8. TODO boundaries (where real credentials & models plug in)

1. `backend/app/cv/*` — calibrate thresholds, adopt the MediaPipe Tasks
   `PoseLandmarker`, render annotated output video, infer bar load.
2. `backend/app/api/routes/analyze.py` — move jobs to a queue/worker, store
   clips in Supabase Storage and call `persist_analysis_result`.
3. `backend/app/db/client.py` — implement the transactional insert pipeline.
4. `backend/app/api/routes/analytics.py` — replace fixtures with Snowflake
   queries from `analytics/sql/projections.sql` (cache per user + exercise).
5. `frontend/src/services/supabase.ts` — add auth + session helpers once
   Supabase Auth is enabled.
6. `frontend/src/figma/app/LiftGuardApp.tsx` — replace the Figma prototype's
   sample data (`lifts`, `getSummary`, `drills`, `Analytics`, community topics,
   demo profile) with `services/api.ts` calls and Supabase sessions; the demo
   branches can stay as the offline fallback. See `frontend/src/figma/README.md`.
