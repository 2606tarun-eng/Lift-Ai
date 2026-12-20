/**
 * Figma Make export - LiftGuard AI frontend.
 *
 * Imported from `code (1).zip` (Figma Make export: React + Tailwind v4).
 * The export lives in `./app/` and stays isolated from API/service logic:
 * route files in `src/app/*` are the only consumers, and nothing in
 * `src/services/*` or `src/types/*` imports from here.
 *
 * - `LiftGuardApp`  - full UI (loading, exercise selection, dashboard, coach,
 *                     progress, how-it-works, community) driven by the Next.js
 *                     `usePathname()` route.
 * - `LiftGuardProvider` - shared workspace state mounted once in the root layout
 *                     so selections survive client-side navigation.
 * - Design tokens live in `../tokens.css` and are mapped in `src/app/globals.css`.
 */

export { default as LiftGuardApp } from "./app/LiftGuardApp";
export { default } from "./app/LiftGuardApp";
export { LIFT_IDS, LiftGuardProvider, MODES, useLiftGuardStore } from "./app/state";
export type { Clip, LiftGuardStore, LiftId, Mode } from "./app/state";
