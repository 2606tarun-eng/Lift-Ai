import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Progress Dashboard",
};

/** "/progress" Snowflake Progress Analytics - weekly tracker + Strength vs Form trend. */
export default function ProgressPage() {
  return <LiftGuardApp />;
}
