import type { AccessoryDrill } from "@/types";

interface AccessoryCardProps {
  drill: AccessoryDrill;
  /** Zero-based position used for the "01 / 02 …" numbering. */
  index: number;
  className?: string;
}

/** Prescription card rendered by the Smart Accessory Coach view. */
export default function AccessoryCard({ drill, index, className = "" }: AccessoryCardProps) {
  return (
    <article
      className={`flex h-full flex-col rounded-panel border border-hairline bg-charcoal p-5 shadow-panel transition duration-300 ease-smooth hover:-translate-y-0.5 hover:border-hairline-strong ${className}`}
    >
      <div className="flex items-start justify-between gap-4">
        <span className="font-mono text-[11px] tabular-nums text-ash">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="rounded-full border border-sage/30 bg-sage/10 px-2.5 py-1 font-mono text-[11px] font-medium text-sage">
          {drill.sets_reps}
        </span>
      </div>

      <h3 className="mt-5 text-xl font-medium tracking-tight text-chalk">{drill.name}</h3>
      <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-ash">
        Targets · <span className="text-chalk-muted">{drill.target_weakness}</span>
      </p>
      <p className="mt-3 flex-1 text-[13.5px] leading-relaxed text-chalk-muted">{drill.rationale}</p>

      <div className="mt-5 flex items-center gap-3 border-t border-hairline pt-4">
        <svg
          viewBox="0 0 24 24"
          className="size-4 shrink-0 text-ash"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
        </svg>
        <span className="text-xs text-ash">Prescription from the Smart Accessory Coach</span>
      </div>
    </article>
  );
}
