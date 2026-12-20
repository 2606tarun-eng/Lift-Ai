"use client";

import { useState } from "react";

import type { ErrorSnapshot } from "@/types";
import { formatTimestamp } from "@/types";

interface ErrorSnapshotsProps {
  errors: readonly ErrorSnapshot[];
  className?: string;
}

/**
 * Auto-pause review: every fault shows the mistake frame (rust) beside its
 * ideal baseline (sage). Snapshot images are loaded from the payload URLs and
 * silently replaced by an inline vector comparison when the stills are absent.
 */
export default function ErrorSnapshots({ errors, className = "" }: ErrorSnapshotsProps) {
  return (
    <section className={className} aria-labelledby="error-snapshots-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="lg-eyebrow">Auto-pause review</p>
          <h2
            id="error-snapshots-heading"
            className="mt-1 text-lg font-medium tracking-tight text-chalk"
          >
            Error snapshots
          </h2>
        </div>
        <p className="text-xs text-ash">
          {errors.length > 0
            ? `${errors.length} fault ${errors.length === 1 ? "frame" : "frames"} paused automatically`
            : "No faults flagged"}
        </p>
      </div>

      {errors.length === 0 ? (
        <div className="mt-4 flex items-start gap-3 rounded-panel border border-hairline bg-charcoal p-5 shadow-panel">
          <span
            className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-sage/15 text-sage"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          </span>
          <div>
            <p className="text-sm font-medium text-chalk">
              Every rep stayed inside the neutral corridor.
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-chalk-muted">
              No error frame was paused for this set. Keep the same brace, bar path and lockout
              timing on your next session.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          {errors.map((error) => (
            <article
              key={`${error.fault_code}-${error.timestamp_sec}`}
              className="overflow-hidden rounded-panel border border-hairline bg-charcoal shadow-panel"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2.5">
                  <span className="size-1.5 rounded-full bg-rust" aria-hidden="true" />
                  <h3 className="text-sm font-medium text-chalk">{error.label}</h3>
                  <span className="rounded-full border border-hairline bg-obsidian/60 px-2 py-0.5 font-mono text-[10px] text-ash">
                    {error.fault_code}
                  </span>
                </div>
                <span className="rounded-full border border-rust/30 bg-rust/10 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-rust">
                  paused at {formatTimestamp(error.timestamp_sec)}
                </span>
              </header>

              <div className="grid grid-cols-2 gap-px bg-hairline">
                <SnapshotPane
                  variant="fault"
                  label="Mistake frame"
                  caption={`Spine ${error.spine_angle_deg.toFixed(1)}° — outside the neutral corridor`}
                  imageUrl={error.frame_url}
                />
                <SnapshotPane
                  variant="ideal"
                  label="Ideal baseline"
                  caption="Spine neutral — brace stacked over mid-foot"
                  imageUrl={error.ideal_frame_url}
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

interface SnapshotPaneProps {
  variant: "fault" | "ideal";
  label: string;
  caption: string;
  imageUrl: string;
}

function SnapshotPane({ variant, label, caption, imageUrl }: SnapshotPaneProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const isFault = variant === "fault";

  return (
    <figure className="bg-obsidian/60 p-3 sm:p-4">
      <div
        className={`relative aspect-[4/3] overflow-hidden rounded-xl border bg-obsidian-deep ${
          isFault ? "border-rust/35" : "border-sage/30"
        }`}
      >
        {!imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element -- snapshot URLs are runtime artefacts served by the API/storage; next/image loaders are not configured in this starter.
          <img
            src={imageUrl}
            alt={`${label}: ${caption}`}
            className="absolute inset-0 h-full w-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <StickFigure variant={variant} />
        )}
        <span
          className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full border bg-obsidian/75 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] backdrop-blur ${
            isFault ? "border-rust/40 text-rust" : "border-sage/40 text-sage"
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${isFault ? "bg-rust" : "bg-sage"}`}
            aria-hidden="true"
          />
          {label}
        </span>
      </div>
      <figcaption
        className={`mt-2.5 text-[11px] leading-relaxed ${isFault ? "text-rust" : "text-sage"}`}
      >
        {caption}
      </figcaption>
    </figure>
  );
}

/** Vector fallback shown when a snapshot JPEG has not been generated / uploaded. */
function StickFigure({ variant }: { variant: "fault" | "ideal" }) {
  const isFault = variant === "fault";
  const accent = isFault ? "var(--lg-color-rust)" : "var(--lg-color-sage)";
  const shoulder = isFault ? { x: 92, y: 27 } : { x: 92, y: 25 };
  const wrist = { x: 108, y: 78 };
  const elbow = { x: (shoulder.x + wrist.x) / 2 + 3, y: (shoulder.y + wrist.y) / 2 };
  const spinePath = isFault ? "M 58 58 Q 66 28 92 27" : "M 58 58 L 92 25";
  const head = isFault ? { x: 97, y: 21 } : { x: 96, y: 17 };

  return (
    <svg
      viewBox="0 0 160 100"
      className="absolute inset-0 h-full w-full"
      role="img"
      aria-label={
        isFault
          ? "Stick figure showing lumbar rounding at the mistake frame"
          : "Stick figure showing a neutral spine at the ideal baseline"
      }
    >
      <rect width="160" height="100" fill="var(--lg-color-obsidian-deep)" />
      {[20, 40, 60, 80].map((x) => (
        <line
          key={`v-${x}`}
          x1={x}
          y1="0"
          x2={x}
          y2="100"
          stroke="var(--lg-color-chalk)"
          strokeOpacity="0.05"
          strokeWidth="0.6"
        />
      ))}
      {[24, 50, 76].map((y) => (
        <line
          key={`h-${y}`}
          x1="0"
          y1={y}
          x2="160"
          y2={y}
          stroke="var(--lg-color-chalk)"
          strokeOpacity="0.05"
          strokeWidth="0.6"
        />
      ))}
      {/* floor + mid-foot guide */}
      <line
        x1="14"
        y1="88"
        x2="146"
        y2="88"
        stroke="var(--lg-color-chalk)"
        strokeOpacity="0.25"
        strokeWidth="1"
      />
      <line
        x1="110"
        y1="12"
        x2="110"
        y2="88"
        stroke="var(--lg-color-chalk)"
        strokeOpacity="0.18"
        strokeWidth="0.8"
        strokeDasharray="3 4"
      />
      {/* leg */}
      <path
        d="M 58 58 L 84 66 L 112 86"
        fill="none"
        stroke="var(--lg-color-chalk-muted)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* arm to bar */}
      <path
        d={`M ${shoulder.x} ${shoulder.y} L ${elbow.x} ${elbow.y} L ${wrist.x} ${wrist.y}`}
        fill="none"
        stroke="var(--lg-color-chalk-muted)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* head */}
      <circle
        cx={head.x}
        cy={head.y}
        r="5.5"
        fill="var(--lg-color-obsidian)"
        stroke="var(--lg-color-chalk-muted)"
        strokeWidth="2"
      />
      {/* spine: the colour-coded cue */}
      <path d={spinePath} fill="none" stroke={accent} strokeWidth="3.4" strokeLinecap="round" />
      {/* bar plate */}
      <circle cx="110" cy="78" r="6.5" fill="none" stroke="var(--lg-color-chalk)" strokeWidth="2.2" />
      <line x1="104" y1="78" x2="116" y2="78" stroke="var(--lg-color-chalk)" strokeWidth="2.2" />
    </svg>
  );
}
