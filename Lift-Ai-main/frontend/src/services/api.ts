/**
 * Typed fetch helpers for the LiftGuard AI FastAPI backend.
 *
 * Every network helper that powers a page has a `…WithFallback` companion that
 * degrades to deterministic offline demo data when the API is unreachable -
 * this is what keeps Live Demo Mode alive on Vercel previews or while the
 * backend is still booting. The offline fixtures mirror the backend mock
 * payloads field-for-field (see `backend/app/api/routes/*.py`).
 */

import { FAULT_CODES, FAULT_LABELS, WEEKDAYS } from "@/types";
import type {
  AccessoryDrill,
  AnalysisResult,
  AnalyticsSummary,
  CoachRecommendationRequest,
  CoachRecommendationResponse,
  DemoCase,
  ErrorSnapshot,
  ExerciseType,
  FaultCode,
  FrameStatus,
  JobStatusResponse,
  LandmarkTuple,
  LiftPhase,
  PoseFrame,
  TrendPoint,
  UploadAccepted,
  WeeklyDay,
} from "@/types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/+$/, "");

export const API_V1_BASE_URL = `${API_BASE_URL}/api/v1`;

/** Error thrown for non-2xx responses or unreachable API calls. */
export class ApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_V1_BASE_URL}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "network error";
    throw new ApiError(`Unable to reach the LiftGuard API at ${API_BASE_URL} (${reason}).`);
  }

  if (!response.ok) {
    let detail = "";
    try {
      const payload: unknown = await response.json();
      if (payload && typeof payload === "object" && "detail" in payload) {
        const raw = (payload as { detail: unknown }).detail;
        detail = typeof raw === "string" ? raw : JSON.stringify(raw);
      }
    } catch {
      detail = "";
    }
    throw new ApiError(detail || `Request failed with status ${response.status}.`, response.status);
  }

  return (await response.json()) as T;
}

/* -- Core API helpers ------------------------------------------------------- */

export interface UploadVideoOptions {
  exercise: ExerciseType;
  targetReps: number;
  peakWeightKg: number;
}

/** POST /api/v1/analyze/upload - multipart video upload, returns a job handle. */
export function uploadVideo(
  file: File,
  options: UploadVideoOptions,
  signal?: AbortSignal,
): Promise<UploadAccepted> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("exercise", options.exercise);
  formData.append("target_reps", String(options.targetReps));
  formData.append("peak_weight_kg", String(options.peakWeightKg));
  return apiFetch<UploadAccepted>("/analyze/upload", { method: "POST", body: formData, signal });
}

/** GET /api/v1/analyze/{job_id} - poll job status (and result once completed). */
export function getJobStatus(jobId: string, signal?: AbortSignal): Promise<JobStatusResponse> {
  return apiFetch<JobStatusResponse>(`/analyze/${encodeURIComponent(jobId)}`, { signal });
}

export interface WaitForAnalysisOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
  /** Abort the polling loop (used by the Cancel button in the dashboard). */
  signal?: AbortSignal;
}

/** Poll a job until it completes, throwing on failure, timeout or cancellation. */
export async function waitForAnalysis(
  jobId: string,
  options: WaitForAnalysisOptions = {},
): Promise<AnalysisResult> {
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const signal = options.signal;
  const startedAt = Date.now();

  for (;;) {
    if (signal?.aborted) throw new ApiError("Analysis cancelled.");
    const job = await getJobStatus(jobId, signal);
    if (job.status === "completed" && job.result) return job.result;
    if (job.status === "failed") throw new ApiError(job.error ?? "Analysis job failed.");
    if (Date.now() - startedAt > timeoutMs) {
      throw new ApiError(`Timed out waiting for analysis job ${jobId}.`);
    }
    await new Promise<void>((resolve) => {
      const timer = globalThis.setTimeout(resolve, pollIntervalMs);
      signal?.addEventListener(
        "abort",
        () => {
          globalThis.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}

/** GET /api/v1/analyze/demo/{demo_case} - deterministic demo payload. */
export function fetchDemoAnalysis(demoCase: DemoCase): Promise<AnalysisResult> {
  return apiFetch<AnalysisResult>(`/analyze/demo/${demoCase}`);
}

/** POST /api/v1/coach/recommendations - weakness-based accessory drills. */
export function fetchCoachRecommendations(
  exercise: ExerciseType,
  faultCodes: readonly FaultCode[],
): Promise<CoachRecommendationResponse> {
  const body: CoachRecommendationRequest = { exercise, fault_codes: [...faultCodes] };
  return apiFetch<CoachRecommendationResponse>("/coach/recommendations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface CoachExplanation {
  summary: string;
<<<<<<< HEAD
  source: "snowflake_cortex" | "claude" | "gemini" | "template";
=======
  source: "gemini" | "template";
>>>>>>> 54fc4c1 (Switch coaching to Gemini via AICredits)
}

/** POST /api/v1/coach/explain - measured results in, coaching text out. */
export function fetchCoachExplanation(result: AnalysisResult): Promise<CoachExplanation> {
  const faultCodes = [...new Set(result.errors.map((error) => error.fault_code))];
  return apiFetch<CoachExplanation>("/coach/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      exercise: result.exercise,
      form_score_pct: result.form_score_pct,
      rep_count: result.rep_count,
      fault_codes: faultCodes,
      insights: result.insights,
    }),
  });
}

/** GET /api/v1/analytics/summary?exercise=... - weekly + trend + projection. */
export function fetchAnalyticsSummary(exercise: ExerciseType): Promise<AnalyticsSummary> {
  return apiFetch<AnalyticsSummary>(`/analytics/summary?exercise=${encodeURIComponent(exercise)}`);
}

/* -- Offline demo fixtures (mirror the backend mock payloads) --------------- */

const FRAME_INTERVAL_SEC = 0.6;
const SYNTHETIC_TARGET_REPS = 5;
const CYCLE: readonly LiftPhase[] = ["setup", "slack_pull", "drive", "lockout"];

interface PhaseTemplate {
  readonly spine: number;
  readonly hip: number;
  readonly bar: number;
  readonly hipHeight: number;
  readonly wristY: number;
}

// Hip angles are interior shoulder-hip-knee angles and match the synthetic
// skeleton below (about 108° at setup -> 164° at lockout). Mirrors backend analyze.py.
const PHASE_TEMPLATES: Record<LiftPhase, PhaseTemplate> = {
  setup: { spine: 18, hip: 108, bar: 0.012, hipHeight: 0.55, wristY: 0.76 },
  slack_pull: { spine: 13, hip: 125, bar: 0.018, hipHeight: 0.53, wristY: 0.745 },
  drive: { spine: 9, hip: 146, bar: 0.022, hipHeight: 0.5, wristY: 0.62 },
  lockout: { spine: 4, hip: 164, bar: 0.006, hipHeight: 0.47, wristY: 0.52 },
};

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildSyntheticLandmarks(
  phase: LiftPhase,
  spineDeg: number,
  barOffsetM: number,
  hipHeightOverride?: number,
): Record<string, LandmarkTuple> {
  const template = PHASE_TEMPLATES[phase];
  const lean = (spineDeg * Math.PI) / 180;
  const hipY = hipHeightOverride ?? template.hipHeight;
  const hipX = 0.46 + (0.54 - hipY) * 0.9;
  const shoulderX = hipX + Math.sin(lean) * 0.23;
  const shoulderY = hipY - Math.cos(lean) * 0.23;
  const barX = 0.52 + barOffsetM * 1.5;
  const elbowX = (shoulderX + barX) / 2 + 0.012;
  const elbowY = (shoulderY + template.wristY) / 2;
  const spread = 0.012;
  const raw: Record<string, readonly [number, number]> = {
    left_shoulder: [shoulderX - spread, shoulderY],
    right_shoulder: [shoulderX + spread, shoulderY],
    left_elbow: [elbowX - spread, elbowY],
    right_elbow: [elbowX + spread, elbowY],
    left_wrist: [barX - spread, template.wristY],
    right_wrist: [barX + spread, template.wristY],
    left_hip: [hipX - spread, hipY],
    right_hip: [hipX + spread, hipY],
    left_knee: [0.555 - spread, 0.625],
    right_knee: [0.555 + spread, 0.625],
    left_ankle: [0.52 - spread, 0.88],
    right_ankle: [0.52 + spread, 0.88],
    head: [shoulderX + 0.035, shoulderY - 0.065],
  };
  const landmarks: Record<string, LandmarkTuple> = {};
  for (const [name, [x, y]] of Object.entries(raw)) {
    landmarks[name] = [round(x, 4), round(y, 4), 0];
  }
  return landmarks;
}

function buildSyntheticFrames(demoCase: DemoCase, targetReps: number): PoseFrame[] {
  const frames: PoseFrame[] = [];
  for (let rep = 0; rep < targetReps; rep += 1) {
    CYCLE.forEach((phase, phaseOffset) => {
      const index = rep * CYCLE.length + phaseOffset;
      const timestamp = round(index * FRAME_INTERVAL_SEC, 1);
      const template = PHASE_TEMPLATES[phase];
      // Fault frames: lumbar rounding at 0:03 (trunk flexes to 41.5° and the
      // hip-joint angle collapses with it) and early hip rise at 0:03.6 (hips
      // shoot up ahead of the chest while the bar drifts forward).
      const isLumbarFault = demoCase === "lumbar_rounding" && Math.abs(timestamp - 3.0) < 1e-6;
      const isHipFault = demoCase === "early_hip_rise" && Math.abs(timestamp - 3.6) < 1e-6;
      const spine = isLumbarFault ? 41.5 : isHipFault ? 24 : template.spine;
      const hip = isLumbarFault ? 96.3 : isHipFault ? 138 : template.hip;
      const bar = isLumbarFault ? 0.031 : isHipFault ? 0.064 : template.bar;
      const hipHeightOverride = isHipFault ? 0.485 : undefined;
      const status: FrameStatus = isLumbarFault || isHipFault ? "error" : "good";
      frames.push({
        timestamp_sec: timestamp,
        phase,
        spine_angle_deg: spine,
        hip_angle_deg: hip,
        bar_path_offset_m: bar,
        status,
        landmarks: buildSyntheticLandmarks(phase, spine, bar, hipHeightOverride),
      });
    });
  }
  return frames;
}

interface DemoFixture {
  readonly form_score_pct: number;
  readonly rep_count: number;
  readonly errors: readonly ErrorSnapshot[];
  readonly insights: readonly string[];
}

const DEMO_FIXTURES: Record<DemoCase, DemoFixture> = {
  good_lift: {
    form_score_pct: 96,
    rep_count: 5,
    errors: [],
    insights: [
      "Bar path stays within 2.5 cm of mid-foot across all five reps.",
      "Hip and shoulder rise together through the drive phase.",
      "Lockout is crisp - glutes finish without lumbar hyperextension.",
      "Consistency is competition-ready: keep the same setup timing.",
    ],
  },
  lumbar_rounding: {
    form_score_pct: 88,
    rep_count: 3,
    errors: [
      {
        timestamp_sec: 3.0,
        fault_code: "lumbar_rounding",
        label: "Lumbar Rounding",
        spine_angle_deg: 41.5,
        frame_url: "/demos/snapshots/lumbar_rounding_fault.jpg",
        ideal_frame_url: "/demos/snapshots/lumbar_rounding_ideal.jpg",
      },
    ],
    insights: [
      "Lumbar angle flexes to 41.5 deg during the slack pull of rep 2 - 23.5 deg beyond your neutral baseline.",
      "Reps 3-5 lose brace tension after the bar breaks the floor.",
      "Bar drifts 3.1 cm forward at the 0:03 mark - pull the slack out before you drive.",
      "Score held at 88%: bracing is the single highest-leverage fix.",
    ],
  },
  early_hip_rise: {
    form_score_pct: 81,
    rep_count: 4,
    errors: [
      {
        timestamp_sec: 3.6,
        fault_code: "early_hip_rise",
        label: "Early Hip Rise",
        spine_angle_deg: 24.0,
        frame_url: "/demos/snapshots/early_hip_rise_fault.jpg",
        ideal_frame_url: "/demos/snapshots/early_hip_rise_ideal.jpg",
      },
    ],
    insights: [
      "Hips shoot up 0.3 s before the bar leaves the floor in rep 2 - chest and hips must rise together.",
      "Bar path swings 6.4 cm forward during the drive phase.",
      "Trunk stays pitched at 24 deg while the hips already open to 138 deg at 0:03.6.",
      "Rack pulls and tempo RDLs will reinforce a patient first pull.",
    ],
  },
};

/** Build the offline fallback AnalysisResult for a demo case. */
export function buildOfflineDemoResult(
  demoCase: DemoCase,
  exercise: ExerciseType = "deadlift",
): AnalysisResult {
  const fixture = DEMO_FIXTURES[demoCase];
  return {
    job_id: `offline-${demoCase}`,
    exercise,
    form_score_pct: fixture.form_score_pct,
    peak_weight_kg: 120,
    rep_count: fixture.rep_count,
    target_reps: SYNTHETIC_TARGET_REPS,
    video_url: `/demos/${demoCase}.mp4`,
    frames: buildSyntheticFrames(demoCase, SYNTHETIC_TARGET_REPS),
    errors: fixture.errors.map((error) => ({ ...error })),
    insights: [...fixture.insights],
  };
}

const OFFLINE_DRILLS: Record<FaultCode, AccessoryDrill> = {
  weak_slack_pull: {
    name: "Slack Pull Drills",
    sets_reps: "4x4",
    target_weakness: FAULT_LABELS.weak_slack_pull,
    rationale:
      "Take 3-5 seconds to pull the slack out of the bar before the plates break the floor. Teaches lat and triceps tension so the bar never drifts forward at liftoff.",
  },
  lumbar_rounding: {
    name: "Back Extensions",
    sets_reps: "3x12",
    target_weakness: FAULT_LABELS.lumbar_rounding,
    rationale:
      "Build lumbar erector and glute endurance so the trunk holds its neutral angle once the bar breaks the floor. Squeeze the glutes at the top instead of arching.",
  },
  early_hip_rise: {
    name: "Romanian Deadlifts",
    sets_reps: "3x8",
    target_weakness: FAULT_LABELS.early_hip_rise,
    rationale:
      "Eccentric hamstring and glute control keeps the chest and hips rising together. Pause for one second at mid-shin to reinforce a patient first pull.",
  },
  lockout_stall: {
    name: "Rack Pulls",
    sets_reps: "4x5",
    target_weakness: FAULT_LABELS.lockout_stall,
    rationale:
      "Overload the top half of the pull from just below the knee to build glute drive and upper-back strength through the final hip extension.",
  },
};

/** Offline mirror of POST /api/v1/coach/recommendations. */
export function buildOfflineDrills(faultCodes: readonly FaultCode[]): AccessoryDrill[] {
  const requested = new Set(faultCodes);
  return FAULT_CODES.filter((code) => requested.has(code)).map((code) => ({ ...OFFLINE_DRILLS[code] }));
}

function makeWeek(doneDays: readonly string[]): WeeklyDay[] {
  return WEEKDAYS.map((day) => ({ day, done: doneDays.includes(day) }));
}

function makeTrend(rows: readonly (readonly [string, number, number])[]): TrendPoint[] {
  return rows.map(([week_label, weight_kg, form_score_pct]) => ({ week_label, weight_kg, form_score_pct }));
}

const OFFLINE_ANALYTICS: Record<ExerciseType, AnalyticsSummary> = {
  deadlift: {
    form_score_pct: 88,
    form_score_delta_pct: 3.5,
    peak_weight_kg: 120,
    monthly_weight_delta_kg: 7.5,
    weekly_consistency_done: 4,
    weekly_consistency_total: 5,
    weekly_days: makeWeek(["Mon", "Wed", "Fri", "Sat"]),
    trend_points: makeTrend([
      ["W1", 112.5, 79],
      ["W2", 112.5, 80.5],
      ["W3", 115, 82],
      ["W4", 117.5, 83],
      ["W5", 117.5, 85.5],
      ["W6", 120, 86],
      ["W7", 120, 87],
      ["W8", 120, 88],
    ]),
    projected_next_month_kg: 127.5,
  },
  back_squat: {
    form_score_pct: 91,
    form_score_delta_pct: 2.4,
    peak_weight_kg: 140,
    monthly_weight_delta_kg: 5,
    weekly_consistency_done: 5,
    weekly_consistency_total: 5,
    weekly_days: makeWeek(["Mon", "Wed", "Thu", "Fri", "Sat"]),
    trend_points: makeTrend([
      ["W1", 132.5, 86],
      ["W2", 135, 87],
      ["W3", 135, 88],
      ["W4", 137.5, 88.5],
      ["W5", 137.5, 89.5],
      ["W6", 140, 90],
      ["W7", 140, 90.5],
      ["W8", 140, 91],
    ]),
    projected_next_month_kg: 145,
  },
  bench_press: {
    form_score_pct: 84.5,
    form_score_delta_pct: -1,
    peak_weight_kg: 85,
    monthly_weight_delta_kg: 2.5,
    weekly_consistency_done: 3,
    weekly_consistency_total: 5,
    weekly_days: makeWeek(["Mon", "Thu", "Fri"]),
    trend_points: makeTrend([
      ["W1", 82.5, 86],
      ["W2", 82.5, 85.5],
      ["W3", 85, 86.5],
      ["W4", 85, 85],
      ["W5", 82.5, 84],
      ["W6", 85, 85],
      ["W7", 85, 84.5],
      ["W8", 85, 84.5],
    ]),
    projected_next_month_kg: 87.5,
  },
};

/* -- Resilient helpers used by pages (API first, offline fallback second) --- */

export interface FallbackResult<T> {
  data: T;
  /** True when the API was unreachable and offline demo fixtures were used. */
  offline: boolean;
}

/** Fetch a demo payload, falling back to offline fixtures when the API is down. */
export async function getDemoAnalysisWithFallback(
  demoCase: DemoCase,
  exercise: ExerciseType = "deadlift",
): Promise<FallbackResult<AnalysisResult>> {
  try {
    const data = await fetchDemoAnalysis(demoCase);
    // Demo endpoints always serve the deadlift baseline; align the label with
    // the exercise the athlete is exploring.
    return { data: { ...data, exercise }, offline: false };
  } catch {
    return { data: buildOfflineDemoResult(demoCase, exercise), offline: true };
  }
}

/** Fetch coach drills, falling back to the offline mapping when the API is down. */
export async function getCoachRecommendationsWithFallback(
  exercise: ExerciseType,
  faultCodes: readonly FaultCode[],
): Promise<FallbackResult<CoachRecommendationResponse>> {
  try {
    const data = await fetchCoachRecommendations(exercise, faultCodes);
    return { data, offline: false };
  } catch {
    return { data: { exercise, drills: buildOfflineDrills(faultCodes) }, offline: true };
  }
}

/** Fetch the analytics summary, falling back to offline fixtures when the API is down. */
export async function getAnalyticsSummaryWithFallback(
  exercise: ExerciseType,
): Promise<FallbackResult<AnalyticsSummary>> {
  try {
    const data = await fetchAnalyticsSummary(exercise);
    return { data, offline: false };
  } catch {
    return { data: OFFLINE_ANALYTICS[exercise], offline: true };
  }
}
