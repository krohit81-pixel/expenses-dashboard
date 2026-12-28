import "server-only";
import { todayISODate } from "@/lib/dates/calendar-grid";
import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";
import { readTicketDraft } from "./ticket-fields";

export type Airport = {
  code: string;
  city: string;
  terminal?: string;
  localTime: string;
  zone: string;
};

type TravelFlight = {
  id: string;
  originalId?: string;
  travellers: string;
  bookingReference?: string;
  departureDate: string;
  arrivalDate: string;
  arrivalAt: string;
  airline: string;
  number: string;
  from: Airport;
  to: Airport;
  duration: string;
  cabin: string;
  status: string;
  checkedBaggage: string;
  cabinBaggage?: string;
  seat?: string;
  aircraft?: string;
};

const originalFlights: readonly TravelFlight[] = [
  {
    id: "2026-12-09-sq424",
    travellers: "Rohana Rohit Kohli",
    departureDate: "2026-12-09",
    arrivalDate: "2026-12-09",
    arrivalAt: "2026-12-09T21:50:00+05:30",
    airline: "Singapore Airlines",
    number: "SQ 424",
    from: {
      code: "SIN",
      city: "Singapore Changi",
      terminal: "3",
      localTime: "18:50",
      zone: "SGT",
    },
    to: {
      code: "BOM",
      city: "Mumbai",
      terminal: "2",
      localTime: "21:50",
      zone: "IST",
    },
    duration: "5h 30m · Nonstop",
    cabin: "Economy",
    status: "Confirmed",
    checkedBaggage: "30 kg",
    cabinBaggage: "1 piece",
  },
  {
    id: "2027-01-09-sq421",
    travellers: "Rohana Rohit Kohli",
    departureDate: "2027-01-09",
    arrivalDate: "2027-01-09",
    arrivalAt: "2027-01-09T19:50:00+08:00",
    airline: "Singapore Airlines",
    number: "SQ 421",
    from: {
      code: "BOM",
      city: "Mumbai",
      terminal: "2",
      localTime: "11:50",
      zone: "IST",
    },
    to: {
      code: "SIN",
      city: "Singapore Changi",
      localTime: "19:50",
      zone: "SGT",
    },
    duration: "5h 30m · Nonstop",
    cabin: "Economy Advantage",
    status: "Confirmed",
    checkedBaggage: "30 kg",
    aircraft: "Boeing 787-10",
  },
];

export async function travelFlightsByMonth(
  includeBookingReferences: boolean,
  now = new Date(),
) {
  const db = createServiceClient();
  const columns = "id,details,departure_at,arrival_at";
  const rows = await (
    includeBookingReferences
      ? db.from("travel_flights").select(`${columns},booking_reference`)
      : db.from("travel_flights").select(columns)
  )
    .eq("user_id", OWNER_USER_ID)
    .order("departure_at");

  const imported: TravelFlight[] = (rows.data ?? []).flatMap((row) => {
    if (
      !row.details ||
      typeof row.details !== "object" ||
      Array.isArray(row.details)
    )
      return [];
    const ticket = readTicketDraft(row.details);
    if (!ticket.departureDate || !ticket.arrivalDate || !ticket.flightNumber)
      return [];
    const duration =
      (Date.parse(row.arrival_at) - Date.parse(row.departure_at)) / 60_000;
    const zone = (offset: string) =>
      offset === "+05:30"
        ? "IST"
        : offset === "+08:00"
          ? "UTC+08:00"
          : `UTC${offset}`;
    // An explicitly reissued ticket can replace a legacy catalogue entry even
    // when its flight number or date changes. Keep the replacement itinerary
    // in the private imported-flight record, not in the source catalogue.
    const supersedesOriginalId = row.details.supersedesOriginalId;
    const matchesOriginal = originalFlights.find(
      (original) =>
        original.from.code === ticket.departureCode &&
        original.to.code === ticket.arrivalCode &&
        /(?:^|,\s*)Rohana(?:\s|,|$)/i.test(ticket.travellers) &&
        (original.id === supersedesOriginalId ||
          (original.departureDate === ticket.departureDate &&
            original.number === ticket.flightNumber)),
    );
    return [
      {
        id: row.id,
        originalId: matchesOriginal?.id,
        travellers: ticket.travellers,
        bookingReference:
          includeBookingReferences &&
          "booking_reference" in row &&
          typeof row.booking_reference === "string"
            ? row.booking_reference
            : undefined,
        departureDate: ticket.departureDate,
        arrivalDate: ticket.arrivalDate,
        arrivalAt: row.arrival_at,
        airline: ticket.airline,
        number: ticket.flightNumber,
        from: {
          code: ticket.departureCode,
          city: ticket.departureCity,
          terminal: ticket.departureTerminal,
          localTime: ticket.departureTime,
          zone: zone(ticket.departureOffset),
        },
        to: {
          code: ticket.arrivalCode,
          city: ticket.arrivalCity,
          terminal: ticket.arrivalTerminal,
          localTime: ticket.arrivalTime,
          zone: zone(ticket.arrivalOffset),
        },
        duration: `${Math.floor(duration / 60)}h ${String(duration % 60).padStart(2, "0")}m`,
        cabin: ticket.cabin,
        status: ticket.status,
        checkedBaggage: ticket.checkedBaggage,
        cabinBaggage: ticket.cabinBaggage,
        aircraft: ticket.aircraft,
        seat: ticket.seat,
      },
    ];
  });
  const ordered = [
    ...originalFlights.filter(
      (flight) => !imported.some((entry) => entry.originalId === flight.id),
    ),
    ...imported,
  ].sort(
    (a, b) =>
      a.departureDate.localeCompare(b.departureDate) ||
      a.from.localTime.localeCompare(b.from.localTime),
  );
  const today = todayISODate(now);
  const past = new Map<string, TravelFlight[]>();
  const upcoming = new Map<string, TravelFlight[]>();
  for (const flight of ordered) {
    const arrivalDay = todayISODate(new Date(flight.arrivalAt));
    const groups = arrivalDay < today ? past : upcoming;
    const month = flight.departureDate.slice(0, 7);
    const group = groups.get(month) ?? [];
    group.push(flight);
    groups.set(month, group);
  }
  return {
    past: [...past].reverse(),
    upcoming: [...upcoming],
    unavailable: Boolean(rows.error),
  };
}
