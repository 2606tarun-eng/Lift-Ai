"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { AnalysisResult, DemoCase, FrameStatus, LandmarkMap, PoseFrame } from "@/types";
import { DEMO_LABELS, PHASE_LABELS, PHASE_ORDER, formatTimestamp } from "@/types";

interface VideoBoxProps {
  /** Analysis payload whose `frames` drive the live overlay and telemetry. */
  result: AnalysisResult;
  /** Demo case currently in view (adds a "Demo · …" badge); omit for uploads. */
  demoCase?: DemoCase | null;
  className?: string;
}

interface Point2D {
  x: number;
  y: number;
}

interface Segment {
  key: string;
  start: Point2D;
  end: Point2D;
}

const SKELETON_EDGES: readonly (readonly [string, string])[] = [
  ["left_shoulder", "right_shoulder"],
  ["left_hip", "right_hip"],
  ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
];

const STATUS_COLORS: Record<FrameStatus, string> = {
  good: "var(--lg-color-sage)",
  warning: "var(--lg-color-amber)",
  error: "var(--lg-color-rust)",
};

const STATUS_LABELS: Record<FrameStatus, string> = {
  good: "On cue",
  warning: "Watch zone",
  error: "Fault paused",
};

const SIMULATED_STEP_SEC = 0.1;
const TRAILING_HOLD_SEC = 1.2;

/** Convert one landmark to 0..100 SVG space. */
function toPoint(landmarks: LandmarkMap, name: string): Point2D | null {
  const tuple = landmarks[name];
  if (!tuple) return null;
  return { x: tuple[0] * 100, y: tuple[1] * 100 };
}

function midpoint(a: Point2D, b: Point2D): Point2D {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Centre between the wrists; used for the bar marker and bar-path trail. */
function barCenter(frame: PoseFrame): Point2D | null {
  const left = toPoint(frame.landmarks, "left_wrist");
  const right = toPoint(frame.landmarks, "right_wrist");
  if (left && right) return midpoint(left, right);
  return left ?? right;
}

/** Latest frame whose timestamp is at or before `timeSec`. */
function findFrame(frames: readonly PoseFrame[], timeSec: number): PoseFrame | null {
  if (frames.length === 0) return null;
  let current: PoseFrame | null = null;
  for (const frame of frames) {
    if (frame.timestamp_sec <= timeSec + 0.05) {
      current = frame;
    } else {
      break;
    }
  }
  return current ?? frames[0] ?? null;
}

/**
 * Embedded analysis viewport: video (when the clip exists) with an SVG skeleton
 * overlay, live phase telemetry, rep counter, bar-path trail and a four-phase
 * stepper. When the demo clip is missing it plays the same pose timeline as a
 * simulated stage so Live Demo Mode works with zero media assets.
 */
export default function VideoBox({ result, demoCase = null, className = "" }: VideoBoxProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const clipKey = `${result.job_id}:${result.video_url}`;
  const [loadedClipKey, setLoadedClipKey] = useState(clipKey);
  const [videoFailed, setVideoFailed] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [time, setTime] = useState(0);

  // A new job id or clip URL means new media: reset transport state before paint
  // (React's "adjust state when a prop changes" pattern - no effect required).
  if (loadedClipKey !== clipKey) {
    setLoadedClipKey(clipKey);
    setVideoFailed(false);
    setPlaying(true);
    setTime(0);
  }

  const frames = result.frames;
  const firstFrame = frames[0];
  const lastFrame = frames[frames.length - 1];
  const clipStart = firstFrame ? firstFrame.timestamp_sec : 0;
  const duration = Math.max((lastFrame ? lastFrame.timestamp_sec : 0) + TRAILING_HOLD_SEC, 6);

  // Simulated clock used when no real clip can be played.
  useEffect(() => {
    if (!videoFailed || !playing) return;
    const timer = window.setInterval(() => {
      setTime((previous) =>
        previous + SIMULATED_STEP_SEC >= duration
          ? clipStart
          : Number((previous + SIMULATED_STEP_SEC).toFixed(2)),
      );
    }, SIMULATED_STEP_SEC * 1000);
    return () => window.clearInterval(timer);
  }, [videoFailed, playing, duration, clipStart]);

  /** Play/pause either the real <video> element or the simulated clock. */
  const togglePlayback = () => {
    const video = videoRef.current;
    if (videoFailed || !video) {
      setPlaying((value) => !value);
      return;
    }
    if (video.paused) {
      void video.play().catch(() => setVideoFailed(true));
    } else {
      video.pause();
    }
  };

  const currentFrame = useMemo(() => findFrame(frames, time), [frames, time]);

  const barTrail = useMemo(() => {
    const points: Point2D[] = [];
    for (const frame of frames) {
      if (frame.timestamp_sec > time + 0.05) break;
      const center = barCenter(frame);
      if (center) points.push(center);
    }
    return points;
  }, [frames, time]);

  if (!currentFrame) {
    return (
      <section
        className={`overflow-hidden rounded-panel border border-hairline bg-charcoal shadow-panel ${className}`}
      >
        <div className="flex aspect-video items-center justify-center p-8 text-sm text-ash">
          No pose frames were returned for this analysis.
        </div>
      </section>
    );
  }

  const statusColor = STATUS_COLORS[currentFrame.status];
  const activePhaseIndex = PHASE_ORDER.indexOf(currentFrame.phase);
  const progressPct = Math.min(
    100,
    Math.max(0, ((time - clipStart) / Math.max(duration - clipStart, 0.1)) * 100),
  );
  const barOffsetCm = currentFrame.bar_path_offset_m * 100;
  const barLabel = `${barOffsetCm >= 0 ? "+" : "−"}${Math.abs(barOffsetCm).toFixed(1)} cm`;

  const segments: Segment[] = [];
  for (const [startName, endName] of SKELETON_EDGES) {
    const start = toPoint(currentFrame.landmarks, startName);
    const end = toPoint(currentFrame.landmarks, endName);
    if (start && end) segments.push({ key: `${startName}-${endName}`, start, end });
  }

  const jointNames = Array.from(new Set(SKELETON_EDGES.flatMap(([a, b]) => [a, b])));
  const joints: { name: string; point: Point2D }[] = [];
  for (const name of jointNames) {
    const point = toPoint(currentFrame.landmarks, name);
    if (point) joints.push({ name, point });
  }

  const leftShoulder = toPoint(currentFrame.landmarks, "left_shoulder");
  const rightShoulder = toPoint(currentFrame.landmarks, "right_shoulder");
  const head = toPoint(currentFrame.landmarks, "head");
  const neck =
    leftShoulder && rightShoulder ? midpoint(leftShoulder, rightShoulder) : (leftShoulder ?? rightShoulder);
  const barPoint = barCenter(currentFrame);
  const barTrailPoints = barTrail
    .map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(" ");
  const clipName = result.video_url.split("/").filter(Boolean).pop() ?? result.video_url;

  return (
    <section
      className={`overflow-hidden rounded-panel border border-hairline bg-charcoal shadow-panel ${className}`}
      aria-label="Video analysis viewport"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-obsidian-deep">
        {!videoFailed ? (
          <video
            key={clipKey}
            ref={videoRef}
            className="absolute inset-0 h-full w-full object-cover opacity-80"
            src={result.video_url}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={(event) => {
              // A failed media element reports `error`; keep the simulated clock running then.
              if (event.currentTarget.error === null) setPlaying(false);
            }}
            onError={() => setVideoFailed(true)}
            aria-label="Lift footage with pose overlay"
          />
        ) : (
          <div className="absolute inset-0" aria-hidden="true">
            <div className="lg-grid-bg absolute inset-0 opacity-70" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_38%,rgba(242,241,236,0.08),transparent_62%)]" />
            <p className="absolute inset-x-0 top-[14%] text-center font-mono text-[10px] uppercase tracking-[0.32em] text-ash/80">
              Simulated pose stage
            </p>
            <p className="absolute inset-x-0 bottom-20 text-center text-[11px] text-ash">
              Clip not found · <span className="font-mono text-chalk-muted">{clipName}</span>
            </p>
          </div>
        )}

        {/* Legibility gradient under the HUD */}
        <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-obsidian/90 via-transparent to-obsidian/50" />

        {/* Skeleton overlay */}
        <svg
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full"
          role="img"
          aria-label={`Pose skeleton overlay: ${PHASE_LABELS[currentFrame.phase]} phase, ${STATUS_LABELS[currentFrame.status]}, spine ${currentFrame.spine_angle_deg.toFixed(1)} degrees`}
        >
          {/* mid-foot reference line */}
          <line
            x1="52"
            y1="12"
            x2="52"
            y2="93"
            stroke="var(--lg-color-chalk)"
            strokeOpacity="0.15"
            strokeWidth="0.25"
            strokeDasharray="1.2 1.6"
          />
          {/* bar path trail */}
          {barTrailPoints ? (
            <polyline
              points={barTrailPoints}
              fill="none"
              stroke="var(--lg-color-chalk)"
              strokeOpacity="0.55"
              strokeWidth="0.45"
              strokeDasharray="1.3 1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {/* neck + head */}
          {neck && head ? (
            <line
              x1={neck.x}
              y1={neck.y}
              x2={head.x}
              y2={head.y}
              stroke={statusColor}
              strokeWidth="0.8"
              strokeLinecap="round"
            />
          ) : null}
          {head ? (
            <circle
              cx={head.x}
              cy={head.y}
              r="2.9"
              fill="var(--lg-color-obsidian)"
              stroke={statusColor}
              strokeWidth="0.85"
            />
          ) : null}
          {/* bones */}
          {segments.map((segment) => (
            <line
              key={segment.key}
              x1={segment.start.x}
              y1={segment.start.y}
              x2={segment.end.x}
              y2={segment.end.y}
              stroke={statusColor}
              strokeWidth="0.9"
              strokeLinecap="round"
            />
          ))}
          {/* joints */}
          {joints.map((joint) => (
            <circle
              key={joint.name}
              cx={joint.point.x}
              cy={joint.point.y}
              r="0.95"
              fill={statusColor}
              stroke="var(--lg-color-obsidian)"
              strokeWidth="0.3"
            />
          ))}
          {/* bar end / wrist marker */}
          {barPoint ? (
            <circle
              cx={barPoint.x}
              cy={barPoint.y}
              r="1.6"
              fill="var(--lg-color-chalk)"
              stroke="var(--lg-color-obsidian)"
              strokeWidth="0.45"
            />
          ) : null}
        </svg>

        {/* Top-left: source badge */}
        <div className="pointer-events-none absolute left-4 top-4">
          <span className="inline-flex items-center gap-2 rounded-full border border-hairline-strong bg-obsidian/70 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-chalk backdrop-blur">
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: statusColor }}
              aria-hidden="true"
            />
            {demoCase ? `Demo · ${DEMO_LABELS[demoCase]}` : "Analysis · Uploaded clip"}
          </span>
        </div>

        {/* Top-right: rep counter */}
        <div className="pointer-events-none absolute right-4 top-4 rounded-xl border border-hairline-strong bg-obsidian/70 px-3.5 py-2 text-right backdrop-blur">
          <p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-ash">
            Reps completed
          </p>
          <p className="mt-0.5 font-mono text-lg leading-none tabular-nums text-chalk">
            {result.rep_count}
            <span className="text-ash"> / {result.target_reps}</span>
          </p>
        </div>

        {/* Bottom: live telemetry */}
        <div className="pointer-events-none absolute inset-x-4 bottom-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-ash">
              Current phase
            </p>
            <p className="mt-1 text-2xl font-medium tracking-tight text-chalk sm:text-[28px]">
              {PHASE_LABELS[currentFrame.phase]}
            </p>
            <p className="mt-1 hidden text-[11px] text-chalk-muted sm:block">
              {STATUS_LABELS[currentFrame.status]} · {formatTimestamp(currentFrame.timestamp_sec)}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2 rounded-xl border border-hairline bg-obsidian/65 px-3 py-2 backdrop-blur sm:gap-4 sm:px-4">
            <div>
              <dt className="text-[9px] font-semibold uppercase tracking-[0.18em] text-ash">Spine</dt>
              <dd
                className="mt-0.5 font-mono text-sm tabular-nums"
                style={{ color: statusColor }}
              >
                {currentFrame.spine_angle_deg.toFixed(1)}°
              </dd>
            </div>
            <div>
              <dt className="text-[9px] font-semibold uppercase tracking-[0.18em] text-ash">Hip</dt>
              <dd className="mt-0.5 font-mono text-sm tabular-nums text-chalk">
                {currentFrame.hip_angle_deg.toFixed(1)}°
              </dd>
            </div>
            <div>
              <dt className="text-[9px] font-semibold uppercase tracking-[0.18em] text-ash">
                Bar path
              </dt>
              <dd className="mt-0.5 font-mono text-sm tabular-nums text-chalk">{barLabel}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Transport + phase stepper */}
      <div className="border-t border-hairline px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={playing ? "Pause analysis playback" : "Play analysis playback"}
            className="grid size-9 shrink-0 place-items-center rounded-full border border-hairline-strong bg-chalk text-obsidian transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chalk/50 focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal"
          >
            {playing ? (
              <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor" aria-hidden="true">
                <rect x="6.5" y="5" width="3.6" height="14" rx="1" />
                <rect x="13.9" y="5" width="3.6" height="14" rx="1" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                className="ml-0.5 size-3.5"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M7 5.2v13.6a.6.6 0 0 0 .92.5l10.5-6.8a.6.6 0 0 0 0-1L7.92 4.7A.6.6 0 0 0 7 5.2Z" />
              </svg>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-ash">
              <span>{formatTimestamp(time)}</span>
              <span>{formatTimestamp(duration)}</span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate">
              <div
                className="h-full rounded-full bg-chalk transition-[width] duration-150 ease-linear"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        <ol className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4" aria-label="Lift phases">
          {PHASE_ORDER.map((phase, index) => {
            const active = index === activePhaseIndex;
            const passed = index < activePhaseIndex;
            return (
              <li
                key={phase}
                aria-current={active ? "step" : undefined}
                className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                  active
                    ? "border-chalk/70 bg-chalk text-obsidian"
                    : passed
                      ? "border-hairline-strong bg-mist text-chalk-muted"
                      : "border-hairline bg-transparent text-ash"
                }`}
              >
                <span
                  className={`font-mono text-[10px] ${active ? "text-obsidian/60" : "text-ash"}`}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="truncate">{PHASE_LABELS[phase]}</span>
              </li>
            );
          })}
        </ol>

        {videoFailed ? (
          <p className="mt-3 text-[11px] leading-relaxed text-ash">
            Clip not found at <code className="text-chalk-muted">{result.video_url}</code> — playing
            the simulated pose timeline instead. Drop the MP4 into{" "}
            <code className="text-chalk-muted">frontend/public/demos/</code> to see real footage
            underneath.
          </p>
        ) : null}
      </div>
    </section>
  );
}
