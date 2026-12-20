# `src/figma/` — imported Figma Make frontend

The **real LiftGuard AI UI** now lives here. It was imported from the Figma Make
export `code (1).zip` (React 19 + Vite + Tailwind CSS v4, single-file
`src/App.tsx`) and ported into the Next.js App Router. Route files in
`src/app/*` are the only consumers; `src/services/*` and `src/types/*` never
import from this folder.

```
src/figma/
├── tokens.css              # Figma palette/type/radius/shadow tokens (+ legacy aliases)
├── index.ts                # public surface: LiftGuardApp, LiftGuardProvider, types
├── README.md
└── app/
    ├── LiftGuardApp.tsx    # ported Figma App.tsx (all views: loading, select, workspace…)
    └── state.tsx           # LiftGuardProvider + useLiftGuardStore (state shared across routes)
```

Imported assets and other files outside this folder:

| File | Comes from | Purpose |
| --- | --- | --- |
| `public/lifts/*.webp` | `code (1).zip → public/lifts/` | Lift artwork, dashboard footage, error/correct stills |
| `src/app/icon.png` | `code (1).zip → public/favicon.png` | App Router favicon |
| `src/app/globals.css` | merged with `src/index.css` | Maps `tokens.css` → Tailwind v4 utilities |
| `src/app/layout.tsx` | merged font setup | Inter + Barlow Condensed via `next/font/google`, wraps app in `LiftGuardProvider` |
| `src/app/**/page.tsx` | route wrappers | Mount `<LiftGuardApp />` for each route |

## Routes

| Route | View rendered by `LiftGuardApp` (via `usePathname()`) |
| --- | --- |
| `/` | Boot / loading screen → auto-redirects to `/select` after 1.5 s (`router.replace`) |
| `/select` | "Choose your lift" landing (Deadlift, Back Squat, Bench Press) |
| `/dashboard` | Analysis workspace: video stage, demo modes, form summary, auto-pause snapshots |
| `/accessory-coach` | Weakness-based accessory drill cards (save/remove in session) |
| `/progress` | Weekly activity tracker + Strength vs Form trends + monthly projection |
| `/how-it-works` | Three-step explainer |
| `/community` | Sample community topics with filters |

Every page is a lightweight wrapper:

```tsx
import { LiftGuardApp } from "@/figma";

export default function DashboardPage() {
  return <LiftGuardApp />;
}
```

## What was adapted from the Figma export

The UI, markup, Tailwind classes and demo behaviour are unchanged. Only the
host-integration seams were touched:

1. **Routing** — the export's local `path` state, `window.history.pushState`,
   `popstate` listener and `replaceState` redirect were replaced with Next.js
   `usePathname()` + `useRouter()` (`push` / `replace`). The URL is owned by
   Next, so deep links, back/forward and refreshes work.
2. **Shared state** — the original long-lived SPA kept `lift`, `mode`, `time`,
   `clip`, `overlay`, `autoPause`, `particlesOn`, `saved` and `collapsed` in
   `App`. Because Next mounts a separate page per route, that state moved into
   `LiftGuardProvider` (`app/state.tsx`), mounted once in `src/app/layout.tsx`.
   It survives client-side navigation; local-video object URLs are still revoked
   on change/unmount. Dialogs, mobile nav and replay keys stay local to the view.
3. **SSR safety** — `Week` computes its sample dates after mount so static
   prerender and hydration match; the only other browser access is inside
   effects/handlers (particles canvas, timer, dialog `showModal`).
4. **Hydration warning fix** — the trend chart's SVG `<title>` now uses a single
   template string (`{`Week ${i+1}: …`}`) instead of an array of text nodes.
5. **Fonts** — `index.css`'s Google Fonts `@import` became `next/font/google`
   (`Inter`, `Barlow_Condensed`) with CSS variables consumed by `tokens.css`.
6. **Styling** — the export's Tailwind v4 `@theme` tokens moved into
   `tokens.css` and are mapped in `src/app/globals.css`: `bg-obsidian`,
   `bg-rail`, `bg-panel`, `bg-raised`, `border-line`, `border-card-edge`,
   `bg-card-inset`, `text-muted`, `text-chalk`, `text-sage`, `text-rust`,
   `rounded-card`, `shadow-card`, `font-display`, `animate-boot`.
7. **Images** — plain `<img>` from the export is kept (file-level
   `eslint-disable @next/next/no-img-element`); paths remain `/lifts/*.webp`.
8. **Landing brand link** — the one plain `<a href="/select">` became
   `next/link` for client-side navigation.
9. **Analysis Engine layout & ratio** — the three dashboard components
   (`Analysis`, `Insights`, `Snapshots`) use a fixed two-column ratio from `md`
   (768px) upward: `md:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]` (video
   panel ≈ 62%, results column ≈ 38%). The old height-based column width
   (`clamp(462px, 120svh - 303px, 812px)`) and the `6/5` video stage were
   replaced so the layout no longer changes shape with viewport height:
   - the video stage is now `aspect-[16/10] sm:aspect-[16/9]` with `flex-auto`,
     matching the ~2:1 footage so the clip fills the frame instead of sitting
     between large dark bars;
   - the dashboard container is `max-w-[1480px]`, centred, on every page size;
   - both columns stretch to the same height: `Analysis` is
     `flex h-full flex-col`, the results `<aside>` is a flex column,
     `Form Summary` keeps its natural height and `Auto-Pause Snapshots` takes
     the remaining space (`flex-1`), so the bottom edges of the video card and
     the snapshots card always line up;
   - snapshot tiles fill the stretched card (`md:flex-1`, image
     `md:object-cover`), their captions have a fixed `h-9` single-line height so
     both thumbnails stay identical in size;
   - below `lg` the workspace sidebar auto-collapses to its 72px icon rail
     (`useMediaQuery`, manual collapse toggle shown from `lg` up) so the two
     columns fit without stacking; below `md` the three cards stack full-width;
   - status chips/angle badges are `whitespace-nowrap`, and
     `devIndicators: false` in `next.config.ts` keeps the Next dev badge off the
     sidebar's Collapse Menu button.

## Design tokens

`tokens.css` is the single source of truth. The first block is the Figma palette
(now canonical); the "legacy scaffold tokens" block only exists so the original
placeholder components in `src/components/` still resolve their utilities — those
components are no longer mounted by any route.

| Group | Figma tokens | Utilities |
| --- | --- | --- |
| Surfaces | `#101112` obsidian, `#151617` rail, `#22262a` panel, `#2a2e32` raised, `#191c1f` card-inset | `bg-obsidian`, `bg-rail`, `bg-panel`, `bg-raised`, `bg-card-inset` |
| Borders | `#34373a` line, `#41474e` card-edge, `#2b3035` card-active | `border-line`, `border-card-edge`, `bg-card-active` |
| Ink | `#f1f0ed` chalk, `#aeb1b4` muted | `text-chalk`, `text-muted` |
| Cues | `#b3c4a8` sage (positive / neutral), `#e4a193` rust (error) | `text-sage`, `bg-sage`, `text-rust` |
| Type | Inter (`font-sans`), Barlow Condensed (`font-display`) | 14px body, tabular numerals |
| Shape | `1.125rem` radius, layered inset shadow | `rounded-card`, `shadow-card` |
| Motion | `boot` keyframes (loading bar) | `animate-boot` |

No neon, pink or purple tints. Keep sage for positive/neutral cues and rust for
errors when adding UI.

## Data layer status (important)

The Figma export is a **frontend prototype**: the dashboard metrics, demo modes
(`Good Lift`, `Lumbar Rounding`, `Early Hip Rise`), accessory drills, analytics
numbers, community topics, sign-in and settings are the export's own in-memory
sample data. Local videos play in the browser and are not uploaded. That
behaviour is intentionally preserved here.

The shared typed API layer already exists for the next step:

- `src/services/api.ts`: `uploadVideo`, `getJobStatus`, `waitForAnalysis`,
  `fetchDemoAnalysis`, `fetchCoachRecommendations`, `fetchAnalyticsSummary` plus
  offline fixtures. Map Figma's ids at the boundary: `squat → back_squat`,
  `bench → bench_press`, `Good Lift → good_lift`, etc.
- `src/services/supabase.ts`: optional browser client.
- Backend endpoints under `http://localhost:8000/api/v1` (see root README).

## Updating from a newer Figma Make export

1. Copy the new `src/App.tsx` over `app/LiftGuardApp.tsx`.
2. Re-apply the integration edits listed above (top `"use client"` + imports,
   `MODES`/store instead of local state, `usePathname`/`useRouter`, `Week`
   mount guard, `<title>` template string, `Link` on the landing brand).
3. Diff `src/index.css` and `public/` against `tokens.css` / `globals.css` and
   `public/lifts/`; add any new tokens to `tokens.css` first.
4. Run `npm run typecheck && npm run lint && npm run build` in `frontend/`.
