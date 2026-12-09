import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { Hero } from "@/components/ui/hero";
import { calendarFeedKey, getAccessProfile } from "@/lib/access-gate";
import { ThemeToggleButton } from "@/features/settings/ThemeToggle";
import { TravelCalendarSection } from "@/features/travel/components/TravelCalendarSection";
import { buildSchoolCalendarItems } from "@/features/travel/school-items";
import { buildTravelWindows } from "@/features/travel/travel-windows";
import {
  expandRecurringOccurrences,
  widestRuleRange,
} from "@/lib/dates/recurring-calendar-events";
import { listCalendarEvents } from "@/services/CalendarEventService";
import { listRecurringCalendarEvents } from "@/services/RecurringCalendarEventService";
import { listTrips } from "@/services/TripService";

export const metadata: Metadata = {
  title: "Calendar",
};

export default async function CalendarPage() {
  const profile = await getAccessProfile();
  if (!profile) redirect("/login?next=%2Fcalendar");
  const canEdit = profile === "full";

  const [trips, calendarEvents, recurringRules, headerList] = await Promise.all(
    [
      listTrips(),
      listCalendarEvents(),
      listRecurringCalendarEvents(),
      headers(),
    ],
  );
  const schoolItems = buildSchoolCalendarItems();
  const travelWindows = buildTravelWindows();
  const ruleRange = widestRuleRange(recurringRules);
  const recurringOccurrences = ruleRange
    ? expandRecurringOccurrences(recurringRules, ruleRange.start, ruleRange.end)
    : [];

  // v3.6.4 — the real request host, so the subscribe link below works
  // unchanged on production, a Vercel preview deploy, or localhost,
  // with no hardcoded domain. webcal:// is what makes tapping the link
  // on an Apple device open Calendar.app's own "Add Subscription"
  // sheet directly, rather than just downloading a file.
  const host = headerList.get("host") ?? "";
  const feedPath = `/api/calendar.ics?key=${calendarFeedKey(profile)}`;
  const feedUrlHttps = `https://${host}${feedPath}`;
  const feedUrlWebcal = `webcal://${host}${feedPath}`;

  return (
    <div>
      <Hero
        title="Calendar"
        topRightAction={<ThemeToggleButton />}
        sharedAccess={!canEdit}
      />

      <div className="space-y-8 p-5 sm:p-8">
        <TravelCalendarSection
          trips={trips}
          schoolItems={schoolItems}
          calendarEvents={calendarEvents}
          recurringRules={recurringRules}
          recurringOccurrences={recurringOccurrences}
          travelWindows={travelWindows}
          canEdit={canEdit}
        />

        <div className="rounded-[20px] bg-surface p-5 shadow-[0_1px_2px_rgba(28,20,36,0.04),0_4px_14px_rgba(28,20,36,0.05)]">
          <h2 className="mb-1.5 font-display text-[13px] font-bold text-ink">
            Subscribe in Apple Calendar
          </h2>
          <p className="mb-3 text-[11.5px] leading-relaxed text-ink-faint">
            Adds every trip, school date, and class on this page to your own
            calendar app, and keeps it updated automatically — no re-importing
            needed when something changes here.
          </p>
          <a
            href={feedUrlWebcal}
            className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 font-display text-xs font-bold text-white"
          >
            Subscribe
          </a>
          <p className="mt-3 break-all text-[10.5px] text-ink-faint">
            Other apps (Google Calendar, Outlook): add a calendar from URL using{" "}
            {feedUrlHttps}
            <span className="mt-1 block">
              Keep this subscription link private.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
