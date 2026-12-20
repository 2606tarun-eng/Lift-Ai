import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Exercise Selection",
};

/**
 * "/select" Exercise Selection - Deadlift, Back Squat or Bench Press
 * (Figma Make "Choose your lift" landing view).
 */
export default function SelectPage() {
  return <LiftGuardApp />;
}
