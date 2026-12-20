import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Exercise Selection",
};

/**
 * "/" Loading screen - mounts the imported Figma Make frontend, which shows the
 * MediaPipe boot screen and continues to /select automatically.
 */
export default function LoadingPage() {
  return <LiftGuardApp />;
}
