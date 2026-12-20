import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "How It Works",
};

/** "/how-it-works" Explainer for the capture -> pose -> coaching pipeline. */
export default function HowItWorksPage() {
  return <LiftGuardApp />;
}
