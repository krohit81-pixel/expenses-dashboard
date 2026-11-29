import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SectionLinkIcon } from "@/features/home/SectionLinkIcon";
import { Hero } from "@/components/ui/hero";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { cn } from "@/lib/utils";
import { SchoolReportHistory } from "@/features/home/SchoolReportHistory";
import { PrioritiesPanel } from "@/features/home/PrioritiesPanel";
import { savedPriorities } from "@/features/home/priorities";

export const metadata: Metadata = { title: "Home" };
export const runtime = "nodejs";
export const maxDuration = 90;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  if (!verifyAccessToken((await cookies()).get(ACCESS_COOKIE_NAME)?.value))
    redirect("/login?next=/home");
  const priorities = (await searchParams).section !== "school";
  const saved = priorities ? await savedPriorities() : null;
  return (
    <div>
      <Hero title="Home" />
      <div className="mx-auto grid max-w-6xl gap-5 p-5 sm:p-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="Home sections"
          className="grid grid-cols-2 gap-1 self-start rounded-[20px] bg-surface p-1 shadow-sm lg:grid-cols-1"
        >
          {(
            [
              {
                href: "/home",
                label: "My Priorities",
                section: "priorities",
                active: priorities,
              },
              {
                href: "/home?section=school",
                label: "CNS School Report",
                section: "school",
                active: !priorities,
              },
            ] as const
          ).map(({ href, label, section, active }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-12 items-center gap-2 rounded-2xl px-3 py-2 font-display text-sm font-semibold",
                active
                  ? "bg-accent-soft text-accent"
                  : "text-ink-soft hover:bg-bg",
              )}
            >
              <SectionLinkIcon section={section} />
              {label}
            </Link>
          ))}
        </nav>
        <section className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-ink">
              {priorities
                ? "Priorities for the next 5 days"
                : "CNS School Report"}
            </h2>
            {!priorities && (
              <Link
                href="/settings/school-email"
                className="text-sm font-semibold text-accent underline"
              >
                Email settings
              </Link>
            )}
          </div>
          {priorities ? (
            <PrioritiesPanel
              initial={saved?.data ?? null}
              unavailable={Boolean(saved?.error)}
            />
          ) : (
            <SchoolReportHistory />
          )}
        </section>
      </div>
    </div>
  );
}
