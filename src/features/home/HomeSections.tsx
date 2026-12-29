"use client";

import type { MouseEvent, ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { cn } from "@/lib/utils";

const sections = [
  { href: "/home", label: "My Priorities" },
  { href: "/home?section=school", label: "CNS" },
  { href: "/home/work", label: "Mizuho" },
  { href: "/home?section=details", label: "Written priorities" },
];

export function HomeSections({
  weekly,
  priorities,
  school,
  work,
}: {
  weekly?: ReactNode;
  priorities?: ReactNode;
  school?: ReactNode;
  work?: ReactNode;
}) {
  const section = useSearchParams().get("section");
  const workSelected = work !== undefined;
  const schoolSelected = !workSelected && section === "school";
  const detailsSelected = !workSelected && section === "details";
  const weeklySelected = !workSelected && !schoolSelected && !detailsSelected;
  const activeHref = workSelected
    ? "/home/work"
    : schoolSelected
      ? "/home?section=school"
      : detailsSelected
        ? "/home?section=details"
        : "/home";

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
    <div className="mx-auto max-w-3xl space-y-4 px-3 py-3 sm:p-6">
      <section hidden={!weeklySelected} aria-label="Weekly priorities">
        {weekly}
      </section>
      <nav
        aria-label="Home sections"
        className="flex items-center gap-x-1 overflow-x-auto border-b border-line"
      >
        {sections.map(({ href, label }) => {
          const active = href === activeHref;
          return (
            <a
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={(event) => select(event, href, active)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-2 text-xs font-medium sm:px-3 sm:text-sm",
                active
                  ? "border-accent text-accent"
                  : "border-transparent text-ink-soft hover:text-ink",
              )}
            >
              {label}
            </a>
          );
        })}
      </nav>
      <section hidden={!detailsSelected} className="min-w-0">
        {priorities}
      </section>
      <section hidden={!schoolSelected} className="min-w-0 space-y-4">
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
