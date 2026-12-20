import type { TrendPoint } from "@/types";

interface ProgressChartProps {
  /** Weekly trend points, oldest first. */
  points: readonly TrendPoint[];
  className?: string;
}

const VIEW_WIDTH = 760;
const VIEW_HEIGHT = 320;
const PAD_LEFT = 54;
const PAD_RIGHT = 60;
const PAD_TOP = 28;
const PAD_BOTTOM = 42;
const PLOT_WIDTH = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = VIEW_HEIGHT - PAD_TOP - PAD_BOTTOM;
const GRID_LINES = 4;

function scale(value: number, domainMin: number, domainMax: number, rangeMin: number, rangeMax: number): number {
  if (domainMax === domainMin) return (rangeMin + rangeMax) / 2;
  const ratio = (value - domainMin) / (domainMax - domainMin);
  return rangeMin + ratio * (rangeMax - rangeMin);
}

function paddedBounds(values: readonly number[], minimumPadding: number): { min: number; max: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.18, minimumPadding);
  return { min: min - padding, max: max + padding };
}

/**
 * Dual-axis SVG line chart: peak weight in kg (chalk, left axis) against form
 * score in % (sage, right axis). Dependency-free so it renders as a server
 * component and stays deterministic in tests and snapshots.
 */
export default function ProgressChart({ points, className = "" }: ProgressChartProps) {
  if (points.length === 0) {
    return (
      <section
        className={`rounded-panel border border-hairline bg-charcoal p-5 shadow-panel ${className}`}
      >
        <p className="text-sm text-ash">No trend data yet. Log a session to plot Strength vs Form.</p>
      </section>
    );
  }

  const weights = points.map((point) => point.weight_kg);
  const forms = points.map((point) => point.form_score_pct);
  const weightBounds = paddedBounds(weights, 2.5);
  const rawFormBounds = paddedBounds(forms, 3);
  const formMin = Math.max(0, rawFormBounds.min);
  const formMax = Math.min(100, rawFormBounds.max);
  const safeFormMax = formMax > formMin ? formMax : Math.min(100, formMin + 1);

  const xFor = (index: number): number =>
    points.length === 1
      ? PAD_LEFT + PLOT_WIDTH / 2
      : PAD_LEFT + (index / (points.length - 1)) * PLOT_WIDTH;
  const weightY = (value: number): number =>
    PAD_TOP + PLOT_HEIGHT - scale(value, weightBounds.min, weightBounds.max, 0, PLOT_HEIGHT);
  const formY = (value: number): number =>
    PAD_TOP + PLOT_HEIGHT - scale(value, formMin, safeFormMax, 0, PLOT_HEIGHT);

  const weightCoords = points.map((point, index) => ({
    x: xFor(index),
    y: weightY(point.weight_kg),
  }));
  const formCoords = points.map((point, index) => ({
    x: xFor(index),
    y: formY(point.form_score_pct),
  }));

  const weightLine = weightCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const formLine = formCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const baselineY = PAD_TOP + PLOT_HEIGHT;
  const formArea =
    formCoords.length > 1
      ? `${PAD_LEFT},${baselineY} ${formLine} ${(PAD_LEFT + PLOT_WIDTH).toFixed(1)},${baselineY}`
      : "";

  const lastPoint = points[points.length - 1];
  const lastWeight = weightCoords[weightCoords.length - 1];
  const lastForm = formCoords[formCoords.length - 1];
  const firstPoint = points[0];

  return (
    <section
      className={`rounded-panel border border-hairline bg-charcoal p-5 shadow-panel sm:p-6 ${className}`}
      aria-labelledby="progress-chart-heading"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="lg-eyebrow">Last {points.length} weeks</p>
          <h2 id="progress-chart-heading" className="mt-1 text-base font-medium tracking-tight text-chalk">
            Strength vs Form trend
          </h2>
        </div>
        <ul className="flex items-center gap-4 text-[11px] text-chalk-muted">
          <li className="inline-flex items-center gap-2">
            <span className="h-0.5 w-4 rounded-full bg-chalk" aria-hidden="true" />
            Peak weight (kg)
          </li>
          <li className="inline-flex items-center gap-2">
            <span className="h-0.5 w-4 rounded-full bg-sage" aria-hidden="true" />
            Form score (%)
          </li>
        </ul>
      </div>

      <div className="mt-5">
        <svg
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          className="h-auto w-full"
          role="img"
          aria-label={`Dual trend chart. Peak weight moves from ${firstPoint?.weight_kg ?? 0} kg to ${lastPoint?.weight_kg ?? 0} kg; form score moves from ${firstPoint?.form_score_pct ?? 0}% to ${lastPoint?.form_score_pct ?? 0}%.`}
        >
          <title>Strength vs Form trend</title>

          {/* Horizontal grid + dual axis tick labels */}
          {Array.from({ length: GRID_LINES + 1 }, (_, index) => {
            const ratio = index / GRID_LINES;
            const y = PAD_TOP + ratio * PLOT_HEIGHT;
            const weightTick = weightBounds.max - ratio * (weightBounds.max - weightBounds.min);
            const formTick = safeFormMax - ratio * (safeFormMax - formMin);
            return (
              <g key={`grid-${index}`}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={PAD_LEFT + PLOT_WIDTH}
                  y2={y}
                  stroke="var(--lg-color-hairline)"
                  strokeWidth="1"
                />
                <text
                  x={PAD_LEFT - 12}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--lg-color-ash)"
                  fontFamily="var(--lg-font-mono)"
                >
                  {weightTick.toFixed(weightTick % 1 === 0 ? 0 : 1)}
                </text>
                <text
                  x={PAD_LEFT + PLOT_WIDTH + 12}
                  y={y + 4}
                  textAnchor="start"
                  fontSize="11"
                  fill="var(--lg-color-sage)"
                  fontFamily="var(--lg-font-mono)"
                >
                  {formTick.toFixed(0)}%
                </text>
              </g>
            );
          })}

          {/* X axis labels */}
          {points.map((point, index) => (
            <text
              key={`${point.week_label}-${index}`}
              x={xFor(index)}
              y={VIEW_HEIGHT - 14}
              textAnchor="middle"
              fontSize="11"
              fill="var(--lg-color-ash)"
              fontFamily="var(--lg-font-mono)"
            >
              {point.week_label}
            </text>
          ))}

          {/* Soft fill under the form line */}
          {formArea ? <polygon points={formArea} fill="var(--lg-color-sage)" opacity="0.07" /> : null}

          {/* Lines */}
          {points.length > 1 ? (
            <>
              <polyline
                points={weightLine}
                fill="none"
                stroke="var(--lg-color-chalk)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={formLine}
                fill="none"
                stroke="var(--lg-color-sage)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : null}

          {/* Markers */}
          {weightCoords.map((coord, index) => (
            <circle
              key={`weight-dot-${index}`}
              cx={coord.x}
              cy={coord.y}
              r="3.6"
              fill="var(--lg-color-charcoal)"
              stroke="var(--lg-color-chalk)"
              strokeWidth="2"
            />
          ))}
          {formCoords.map((coord, index) => (
            <circle
              key={`form-dot-${index}`}
              cx={coord.x}
              cy={coord.y}
              r="3.6"
              fill="var(--lg-color-charcoal)"
              stroke="var(--lg-color-sage)"
              strokeWidth="2"
            />
          ))}

          {/* End-point callouts */}
          {lastWeight && lastPoint ? (
            <text
              x={Math.max(PAD_LEFT + 44, lastWeight.x - 6)}
              y={Math.max(PAD_TOP + 10, lastWeight.y - 12)}
              textAnchor="end"
              fontSize="12"
              fontWeight="600"
              fill="var(--lg-color-chalk)"
              fontFamily="var(--lg-font-mono)"
            >
              {lastPoint.weight_kg.toFixed(1)} kg
            </text>
          ) : null}
          {lastForm && lastPoint ? (
            <text
              x={Math.max(PAD_LEFT + 44, lastForm.x - 6)}
              y={Math.min(PAD_TOP + PLOT_HEIGHT - 4, lastForm.y + 20)}
              textAnchor="end"
              fontSize="12"
              fontWeight="600"
              fill="var(--lg-color-sage)"
              fontFamily="var(--lg-font-mono)"
            >
              {lastPoint.form_score_pct.toFixed(1)}%
            </text>
          ) : null}
        </svg>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-ash">
        Left axis: peak weight lifted (kg). Right axis: form score (%). In production this series is
        produced by <code className="text-chalk-muted">analytics/sql/projections.sql</code>.
      </p>
    </section>
  );
}
