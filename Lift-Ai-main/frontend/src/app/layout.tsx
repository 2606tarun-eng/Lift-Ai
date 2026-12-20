import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import type { ReactNode } from "react";

import { LiftGuardProvider } from "@/figma";
import "./globals.css";

// Same two families the Figma Make export loads in its index.css. Self-hosted
// through next/font so there is no render-blocking request to Google Fonts.
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "LiftGuard AI — Better form. Stronger lifts.",
    template: "%s | LiftGuard AI",
  },
  description:
    "Review your form, rep by rep. LiftGuard AI tracks pose, lift phases and reps, auto-pauses error snapshots and turns weaknesses into accessory drills.",
  applicationName: "LiftGuard AI",
  keywords: ["weightlifting", "deadlift", "back squat", "bench press", "pose estimation", "form analysis"],
};

export const viewport: Viewport = {
  themeColor: "#101112",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${barlowCondensed.variable}`}>
      <body className="min-h-screen bg-obsidian font-sans text-chalk antialiased">
        {/* One shared store for the whole app so the Figma workspace keeps its
            selected lift, demo mode, timeline position and saved drills across
            client-side route changes. */}
        <LiftGuardProvider>{children}</LiftGuardProvider>
      </body>
    </html>
  );
}
