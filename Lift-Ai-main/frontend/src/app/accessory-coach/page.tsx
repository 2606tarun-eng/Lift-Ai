import type { Metadata } from "next";

import { LiftGuardApp } from "@/figma";

export const metadata: Metadata = {
  title: "Accessory Coach",
};

/** "/accessory-coach" Smart Accessory Coach - weakness-based drill plan. */
export default function AccessoryCoachPage() {
  return <LiftGuardApp />;
}
