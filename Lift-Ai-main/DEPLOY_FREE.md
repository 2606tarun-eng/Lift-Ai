# Free-tier deployment guide (hackathon)

## Which service to use for what

| Need | Service | Why / limits |
| --- | --- | --- |
| App database + user logs | **Supabase Free** (Postgres) | Real permanent free tier: 500 MB DB, 1 GB storage, 50k MAU. Free projects pause after 1 week of inactivity. This is the primary data store. |
| Analytics warehouse + AI coach | **Snowflake (sponsor trial credits)** | No forever-free tier; consumption-based with trial credits from signup/sponsor. Use for `analytics/sql/*` and `SNOWFLAKE.CORTEX.COMPLETE` coaching. Graceful fallback when unset. |
| Frontend hosting | **Vercel Hobby** | Free, Next.js native, unlimited hobby projects for personal use. |
| Backend hosting | **Render Free web service** | Free, sleeps when idle (first request after sleep is slow). `plan: free` already set in `infra/render.yaml`. |

Everything works locally and in the demo without any of these: Supabase calls are
no-ops when unconfigured and Cortex falls back to Claude/Gemini/template.

## 1. Supabase (do this first)

1. Create a free project at https://database.new
2. In **SQL Editor**, run `backend/app/db/migrations/001_init.sql`, then
   `backend/app/db/migrations/002_analysis_logs.sql`.
3. Settings → API se **Project URL**, **secret key** (nayi UI me `sb_secret_...`,
   purana `service_role`) aur **publishable key** (`sb_publishable_...`, purana
   `anon`) copy karo. Secret key sirf Render/backend me; publishable key
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` me. Frontend ya git me secret key kabhi nahi.
4. Every completed upload writes one compact row to `public.analysis_logs`
   (score, reps, fault codes, insights, counts). Read them with
   `GET /api/v1/logs?user_id=demo-user&limit=20`.

## 2. Snowflake (sponsor, optional)

1. Activate the sponsor/trial account, create a warehouse + database + schema.
2. Set `SNOWFLAKE_ACCOUNT`, `SNOWFLAKE_USER`, `SNOWFLAKE_PASSWORD`,
   `SNOWFLAKE_WAREHOUSE`, `SNOWFLAKE_DATABASE=LIFTGUARD`,
   `SNOWFLAKE_SCHEMA=ANALYTICS` on the backend host.
3. `POST /api/v1/coach/explain` then uses Cortex AI
   (`SNOWFLAKE.CORTEX.COMPLETE`, model from `SNOWFLAKE_CORTEX_MODEL`, default
   `mistral-large2`) and returns `source: "snowflake_cortex"`. Unset = template.
4. Run `analytics/sql/schema.sql` once and schedule
   `analytics/jobs/sync_snowflake.py` if you want warehouse trends.

## 3. Frontend → Vercel

- Import `https://github.com/2606tarun-eng/Lift-Ai` into Vercel.
- **Root Directory:** `Lift-Ai-main/frontend`
- Build command: `npm run build` (auto-detected), output `.next` (auto).
- Env: `NEXT_PUBLIC_API_BASE_URL=https://<your-render-service>.onrender.com`
- Deploy. Alternatively `cd Lift-Ai-main/frontend && npx vercel --prod` after `vercel login`.

## 4. Backend → Render (free)

- New **Blueprint** from the same GitHub repo, Blueprint Path:
  `Lift-Ai-main/infra/render.yaml` (already `plan: free`, `rootDir: backend`).
- Env vars on the service:
  `APP_ENV=production`, `ENABLE_CV_PROCESSING=true`,
  `FRONTEND_ORIGINS=https://<your-vercel-app>.vercel.app`,
  `MAX_UPLOAD_MB=200`, plus Supabase and Snowflake vars from steps 1–2.
- Free services sleep after ~15 min idle; add a free ping (UptimeRobot or a
  GitHub Action hitting `/health` every 10 min) before a live demo.

## 5. Verify after deploy

```
GET  https://<backend>/health
GET  https://<backend>/api/v1/analyze/demo/lumbar_rounding
GET  https://<backend>/api/v1/logs?user_id=demo-user
POST https://<backend>/api/v1/coach/explain   (body = AnalysisResult-shaped JSON)
GET  https://<frontend>/demos/real/rounded.mp4
```

Local equivalents: http://localhost:8000/docs and http://localhost:3000.
