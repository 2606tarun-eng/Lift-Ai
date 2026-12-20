import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Community",
};

/** "/community" Community - sample discussion topics from the Figma export. */
export default function CommunityPage() {
  return <LiftGuardApp />;
}
