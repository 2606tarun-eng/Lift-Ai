"use client";

/**
 * Shared workspace state for the imported Figma Make frontend.
 *
 * The original Figma export kept everything in one long-lived SPA component.
 * In Next.js App Router each route mounts its own page, so the state that must
 * survive navigation (selected lift, demo mode, timeline position, saved drills,
 * settings, collapsed sidebar) lives in this provider mounted once in
 * `src/app/layout.tsx`. Pure view state (dialogs, mobile nav) stays local.
 */

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { AnalysisResult } from "@/types";

/** Demo modes from the Figma export (Good Lift / Lumbar Rounding / Early Hip Rise). */
export const MODES = ["Good Lift", "Lumbar Rounding", "Early Hip Rise"] as const;
export type Mode = (typeof MODES)[number];

/** Figma exercise ids (mapped to shared contract ids in `@/types` when wiring the API). */
export const LIFT_IDS = ["deadlift", "squat", "bench"] as const;
export type LiftId = (typeof LIFT_IDS)[number];

/** A user-selected local video playing from an object URL (never uploaded). */
export type Clip = { name: string; url: string };

export type AnalysisStatus = "idle" | "analyzing" | "done" | "error";

/** Which model (or the deterministic template) wrote the coaching cue. */
export type CoachSource = "snowflake_cortex" | "snowflake_cortex" | "claude" | "gemini" | "template";
export type CoachText = { text: string; source: CoachSource };

export interface LiftGuardStore {
  analysis: AnalysisResult | null;
  setAnalysis: (analysis: AnalysisResult | null) => void;
  analysisStatus: AnalysisStatus;
  setAnalysisStatus: (status: AnalysisStatus) => void;
  analysisError: string;
  setAnalysisError: (message: string) => void;
<<<<<<< HEAD
  coach: CoachText | null;
  setCoach: (coach: CoachText | null) => void;
=======
  coach: { text: string; source: "gemini" | "template" } | null;
  setCoach: (coach: { text: string; source: "gemini" | "template" } | null) => void;
>>>>>>> 54fc4c1 (Switch coaching to Gemini via AICredits)
  liftId: LiftId;
  setLiftId: (id: LiftId) => void;
  mode: Mode;
  setMode: (mode: Mode) => void;
  time: number;
  setTime: (time: number) => void;
  clip: Clip | null;
  setClip: (clip: Clip | null) => void;
  overlay: boolean;
  setOverlay: (on: boolean) => void;
  autoPause: boolean;
  setAutoPause: (on: boolean) => void;
  particlesOn: boolean;
  setParticlesOn: (on: boolean) => void;
  saved: string[];
  setSaved: (saved: string[]) => void;
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

const LiftGuardContext = createContext<LiftGuardStore | null>(null);

export function LiftGuardProvider({ children }: { children: ReactNode }) {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>("idle");
  const [analysisError, setAnalysisError] = useState("");
<<<<<<< HEAD
  const [coach, setCoach] = useState<CoachText | null>(null);
=======
  const [coach, setCoach] = useState<{ text: string; source: "gemini" | "template" } | null>(null);
>>>>>>> 54fc4c1 (Switch coaching to Gemini via AICredits)
  const [liftId, setLiftId] = useState<LiftId>("deadlift");
  const [mode, setMode] = useState<Mode>("Lumbar Rounding");
  const [time, setTime] = useState(3);
  const [clip, setClip] = useState<Clip | null>(null);
  const [overlay, setOverlay] = useState(true);
  const [autoPause, setAutoPause] = useState(true);
  const [particlesOn, setParticlesOn] = useState(true);
  const [saved, setSaved] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  // Revoke the previous local-video object URL when the clip changes or the app unmounts
  // (same cleanup the Figma SPA performed inside App).
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip.url);
    },
    [clip],
  );

  const value = useMemo<LiftGuardStore>(
    () => ({
      analysis,
      setAnalysis,
      analysisStatus,
      setAnalysisStatus,
      analysisError,
      setAnalysisError,
      coach,
      setCoach,
      liftId,
      setLiftId,
      mode,
      setMode,
      time,
      setTime,
      clip,
      setClip,
      overlay,
      setOverlay,
      autoPause,
      setAutoPause,
      particlesOn,
      setParticlesOn,
      saved,
      setSaved,
      collapsed,
      setCollapsed,
    }),
    [analysis, analysisStatus, analysisError, coach, liftId, mode, time, clip, overlay, autoPause, particlesOn, saved, collapsed],
  );

  return <LiftGuardContext.Provider value={value}>{children}</LiftGuardContext.Provider>;
}

export function useLiftGuardStore(): LiftGuardStore {
  const store = useContext(LiftGuardContext);
  if (!store) {
    throw new Error("useLiftGuardStore must be used inside <LiftGuardProvider> (mounted in src/app/layout.tsx).");
  }
  return store;
}
