"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { BrandMark, isNavItemActive, NAV_GROUPS, NavIcon } from "@/components/Sidebar";
import { EXERCISE_LABELS } from "@/types";
import type { ExerciseType } from "@/types";

interface TopBarProps {
  /** Page title shown as the h1 of the view. */
  title: string;
  /** Short section label shown above the title. */
  section: string;
  /** Exercise currently in view, rendered as a pill when provided. */
  exercise?: ExerciseType | null;
}

/**
 * Sticky top bar shared by every app view. On screens below `lg` it also hosts
 * the primary navigation (the desktop Sidebar is hidden there).
 */
export default function TopBar({ title, section, exercise = null }: TopBarProps) {
  const pathname = usePathname();
  const items = NAV_GROUPS.flatMap((group) => group.items);

  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-obsidian/85 backdrop-blur-xl">
      <div className="flex h-[var(--lg-topbar-height)] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            aria-label="LiftGuard AI home"
            className="grid size-8 shrink-0 place-items-center rounded-[10px] border border-hairline-strong bg-charcoal text-chalk lg:hidden"
          >
            <BrandMark />
          </Link>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-ash">{section}</p>
            <h1 className="truncate text-[15px] font-medium tracking-tight text-chalk sm:text-base">
              {title}
            </h1>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {exercise ? (
            <span className="hidden items-center rounded-full border border-hairline bg-charcoal px-2.5 py-1 text-[11px] font-medium text-chalk-muted sm:inline-flex">
              {EXERCISE_LABELS[exercise]}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-charcoal px-2.5 py-1 text-[11px] font-medium text-chalk-muted">
            <span className="size-1.5 rounded-full bg-sage" aria-hidden="true" />
            Demo mode
          </span>
          <Link
            href="/select"
            className="hidden rounded-full border border-hairline-strong px-3 py-1 text-[11px] font-medium text-chalk transition hover:bg-mist sm:inline-flex"
          >
            Switch lift
          </Link>
        </div>
      </div>

      <nav aria-label="Mobile" className="flex gap-1 overflow-x-auto border-t border-hairline px-3 py-2 lg:hidden">
        {items.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                active ? "bg-chalk text-obsidian" : "text-chalk-muted hover:bg-mist hover:text-chalk"
              }`}
            >
              <NavIcon name={item.icon} className="size-3.5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
