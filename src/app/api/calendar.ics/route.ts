import { NextResponse } from "next/server";
import ical from "ical-generator";

import { listCalendarEvents } from "@/services/CalendarEventService";
import { listRecurringCalendarEvents } from "@/services/RecurringCalendarEventService";
import { listTrips } from "@/services/TripService";
import { buildSchoolCalendarItems } from "@/features/travel/school-items";
import { getAccessProfile, verifyCalendarFeedKey } from "@/lib/access-gate";
import { buildCalendarFeedEvents } from "@/lib/ical/build-calendar-feed";

// ical-generator constructs real Date objects and does its own text
// serialization -- no Edge-incompatible APIs, but Node is the
// established default runtime for this app's other route handlers.
export const runtime = "nodejs";

// Native calendar clients use the private subscription key instead of a cookie.
export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  if (!verifyCalendarFeedKey(key) && !(await getAccessProfile())) {
    return new NextResponse(null, {
      status: 401,
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  const [trips, calendarEvents, recurringRules] = await Promise.all([
    listTrips(),
    listCalendarEvents(),
    listRecurringCalendarEvents(),
  ]);
  const schoolItems = buildSchoolCalendarItems();

  const calendar = ical({
    name: "Atlas Calendar",
    // Deliberately NOT setting a calendar-level `timezone` here --
    // confirmed (by generating a real feed and diffing) that
    // ical-generator formats DTSTAMP using the RUNNING PROCESS's own
    // local Date getters whenever this is set, not a real IANA
    // conversion -- correct by coincidence in a sandbox whose system
    // timezone happens to be Asia/Calcutta, wrong (silently shifted)
    // on Vercel's actual UTC runtime. Every timed event uses a real
    // UTC-instant Date with no per-event `timezone` field either, for
    // the same root cause -- see utcInstant's own comment in
    // build-calendar-feed.ts for the full story (and why a real
    // Singapore/IST offset per person, not one shared floating time,
    // is what Rohana's own Singapore-time classes actually need).
    prodId: { company: "Atlas", product: "Calendar Feed", language: "EN" },
    // A refresh-interval hint -- Apple Calendar applies its own
    // background-refresh cadence regardless, but it's a harmless,
    // standard thing to declare.
    ttl: 6 * 60 * 60,
    events: buildCalendarFeedEvents(
      trips,
      schoolItems,
      calendarEvents,
      recurringRules,
    ),
  });

  return new NextResponse(calendar.toString(), {
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Type": "text/calendar; charset=utf-8",
    },
  });
}
