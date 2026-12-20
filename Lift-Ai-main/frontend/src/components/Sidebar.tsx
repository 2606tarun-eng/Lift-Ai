"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavIconName = "dashboard" | "coach" | "progress" | "method" | "community";

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: NavIconName;
}

export interface NavGroup {
  readonly heading: string;
  readonly items: readonly NavItem[];
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    heading: "Analyze",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      { href: "/accessory-coach", label: "Accessory Coach", icon: "coach" },
    ],
  },
  {
    heading: "Track",
    items: [{ href: "/progress", label: "Progress", icon: "progress" }],
  },
  {
    heading: "Learn",
    items: [
      { href: "/how-it-works", label: "How it works", icon: "method" },
      { href: "/community", label: "Community", icon: "community" },
    ],
  },
];

export function isNavItemActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Minimal barbell mark used in the sidebar, top bar and loading screen. */
export function BrandMark({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <rect x="2" y="9" width="2.6" height="6" rx="1" />
      <rect x="19.4" y="9" width="2.6" height="6" rx="1" />
      <rect x="6" y="10.6" width="12" height="2.8" rx="1" />
      <rect x="5" y="7.8" width="1.4" height="8.4" rx="0.7" />
      <rect x="17.6" y="7.8" width="1.4" height="8.4" rx="0.7" />
    </svg>
  );
}

/** Line icon set for navigation; stroke inherits `currentColor`. */
export function NavIcon({ name, className = "size-[18px]" }: { name: NavIconName; className?: string }) {
  const shared = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className,
  };

  switch (name) {
    case "dashboard":
      return (
        <svg {...shared}>
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "coach":
      return (
        <svg {...shared}>
          <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
        </svg>
      );
    case "progress":
      return (
        <svg {...shared}>
          <path d="M3.5 17.5 9 12l3.5 3.5L20 7.5" />
          <path d="M15.5 7.5H20V12" />
        </svg>
      );
    case "method":
      return (
        <svg {...shared}>
          <path d="M12 3.5 3.5 8 12 12.5 20.5 8 12 3.5Z" />
          <path d="m3.5 12 8.5 4.5 8.5-4.5" />
          <path d="m3.5 16 8.5 4.5 8.5-4.5" />
        </svg>
      );
    case "community":
    default:
      return (
        <svg {...shared}>
          <circle cx="9" cy="8.5" r="3" />
          <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" />
          <circle cx="16.5" cy="9.5" r="2.3" />
          <path d="M16.2 14.6c2 .2 3.6 1.5 4.3 4.4" />
        </svg>
      );
  }
}

/** Desktop sidebar. Hidden on small screens where TopBar renders the mobile nav. */
export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--lg-sidebar-width)] flex-col border-r border-hairline bg-charcoal/70 px-4 py-5 backdrop-blur-xl lg:flex">
      <Link
        href="/"
        className="flex items-center gap-2.5 rounded-sm px-2 outline-none focus-visible:ring-2 focus-visible:ring-chalk/50"
      >
        <span className="grid size-8 place-items-center rounded-[10px] border border-hairline-strong bg-obsidian text-chalk">
          <BrandMark />
        </span>
        <span className="flex flex-col leading-none">
          <span className="text-[13px] font-semibold tracking-[0.18em] text-chalk">LIFTGUARD</span>
          <span className="mt-1 text-[10px] font-medium tracking-[0.3em] text-ash">AI · FORM LAB</span>
        </span>
      </Link>

      <Link
        href="/select"
        className="mt-6 flex items-center justify-between rounded-xl border border-hairline-strong bg-chalk px-3.5 py-2.5 text-sm font-medium text-obsidian transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chalk/60 focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal"
      >
        New analysis
        <svg
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </Link>

      <nav aria-label="Primary" className="mt-7 flex-1 space-y-6 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading}>
            <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-ash">
              {group.heading}
            </p>
            <ul className="mt-2 space-y-0.5">
              {group.items.map((item) => {
                const active = isNavItemActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`group flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13.5px] transition ${
                        active
                          ? "bg-mist text-chalk"
                          : "text-chalk-muted hover:bg-mist/60 hover:text-chalk"
                      }`}
                    >
                      <NavIcon
                        name={item.icon}
                        className={`size-[18px] ${active ? "text-chalk" : "text-ash group-hover:text-chalk-muted"}`}
                      />
                      <span className="truncate">{item.label}</span>
                      {active ? (
                        <span className="ml-auto h-1 w-1 rounded-full bg-chalk" aria-hidden="true" />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="mt-6 rounded-xl border border-hairline bg-obsidian/60 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ash">Mode</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-chalk-muted">
            <span className="size-1.5 rounded-full bg-sage" aria-hidden="true" />
            Demo ready
          </span>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ash">
          Live Demo Mode serves typed sample payloads. Uploads switch to real CV when the backend
          flag is enabled.
        </p>
      </div>
    </aside>
  );
}
