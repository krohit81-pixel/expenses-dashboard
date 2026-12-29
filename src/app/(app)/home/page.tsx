import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { Hero } from "@/components/ui/hero";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { HomeSections } from "@/features/home/HomeSections";
import { SchoolReportHistory } from "@/features/home/SchoolReportHistory";
import { PrioritiesPanel } from "@/features/home/PrioritiesPanel";
import { WeeklyPriorities } from "@/features/home/WeeklyPriorities";
import { savedPriorities } from "@/features/home/priorities";

export const metadata: Metadata = { title: "Home" };
export const runtime = "nodejs";
export const maxDuration = 90;

async function SavedPrioritiesPanel() {
  const saved = await savedPriorities();
  return (
    <PrioritiesPanel
      initial={saved.data ?? null}
      unavailable={Boolean(saved.error)}
    />
  );
}

function LoadingReport() {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-ink-soft">
      <LoaderCircle
        size={17}
        className="animate-spin motion-reduce:animate-none"
        aria-hidden="true"
      />
      Loading saved report…
    </p>
  );
}

export default async function HomePage() {
  if (!verifyAccessToken((await cookies()).get(ACCESS_COOKIE_NAME)?.value))
    redirect("/login?next=/home");

  return (
    <div>
      <Hero />
      <HomeSections
        weekly={
          <Suspense fallback={<LoadingReport />}>
            <WeeklyPriorities />
          </Suspense>
        }
        priorities={
          <Suspense fallback={<LoadingReport />}>
            <SavedPrioritiesPanel />
          </Suspense>
        }
        school={
          <Suspense fallback={<LoadingReport />}>
            <SchoolReportHistory />
          </Suspense>
        }
      />
    </div>
  );
}
