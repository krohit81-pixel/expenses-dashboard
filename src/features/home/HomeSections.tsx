"use client";

import type { MouseEvent, ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BriefcaseBusiness, ListChecks, Mail } from "lucide-react";
import { cn } from "@/lib/utils";

const sections = [
  { href: "/home", label: "My Priorities", icon: ListChecks },
  { href: "/home?section=school", label: "CNS School Report", icon: Mail },
  { href: "/home/work", label: "Work — Mizuho", icon: BriefcaseBusiness },
];

export function HomeSections({
  priorities,
  school,
  work,
}: {
  priorities?: ReactNode;
  school?: ReactNode;
  work?: ReactNode;
}) {
  const section = useSearchParams().get("section");
  const schoolSelected = section === "school";
  const workSelected = work !== undefined;

  function select(
    event: MouseEvent<HTMLAnchorElement>,
    href: string,
    active: boolean,
  ) {
    if (
      workSelected ||
      href === "/home/work" ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    // The panels are already mounted. Keep the URL and Back button in sync
    // without asking the server to render Home again.
    if (!active) window.history.pushState(null, "", href);
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-5 p-5 sm:p-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav
        aria-label="Home sections"
        className="grid grid-cols-3 gap-1 self-start rounded-[20px] bg-surface p-1 shadow-sm lg:grid-cols-1"
      >
        {sections.map(({ href, label, icon: Icon }, index) => {
          const active = index === (workSelected ? 2 : schoolSelected ? 1 : 0);
          return (
            <a
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={(event) => select(event, href, active)}
              className={cn(
                "flex min-h-12 items-center gap-2 rounded-2xl px-2 py-2 font-display text-xs font-semibold sm:px-3 sm:text-sm",
                active
                  ? "bg-accent-soft text-accent"
                  : "text-ink-soft hover:bg-bg",
              )}
            >
              <Icon size={17} className="shrink-0" aria-hidden="true" />
              {label}
            </a>
          );
        })}
      </nav>
      <section
        hidden={schoolSelected || workSelected}
        className="min-w-0 space-y-4"
      >
        {priorities}
      </section>
      <section
        hidden={!schoolSelected || workSelected}
        className="min-w-0 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold text-ink">
            CNS School Report
          </h2>
          <Link
            href="/settings/school-email"
            className="text-sm font-semibold text-accent underline"
          >
            Email settings
          </Link>
        </div>
        {school}
      </section>
      {workSelected && <section className="min-w-0 space-y-4">{work}</section>}
    </div>
  );
}
