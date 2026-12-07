export const ticketFields = [
  { key: "travellers", label: "Travellers (comma-separated)", required: true },
  { key: "airline", label: "Airline", required: true },
  { key: "flightNumber", label: "Flight number", required: true },
  { key: "departureCode", label: "Departure airport code", required: true },
  { key: "departureCity", label: "Departure city" },
  { key: "departureTerminal", label: "Departure terminal" },
  {
    key: "departureDate",
    label: "Departure date (local)",
    type: "date",
    required: true,
  },
  {
    key: "departureTime",
    label: "Departure time (local)",
    type: "time",
    required: true,
  },
  {
    key: "departureOffset",
    label: "Departure UTC offset",
    placeholder: "+05:30",
    required: true,
  },
  { key: "arrivalCode", label: "Arrival airport code", required: true },
  { key: "arrivalCity", label: "Arrival city" },
  { key: "arrivalTerminal", label: "Arrival terminal" },
  {
    key: "arrivalDate",
    label: "Arrival date (local)",
    type: "date",
    required: true,
  },
  {
    key: "arrivalTime",
    label: "Arrival time (local)",
    type: "time",
    required: true,
  },
  {
    key: "arrivalOffset",
    label: "Arrival UTC offset",
    placeholder: "+08:00",
    required: true,
  },
  { key: "cabin", label: "Cabin / fare" },
  { key: "seat", label: "Seat(s)" },
  { key: "checkedBaggage", label: "Checked baggage" },
  { key: "cabinBaggage", label: "Cabin baggage" },
  { key: "aircraft", label: "Aircraft" },
  { key: "status", label: "Booking status" },
  { key: "bookingReference", label: "Booking reference (private)" },
] as const satisfies readonly {
  key: string;
  label: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
}[];

export type TicketField = (typeof ticketFields)[number]["key"];
export type TicketDraft = Record<TicketField, string>;
export type PublicTicket = Omit<TicketDraft, "bookingReference">;
export const MAX_TICKET_LEGS = 6;
export const MAX_TICKET_IMAGE_BYTES = 4 * 1024 * 1024;

const airportOffsets: Readonly<Record<string, string>> = {
  AMD: "+05:30",
  BLR: "+05:30",
  BOM: "+05:30",
  CCU: "+05:30",
  COK: "+05:30",
  DEL: "+05:30",
  GOI: "+05:30",
  GOX: "+05:30",
  HYD: "+05:30",
  MAA: "+05:30",
  PNQ: "+05:30",
  SIN: "+08:00",
  HKG: "+08:00",
  KUL: "+08:00",
  BKK: "+07:00",
  DXB: "+04:00",
  AUH: "+04:00",
  DOH: "+03:00",
};

export function knownAirportOffset(code: string) {
  return /^[A-Z]{3}$/.test(code) ? airportOffsets[code] : undefined;
}

export function readTicketDraft(value: Record<string, unknown>): TicketDraft {
  return Object.fromEntries(
    ticketFields.map(({ key }) => [
      key,
      typeof value[key] === "string" ? value[key].trim().slice(0, 240) : "",
    ]),
  ) as TicketDraft;
}
