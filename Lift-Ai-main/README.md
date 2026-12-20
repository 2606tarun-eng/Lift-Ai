# LiftGuard AI

**AI weightlifting form & strength analysis** — a monorepo for a web app that watches your
Deadlift, Back Squat and Bench Press, tracks spine / hip / bar-path angles through every rep,
auto-pauses the frames where form breaks and prescribes the accessories that fix it.

```
Loading (/) → Exercise Selection (/select) → Analysis Dashboard (/dashboard)
                                              ├─ Smart Accessory Coach (/accessory-coach)
                                              ├─ Progress Analytics (/progress)
                                              ├─ How It Works (/how-it-works)
                                              └─ Community (/community)
```

The web UI is the **Figma Make frontend** imported from `code (1).zip`, ported into the Next.js
App Router under `frontend/src/figma/app/` (details in `frontend/src/figma/README.md`). Every route
in `frontend/src/app/*` is a thin wrapper that mounts `<LiftGuardApp />`; the Figma workspace state
(selected lift, demo mode, timeline position, saved drills, settings) is shared across routes
through `LiftGuardProvider` in the root layout, and Next.js owns the URL via `usePathname()` /
`useRouter()`.

The app runs with **zero credentials**: the Figma prototype's demo scenarios, drill cards and
analytics use its built-in sample data, artwork lives in `frontend/public/lifts/`, and local videos
play in the browser without uploading. The FastAPI backend still serves typed mock payloads
(Deadlift baseline: 120 kg peak, 88% form score, 3/5 reps, lumbar rounding at 0:03) ready to be
wired into the UI through `frontend/src/services/api.ts`.

---

## Architecture summary

```
Next.js (frontend/)  ──typed JSON/multipart──▶  FastAPI (backend/)
      │                                             │
      │ optional Supabase Auth (anon key)           ├─ app/cv/*  MediaPipe Pose (33 pts) + biomechanics + OpenCV overlays/snapshots
      ▼                                             ├─ app/db/*  optional Supabase client + Postgres migration
 Supabase (Postgres)  ──sync_snowflake.py──▶  Snowflake (analytics/sql)
```

| Layer | Location | Responsibility |
| --- | --- | --- |
| Web app | `frontend/` | Next.js 15.5 App Router, React 19, TypeScript (strict), Tailwind CSS v4. The Figma Make UI lives in `src/figma/app/` (`LiftGuardApp` + `LiftGuardProvider`); tokens in `src/figma/tokens.css`; typed services in `src/services/`; shared contracts in `src/types/`; original placeholder components remain in `src/components/` (not mounted). |
| API | `backend/` | FastAPI app (`app/main.py`), CORS from `FRONTEND_ORIGINS`, `/health`, routers under `/api/v1` (`analyze`, `coach`, `analytics`), Pydantic v2 contracts (`app/schemas/lift.py`). |
| Computer vision | `backend/app/cv/` | `pose_tracker.py` (MediaPipe Pose, guarded imports), `biomechanics.py` (angles, phase state machine, rep counter, scoring), `overlay_renderer.py` (sage / amber / rust stick diagram), `snapshots.py` (auto-pause fault + ideal JPEGs). |
| OLTP | `backend/app/db/` | Optional Supabase client and `migrations/001_init.sql` (`profiles`, `lift_sessions`, `rep_metrics`, `error_snapshots`, `accessory_plans`, RLS). |
| Analytics | `analytics/` | Snowflake DDL (`sql/schema.sql`), projection queries (`sql/projections.sql`) and the idempotent Postgres → Snowflake sync job (`jobs/sync_snowflake.py`). |
| Infra | `infra/`, `docker-compose.yml` | Render blueprint, Vercel config, GitHub Actions CI, local Docker stack. |
| Docs | `docs/architecture.md` | Data flow, contracts, deployment topology, TODO boundaries. |

**Theme:** design tokens imported from the Figma Make export (`frontend/src/figma/tokens.css`):
matte obsidian `#101112`, rail `#151617`, panel `#22262a`, raised `#2a2e32`, inset `#191c1f`,
hairline `#34373a` / `#41474e`, chalk ink `#f1f0ed`, muted `#aeb1b4`. Muted **sage** `#b3c4a8` is
reserved for positive / neutral form cues and muted **rust** `#e4a193` for error cues. Inter +
Barlow Condensed; no neon, pink or purple.

### Monorepo map

```
liftguard-ai/
├── README.md · docker-compose.yml · .env.example · .gitignore
├── frontend/            Next.js app: src/app (route wrappers), src/figma/app (imported Figma Make
│                        UI + shared store), src/components (legacy placeholders), src/services, src/types
├── backend/             FastAPI app (app/api/routes, app/cv, app/schemas, app/db, tests)
├── analytics/           Snowflake SQL + sync job
├── infra/               render.yaml · vercel.json · .github/workflows/ci.yml
└── docs/                architecture.md
```

---

## Quick start (local, no Docker)

**Prerequisites:** Node.js ≥ 20.9 (22 LTS recommended), Python **3.12** (MediaPipe 0.10.x
wheels; Docker/CI/Render all use 3.12). If you don't have Python 3.12, [`uv`](https://docs.astral.sh/uv/)
can fetch it with `uv venv --python 3.12 .venv`.

### 1. Configure environment (optional for demo mode)

**Windows PowerShell**

```powershell
cd liftguard-ai
Copy-Item .env.example .env
```

**macOS / Linux**

```bash
cd liftguard-ai
cp .env.example .env
```

The backend reads the repo-root `.env`; every value is optional (defaults: demo mode on, CV off,
CORS for `http://localhost:3000`). Next.js only reads env files inside `frontend/` — the defaults
in `src/services/api.ts` already target `http://localhost:8000`, so no frontend env file is
required. To override, create `frontend/.env.local` with the `NEXT_PUBLIC_*` lines from
`.env.example`.

### 2. Run the backend — terminal 1

**Windows PowerShell**

```powershell
cd liftguard-ai\backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

> If `py -3.12` is unavailable, use `uv venv --python 3.12 .venv` instead of the first two lines.
> If PowerShell blocks activation (`running scripts is disabled`), run
> `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` for this session, or skip activation
> and call `.\.venv\Scripts\python.exe -m pip install -r requirements.txt` and
> `.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000` directly.

**macOS / Linux**

```bash
cd liftguard-ai/backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Check it: <http://localhost:8000/health> · Swagger UI at <http://localhost:8000/docs>.

### 3. Run the frontend — terminal 2

**Windows PowerShell**

```powershell
cd liftguard-ai\frontend
npm install
npm run dev
```

**macOS / Linux**

```bash
cd liftguard-ai/frontend
npm install
npm run dev
```

Open <http://localhost:3000> — the loading screen continues to `/select`, then `/dashboard`.

### 4. Demo assets

The Figma dashboard uses reference artwork already shipped in `frontend/public/lifts/*.webp`
(dashboard footage, error/correct stills and lift cards) and lets you play a local video file in the
browser. `frontend/public/demos/` is only for the optional backend demo clips
(`good_lift.mp4`, `lumbar_rounding.mp4`, `early_hip_rise.mp4` — see
`frontend/public/demos/README.md`) used when wiring the API demo payloads into the UI.

---

## API reference (prefix `/api/v1`)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` (no prefix) | Liveness + feature-flag snapshot. |
| `POST` | `/api/v1/analyze/upload` | Multipart upload (`file`, `exercise`, `target_reps`, `peak_weight_kg`). Returns `202 { job_id, status }`. With CV off the job completes immediately with a mock `AnalysisResult`. |
| `GET` | `/api/v1/analyze/{job_id}` | Job polling → `{ job_id, status, result, error }`. |
| `GET` | `/api/v1/analyze/demo/{demo_case}` | `good_lift` · `lumbar_rounding` · `early_hip_rise` → `AnalysisResult`. |
| `POST` | `/api/v1/coach/recommendations` | `{ exercise, fault_codes[] }` → `{ exercise, drills[] }`. Maps `weak_slack_pull` → Slack Pull Drills, `lumbar_rounding` → Back Extensions 3x12, `early_hip_rise` → Romanian Deadlifts 3x8, `lockout_stall` → Rack Pulls 4x5. |
| `GET` | `/api/v1/analytics/summary?exercise=deadlift` | Weekly Mon–Sun consistency, 8-week dual trend (kg + form %), monthly projection. |

Interactive docs: <http://localhost:8000/docs>.

---

## Tests, lint and typecheck

**Backend** (from `backend/`, venv active):

```powershell
ruff check app tests
pytest -q
```

**Analytics job** (from repo root):

```powershell
python -m py_compile analytics/jobs/sync_snowflake.py
```

**Frontend** (from `frontend/`):

```powershell
npm run lint
npm run typecheck
npm run build
```

CI (`infra/.github/workflows/ci.yml`) runs exactly these checks. GitHub only loads workflows from
`<repo-root>/.github/workflows/`, so copy it there when you initialise git at `liftguard-ai/`:

```powershell
New-Item -ItemType Directory -Force .github\workflows | Out-Null
Copy-Item infra\.github\workflows\ci.yml .github\workflows\ci.yml
```

```bash
mkdir -p .github/workflows && cp infra/.github/workflows/ci.yml .github/workflows/ci.yml
```

---

## Docker Compose

```bash
docker compose up --build                     # backend only  → http://localhost:8000
docker compose --profile frontend up --build  # backend + web → http://localhost:3000
```

The stack reads the repo-root `.env` when present and falls back to demo-mode defaults.

---

## Data plane setup (when you are ready for real data)

1. **Supabase** — create a project, run `backend/app/db/migrations/001_init.sql` in the SQL editor
   (tables, RLS policies, profile trigger), then fill `SUPABASE_*` in `.env`.
2. **Snowflake** — run `analytics/sql/schema.sql`, fill `SNOWFLAKE_*` in `.env`, then:
   ```bash
   python analytics/jobs/sync_snowflake.py --dry-run          # read Postgres only, log counts
   python analytics/jobs/sync_snowflake.py --lookback-hours 72 # idempotent MERGE into Snowflake
   ```
3. **Real CV** — with the backend requirements installed, set `ENABLE_CV_PROCESSING=true` and
   uploads run MediaPipe Pose → biomechanics → OpenCV snapshots (still a starter pipeline: see the
   TODO markers in `backend/app/cv/` and `backend/app/api/routes/analyze.py`).
4. **Analytics API** — replace the fixtures in `backend/app/api/routes/analytics.py` with the
   queries from `analytics/sql/projections.sql`.

---

## Deployment

| Piece | Where | Notes |
| --- | --- | --- |
| Frontend | Vercel | Set the project Root Directory to `frontend`; copy `infra/vercel.json` to `frontend/vercel.json` (or paste its settings). Env: `NEXT_PUBLIC_API_BASE_URL` = Render URL. |
| Backend | Render | Create a Blueprint from `infra/render.yaml` (set Blueprint Path to `infra/render.yaml`). Fill `sync: false` secrets; set `FRONTEND_ORIGINS` to your Vercel origins. |
| Warehouse | Snowflake | Run `analytics/sql/schema.sql`; schedule `sync_snowflake.py` (cron job / GitHub Actions). |

---

## Design tokens & Figma frontend

- `frontend/src/figma/app/LiftGuardApp.tsx` is the ported Figma Make `App.tsx` (all screens,
  unchanged markup/Tailwind classes/demo behaviour); `state.tsx` holds `LiftGuardProvider` +
  `useLiftGuardStore` for state shared across routes.
- `frontend/src/figma/tokens.css` is the single source of truth for the Figma palette, typography,
  radius and elevation (plus legacy aliases for the unused placeholder components).
- `frontend/src/app/globals.css` maps those tokens into Tailwind v4 utilities (`bg-obsidian`,
  `bg-rail`, `bg-panel`, `bg-raised`, `border-line`, `border-card-edge`, `bg-card-inset`,
  `text-muted`, `text-chalk`, `text-sage`, `text-rust`, `rounded-card`, `shadow-card`,
  `font-display`, `animate-boot`, …).
- `frontend/src/app/<route>/page.tsx` are thin wrappers mounting `<LiftGuardApp />`; services and
  types never import from `src/figma/`.
- Fonts (Inter + Barlow Condensed) are self-hosted through `next/font/google` in
  `frontend/src/app/layout.tsx`.
- How the import was done and how to update it from a newer export: `frontend/src/figma/README.md`.

## Documentation

- `docs/architecture.md` — data flow, contracts, persistence model, deployment, failure modes and
  TODO boundaries.
- `frontend/src/figma/README.md` — imported Figma Make frontend, adaptations and update checklist.
- `frontend/public/demos/README.md` — optional backend demo clips and snapshot stills.

## Notes

- `liftguard-ai/` is the monorepo root created inside the current working directory.
- Frontend dependencies are pinned in `frontend/package.json` / `frontend/package-lock.json`
  (Next.js 15.5.31 — patched 15.x line — with React 19.1 and Tailwind CSS v4).
- `frontend/Dockerfile`, `frontend/eslint.config.mjs`, `backend/pyproject.toml`, `backend/tests/`
  and `.dockerignore` files are support files added beyond the required tree so Docker Compose,
  `npm run lint` and CI work out of the box.
- Python packages are pinned for Python 3.12 (MediaPipe 0.10.21 + NumPy 1.26.4).
