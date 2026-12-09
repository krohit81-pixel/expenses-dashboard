import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ChevronDown, LockKeyhole, Plane } from "lucide-react";

import { Hero } from "@/components/ui/hero";
import { ThemeToggleButton } from "@/features/settings/ThemeToggle";
import { airlineColours } from "@/features/travel/airline-colours";
import {
  travelFlightsByMonth,
  type Airport,
} from "@/features/travel/flight-catalogue";
import { getAccessProfile } from "@/lib/access-gate";
import { serverEnv } from "@/lib/env/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Travel",
  robots: { index: false, follow: false },
};

const monthName = new Intl.DateTimeFormat("en-IN", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dateName = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  weekday: "short",
  timeZone: "UTC",
});
const dateLabel = (date: string) =>
  dateName.format(new Date(`${date}T00:00:00Z`));

function AirportDetails({
  airport,
  date,
  arrival,
}: {
  airport: Airport;
  date: string;
  arrival?: boolean;
}) {
  return (
    <div className={arrival ? "text-right" : undefined}>
      <p className="text-[11px] font-semibold text-white/85">
        {arrival ? "Arrives" : "Departs"}
      </p>
      <p className="font-display text-3xl font-extrabold leading-none tracking-tight sm:text-4xl">
        {airport.code}
      </p>
      <p className="mt-1 text-xs text-white/85 sm:text-sm">{airport.city}</p>
      <p className="mt-2 font-display text-lg font-bold tabular-nums sm:text-xl">
        {airport.localTime}{" "}
        <span className="text-[11px] text-white/85">{airport.zone}</span>
      </p>
      <p className="text-xs text-white/85">{dateLabel(date)}</p>
      <p className="mt-1 text-xs text-white/85">
        {airport.terminal
          ? `Terminal ${airport.terminal}`
          : "Terminal not shown"}
      </p>
    </div>
  );
}

function FlightMonths({
  groups,
  prefix,
  isLoggedIn,
  privatePnrs,
}: {
  groups: Awaited<ReturnType<typeof travelFlightsByMonth>>["upcoming"];
  prefix: "past" | "upcoming";
  isLoggedIn: boolean;
  privatePnrs: Record<string, unknown>;
}) {
  return (
    <div className="space-y-7">
      {groups.map(([month, flights]) => (
        <section key={month} aria-labelledby={`${prefix}-${month}`}>
          <h2
            id={`${prefix}-${month}`}
            className="mb-3 font-display text-xl font-extrabold tracking-tight text-ink"
          >
            {monthName.format(new Date(`${month}-01T00:00:00Z`))}
          </h2>
          <div className="grid items-start gap-4 md:grid-cols-[repeat(auto-fit,minmax(280px,1fr))]">
            {flights.map((flight) => {
              const colours = airlineColours(flight.airline, flight.number);
              const pnr =
                flight.bookingReference ??
                privatePnrs[flight.originalId ?? flight.id];
              const bookingReference =
                typeof pnr === "string" && /^[A-Z0-9]{5,8}$/.test(pnr)
                  ? pnr
                  : null;
              const facts = [
                ["Travellers", flight.travellers],
                ["Cabin", flight.cabin || "Not shown on ticket"],
                ["Seat", flight.seat || "Not shown on ticket"],
                [
                  "Checked baggage",
                  flight.checkedBaggage || "Not shown on ticket",
                ],
                ...(flight.cabinBaggage
                  ? [["Cabin baggage", flight.cabinBaggage]]
                  : []),
                ...(flight.aircraft ? [["Aircraft", flight.aircraft]] : []),
              ];
              return (
                <article
                  key={flight.id}
                  className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm"
                  aria-label={`${flight.number} ${flight.from.code} to ${flight.to.code}`}
                >
                  <div
                    className="relative overflow-hidden border-b-2 p-4 text-white sm:p-5"
                    style={{
                      backgroundImage: colours.gradient,
                      borderColor: colours.accent,
                    }}
                  >
                    <div className="mb-4 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Plane
                          className="size-4 shrink-0"
                          style={{ color: colours.accent }}
                          aria-hidden="true"
                        />
                        <h3 className="font-display text-sm font-extrabold">
                          {flight.airline} · {flight.number}
                        </h3>
                      </div>
                      {flight.status && (
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/90">
                          {flight.status}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <AirportDetails
                        airport={flight.from}
                        date={flight.departureDate}
                      />
                      <div
                        className="grid justify-items-center gap-1 text-center text-[10px] font-medium"
                        style={{ color: colours.accent }}
                      >
                        <ArrowRight className="size-5" aria-hidden="true" />
                        {flight.duration}
                      </div>
                      <AirportDetails
                        airport={flight.to}
                        date={flight.arrivalDate}
                        arrival
                      />
                    </div>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-1 right-4 flex -skew-x-[35deg] gap-1"
                      style={{ color: colours.accent }}
                    >
                      <span className="h-1 w-9 bg-current" />
                      <span className="h-1 w-4 bg-current opacity-45" />
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-3 p-4 sm:p-5">
                    {facts.map(([label, value]) => (
                      <div
                        key={label}
                        className={
                          label === "Travellers" ? "col-span-2" : undefined
                        }
                      >
                        <dt className="text-[11px] text-ink-faint">{label}</dt>
                        <dd className="text-sm font-semibold text-ink">
                          {value}
                        </dd>
                      </div>
                    ))}
                    <div>
                      <dt className="text-[11px] text-ink-faint">
                        Booking reference (PNR)
                      </dt>
                      <dd className="text-sm font-semibold text-ink">
                        {isLoggedIn ? (
                          (bookingReference ?? "Not configured")
                        ) : (
                          <Link
                            href="/login?next=%2Ftravel"
                            className="inline-flex items-center gap-1 text-accent underline underline-offset-2"
                          >
                            <LockKeyhole
                              className="size-3"
                              aria-hidden="true"
                            />{" "}
                            Full access required
                          </Link>
                        )}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default async function TravelPage() {
  const profile = await getAccessProfile();
  if (!profile) redirect("/login?next=%2Ftravel");
  const isLoggedIn = profile === "full";
  let privatePnrs: Record<string, unknown> = {};
  if (isLoggedIn && serverEnv.ROHANA_TRAVEL_PNRS) {
    try {
      const value: unknown = JSON.parse(serverEnv.ROHANA_TRAVEL_PNRS);
      if (value && typeof value === "object" && !Array.isArray(value))
        privatePnrs = value as Record<string, unknown>;
    } catch {
      // Malformed private configuration should not prevent access to the itinerary.
    }
  }
  const { past, upcoming, unavailable } =
    await travelFlightsByMonth(isLoggedIn);

  return (
    <div>
      <Hero
        title="Travel"
        topRightAction={<ThemeToggleButton />}
        sharedAccess={!isLoggedIn}
      />
      <div className="mx-auto max-w-4xl space-y-7 px-4 py-6 sm:px-8 sm:py-9">
        {unavailable && (
          <p className="text-sm text-ink-faint">
            Imported flights are temporarily unavailable.
          </p>
        )}
        <details className="group rounded-2xl border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-2xl px-4 py-3 font-display text-base font-extrabold text-ink [&::-webkit-details-marker]:hidden">
            Past Travel Events
            <ChevronDown
              className="size-5 text-ink-faint transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="border-t border-line bg-bg px-4 py-4 sm:p-5">
            {past.length ? (
              <FlightMonths
                groups={past}
                prefix="past"
                isLoggedIn={isLoggedIn}
                privatePnrs={privatePnrs}
              />
            ) : (
              <p className="text-sm text-ink-faint">No past travel events.</p>
            )}
          </div>
        </details>
        {upcoming.length ? (
          <FlightMonths
            groups={upcoming}
            prefix="upcoming"
            isLoggedIn={isLoggedIn}
            privatePnrs={privatePnrs}
          />
        ) : (
          <p className="text-sm text-ink-faint">No upcoming travel.</p>
        )}
      </div>
    </div>
  );
}
