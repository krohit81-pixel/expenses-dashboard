import "server-only";

export type Airport = {
  code: string;
  city: string;
  terminal?: string;
  localTime: string;
  zone: "IST" | "SGT";
};

type RohanaFlight = {
  id: string;
  departureDate: string;
  arrivalDate: string;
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

const flights: readonly RohanaFlight[] = [
  {
    id: "2026-12-09-sq424",
    departureDate: "2026-12-09",
    arrivalDate: "2026-12-09",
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
    departureDate: "2027-01-09",
    arrivalDate: "2027-01-09",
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

export function rohanaFlightsByMonth() {
  const groups = new Map<string, RohanaFlight[]>();
  const ordered = [...flights].sort(
    (a, b) =>
      a.departureDate.localeCompare(b.departureDate) ||
      a.from.localTime.localeCompare(b.from.localTime),
  );
  for (const flight of ordered) {
    const month = flight.departureDate.slice(0, 7);
    const group = groups.get(month) ?? [];
    group.push(flight);
    groups.set(month, group);
  }
  return [...groups];
}
