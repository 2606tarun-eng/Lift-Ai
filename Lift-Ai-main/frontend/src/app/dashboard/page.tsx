import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Analysis Engine",
};

/**
 * "/dashboard" Main Analysis Dashboard - boxed demo/local video analysis with
 * skeleton overlay, live metrics, auto-pause snapshots and demo mode switch.
 */
export default function DashboardPage() {
  return <LiftGuardApp />;
}
