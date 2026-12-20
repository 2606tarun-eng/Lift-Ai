import type { WeeklyDay } from "@/types";
import { WEEKDAYS } from "@/types";

interface WeeklyTrackerProps {
  /** Mon-Sun activity flags. Missing weekdays render as rest days. */
  days: readonly WeeklyDay[];
  /** Completed planned sessions this week. */
  done: number;
  /** Planned sessions this week. */
  total: number;
  className?: string;
}

/** Mon-Sun consistency tracker with a completion bar and per-day state. */
export default function WeeklyTracker({ days, done, total, className = "" }: WeeklyTrackerProps) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const doneByDay = new Map(days.map((entry) => [entry.day, entry.done]));

  return (
    <section
      className={`rounded-panel border border-hairline bg-charcoal p-5 shadow-panel ${className}`}
      aria-labelledby="weekly-tracker-heading"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="lg-eyebrow">Mon — Sun</p>
          <h2 id="weekly-tracker-heading" className="mt-1 text-base font-medium tracking-tight text-chalk">
            Weekly consistency
          </h2>
        </div>
        <p className="text-right">
          <span className="font-mono text-2xl tabular-nums text-chalk">{done}</span>
          <span className="font-mono text-sm text-ash"> / {total}</span>
          <span className="mt-0.5 block text-[11px] text-ash">planned sessions</span>
        </p>
      </div>

      <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate" aria-hidden="true">
        <div className="h-full rounded-full bg-sage" style={{ width: `${pct}%` }} />
      </div>

      <ol className="mt-5 grid grid-cols-7 gap-1.5">
        {WEEKDAYS.map((day) => {
          const isDone = doneByDay.get(day) === true;
          return (
            <li
              key={day}
              className={`flex flex-col items-center gap-2 rounded-xl border px-1 py-2.5 ${
                isDone ? "border-sage/30 bg-sage/10" : "border-hairline bg-obsidian/50"
              }`}
            >
              <span
                aria-hidden="true"
                className={`text-[10px] font-semibold uppercase tracking-wider ${
                  isDone ? "text-chalk" : "text-ash"
                }`}
              >
                {day}
              </span>
              {isDone ? (
                <span
                  aria-hidden="true"
                  className="grid size-5 place-items-center rounded-full bg-sage text-obsidian"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="size-3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                </span>
              ) : (
                <span aria-hidden="true" className="size-5 rounded-full border border-hairline-strong" />
              )}
              <span className="sr-only">{`${day}: ${isDone ? "session complete" : "rest day"}`}</span>
            </li>
          );
        })}
      </ol>

      <p className="mt-4 text-xs leading-relaxed text-ash">
        {pct}% of this week&apos;s planned sessions are logged. Consistency counts completed
        lifting days, not volume.
      </p>
    </section>
  );
}
