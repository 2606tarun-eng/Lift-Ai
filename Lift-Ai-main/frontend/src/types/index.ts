/**
 * Shared data contracts for LiftGuard AI.
 *
 * Keep this file strictly aligned with `backend/app/schemas/lift.py`.
 * Field names mirror the snake_case JSON wire format verbatim.
 */

export type ExerciseType = "deadlift" | "back_squat" | "bench_press";
export type LiftPhase = "setup" | "slack_pull" | "drive" | "lockout";
export type DemoCase = "good_lift" | "lumbar_rounding" | "early_hip_rise";
export type FaultCode = "lumbar_rounding" | "weak_slack_pull" | "early_hip_rise" | "lockout_stall";
export type FrameStatus = "good" | "warning" | "error";
export type JobStatus = "queued" | "processing" | "completed" | "failed";
export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";

/** [x, y, z] normalised MediaPipe landmark coordinates (0..1 for x/y). */
export type LandmarkTuple = [x: number, y: number, z: number];
export type LandmarkMap = Record<string, LandmarkTuple>;

export interface PoseFrame {
  timestamp_sec: number;
  phase: LiftPhase;
  spine_angle_deg: number;
  hip_angle_deg: number;
  bar_path_offset_m: number;
  status: FrameStatus;
  landmarks: LandmarkMap;
}

export interface ErrorSnapshot {
  timestamp_sec: number;
  fault_code: FaultCode;
  label: string;
  spine_angle_deg: number;
  frame_url: string;
  ideal_frame_url: string;
}

export interface AnalysisResult {
  job_id: string;
  exercise: ExerciseType;
  form_score_pct: number;
  peak_weight_kg: number;
  rep_count: number;
  target_reps: number;
  video_url: string;
  frames: PoseFrame[];
  errors: ErrorSnapshot[];
  insights: string[];
}

export interface AccessoryDrill {
  name: string;
  sets_reps: string;
  target_weakness: string;
  rationale: string;
}

export interface WeeklyDay {
  day: Weekday;
  done: boolean;
}

export interface TrendPoint {
  week_label: string;
  weight_kg: number;
  form_score_pct: number;
}

export interface AnalyticsSummary {
  form_score_pct: number;
  form_score_delta_pct: number;
  peak_weight_kg: number;
  monthly_weight_delta_kg: number;
  weekly_consistency_done: number;
  weekly_consistency_total: number;
  weekly_days: WeeklyDay[];
  trend_points: TrendPoint[];
  projected_next_month_kg: number;
}

/* -- Transport envelopes (mirrored in backend/app/schemas/lift.py) ---------- */

export interface UploadAccepted {
  job_id: string;
  status: JobStatus;
}

export interface JobStatusResponse {
  job_id: string;
  status: JobStatus;
  result: AnalysisResult | null;
  error: string | null;
}

export interface CoachRecommendationRequest {
  exercise: ExerciseType;
  fault_codes: FaultCode[];
}

export interface CoachRecommendationResponse {
  exercise: ExerciseType;
  drills: AccessoryDrill[];
}

export interface HealthResponse {
  status: "ok";
  service: string;
  version: string;
  environment: string;
  demo_mode: boolean;
  cv_processing_enabled: boolean;
}

/* -- UI metadata (derived from the contracts, safe to use in components) ---- */

export interface ExerciseOption {
  readonly id: ExerciseType;
  readonly label: string;
  readonly focus: string;
  readonly description: string;
  readonly trackedCues: readonly string[];
  readonly defaultDemoCase: DemoCase;
}

const DEADLIFT: ExerciseOption = {
  id: "deadlift",
  label: "Deadlift",
  focus: "Hip hinge · Posterior chain",
  description: "Audit setup tension, bar path and lockout on the king of pulls.",
  trackedCues: ["Spine angle", "Hip hinge", "Bar path", "Lockout"],
  defaultDemoCase: "lumbar_rounding",
};

const BACK_SQUAT: ExerciseOption = {
  id: "back_squat",
  label: "Back Squat",
  focus: "Knee & hip extension · Quads",
  description: "Track depth, torso angle and drive out of the hole.",
  trackedCues: ["Torso angle", "Hip angle", "Depth", "Drive"],
  defaultDemoCase: "good_lift",
};

const BENCH_PRESS: ExerciseOption = {
  id: "bench_press",
  label: "Bench Press",
  focus: "Horizontal press · Upper body",
  description: "Watch elbow path, bar drift and lockout stability.",
  trackedCues: ["Bar path", "Elbow path", "Touch point", "Lockout"],
  defaultDemoCase: "good_lift",
};

export const EXERCISES: readonly ExerciseOption[] = [DEADLIFT, BACK_SQUAT, BENCH_PRESS];

export const EXERCISE_LABELS: Record<ExerciseType, string> = {
  deadlift: DEADLIFT.label,
  back_squat: BACK_SQUAT.label,
  bench_press: BENCH_PRESS.label,
};

/** Demo case pre-selected when an exercise is chosen on /select. */
export const DEFAULT_DEMO_BY_EXERCISE: Record<ExerciseType, DemoCase> = {
  deadlift: DEADLIFT.defaultDemoCase,
  back_squat: BACK_SQUAT.defaultDemoCase,
  bench_press: BENCH_PRESS.defaultDemoCase,
};

export function getExerciseOption(exercise: ExerciseType): ExerciseOption {
  return EXERCISES.find((option) => option.id === exercise) ?? DEADLIFT;
}

export function isExerciseType(value: string | null | undefined): value is ExerciseType {
  return value === "deadlift" || value === "back_squat" || value === "bench_press";
}

export function isDemoCase(value: string | null | undefined): value is DemoCase {
  return value === "good_lift" || value === "lumbar_rounding" || value === "early_hip_rise";
}

export const PHASE_ORDER: readonly LiftPhase[] = ["setup", "slack_pull", "drive", "lockout"];

export const PHASE_LABELS: Record<LiftPhase, string> = {
  setup: "Setup",
  slack_pull: "Slack Pull",
  drive: "Drive",
  lockout: "Lockout",
};

export const PHASE_HINTS: Record<LiftPhase, string> = {
  setup: "Bar over mid-foot, brace set",
  slack_pull: "Take the slack out before the plates break",
  drive: "Push the floor away — hips and chest rise together",
  lockout: "Glutes finish, ribs stacked over hips",
};

export const DEMO_CASE_IDS: readonly DemoCase[] = ["good_lift", "lumbar_rounding", "early_hip_rise"];

export const DEMO_LABELS: Record<DemoCase, string> = {
  good_lift: "Good lift",
  lumbar_rounding: "Lumbar rounding",
  early_hip_rise: "Early hip rise",
};

export const DEMO_DESCRIPTIONS: Record<DemoCase, string> = {
  good_lift: "Neutral spine and a vertical bar path from setup to lockout.",
  lumbar_rounding:
    "Lumbar angle collapses to 41.5° during the slack pull of rep 2, paused automatically at 0:03.",
  early_hip_rise:
    "Hips shoot up before the bar leaves the floor during rep 2, paused automatically at 0:03.6.",
};

/** Fault codes ordered from the floor to lockout (matches the coach API). */
export const FAULT_CODES: readonly FaultCode[] = [
  "weak_slack_pull",
  "lumbar_rounding",
  "early_hip_rise",
  "lockout_stall",
];

export const FAULT_LABELS: Record<FaultCode, string> = {
  lumbar_rounding: "Lumbar Rounding",
  weak_slack_pull: "Weak Slack Pull",
  early_hip_rise: "Early Hip Rise",
  lockout_stall: "Lockout Stall",
};

export const FAULT_DESCRIPTIONS: Record<FaultCode, string> = {
  lumbar_rounding: "Spine flexes outside the neutral corridor under load.",
  weak_slack_pull: "Bar drifts forward — tension is not taken out before the drive.",
  early_hip_rise: "Hips lift ahead of the chest and bar.",
  lockout_stall: "Bar slows or stalls before full hip extension.",
};

/** Faults the coach prescribes for by default, keyed by the demo case in view. */
export const DEMO_FAULT_DEFAULTS: Record<DemoCase, readonly FaultCode[]> = {
  good_lift: [],
  lumbar_rounding: ["weak_slack_pull", "lumbar_rounding"],
  early_hip_rise: ["early_hip_rise", "lockout_stall"],
};

export const WEEKDAYS: readonly Weekday[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/* -- Small formatting + storage helpers shared by pages --------------------- */

export const STORAGE_KEYS = {
  exercise: "liftguard.exercise",
  demoCase: "liftguard.demoCase",
} as const;

export function readStoredValue(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredValue(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    return;
  }
}

/** Format seconds as `m:ss` (e.g. 3 -> "0:03", 63.4 -> "1:03"). */
export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

/** Format a signed delta with a true minus sign (e.g. +3.5, −1.0). */
export function formatDelta(value: number, digits = 1, unit = ""): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(digits)}${unit}`;
}
