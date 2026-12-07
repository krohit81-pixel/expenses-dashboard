import { createHash } from "node:crypto";
import { z } from "zod";
import {
  createCalendarEventInputSchema,
  zTimeOfDay,
} from "@/features/calendar/schemas";
import { knownAirportOffset, type TicketDraft } from "./ticket-fields";
import { knownTravelers } from "./travelers";

const dateSchema = z.iso.date();
const airportCode = /^[A-Z]{3}$/;
const offset = /^[+-](?:0\d|1[0-3]):[0-5]\d$|^[+-]14:00$/;

export function prepareTicket(draft: TicketDraft) {
  const travellers = [
    ...new Set(
      draft.travellers
        .split(/[,\n]+/)
        .map((name) => name.trim().replace(/\s+/g, " "))
        .filter(Boolean),
    ),
  ];
  if (
    !travellers.length ||
    travellers.length > 8 ||
    travellers.some((name) => name.length > 60)
  )
    throw new Error(
      "Enter up to eight traveller names, each at most 60 characters.",
    );
  const departureCode = draft.departureCode.toUpperCase();
  const arrivalCode = draft.arrivalCode.toUpperCase();
  const number = draft.flightNumber
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/^([A-Z0-9]{2})[-\u2010-\u2015\u2212](?=\d)/, "$1");
  if (!draft.airline || draft.airline.length > 60)
    throw new Error("Enter an airline name of up to 60 characters.");
  if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(number))
    throw new Error("Enter a flight number such as 6E-6359 or SQ 424.");
  if (
    !airportCode.test(departureCode) ||
    !airportCode.test(arrivalCode) ||
    departureCode === arrivalCode
  )
    throw new Error(
      "Enter different three-letter departure and arrival airport codes.",
    );
  for (const [label, day, time, utc, code] of [
    [
      "Departure",
      draft.departureDate,
      draft.departureTime,
      draft.departureOffset,
      departureCode,
    ],
    [
      "Arrival",
      draft.arrivalDate,
      draft.arrivalTime,
      draft.arrivalOffset,
      arrivalCode,
    ],
  ]) {
    if (
      !dateSchema.safeParse(day).success ||
      !zTimeOfDay.safeParse(time).success ||
      !offset.test(utc)
    )
      throw new Error(
        `${label} needs a local date and time and a UTC offset such as +05:30.`,
      );
    const knownOffset = knownAirportOffset(code);
    if (knownOffset && utc !== knownOffset)
      throw new Error(
        `${code} uses UTC${knownOffset}. Check the ${label.toLowerCase()} offset.`,
      );
  }
  const start = new Date(
    `${draft.departureDate}T${draft.departureTime}:00${draft.departureOffset}`,
  );
  const end = new Date(
    `${draft.arrivalDate}T${draft.arrivalTime}:00${draft.arrivalOffset}`,
  );
  if (!(+end > +start) || +end - +start > 30 * 60 * 60_000)
    throw new Error(
      "Arrival must be after departure and within 30 hours. Check the local dates and time zones.",
    );

  const { bookingReference, ...details } = draft;
  const reference = bookingReference.toUpperCase().replace(/\s+/g, "");
  if (reference && !/^[A-Z0-9]{5,8}$/.test(reference))
    throw new Error("Check the booking reference or leave it blank.");
  const publicDetails = {
    ...details,
    travellers: travellers.join(", "),
    departureCode,
    arrivalCode,
    flightNumber: `${number.slice(0, 2)} ${number.slice(2)}`,
  };
  const identity = createHash("sha256")
    .update(
      JSON.stringify([
        number,
        draft.departureDate,
        departureCode,
        arrivalCode,
        travellers.map((name) => name.toLowerCase()).sort(),
      ]),
    )
    .digest("hex");

  // Calendar and iCal interpret entries tagged Rohana in SGT. Other tags use IST.
  const people = travellers.map(
    (name) =>
      knownTravelers().find(
        (person) => person.toLowerCase() === name.split(" ")[0].toLowerCase(),
      ) ?? name,
  );
  const calendarOffset = people.includes("Rohana") ? 480 : 330;
  const wallClock = (instant: Date) =>
    new Date(+instant + calendarOffset * 60_000).toISOString();
  const localStart = wallClock(start);
  const localEnd = wallClock(end);
  const calendar = createCalendarEventInputSchema.parse({
    title: `${publicDetails.flightNumber} · ${departureCode} → ${arrivalCode}`,
    tag: "event",
    people,
    startDate: localStart.slice(0, 10),
    endDate: localEnd.slice(0, 10),
    startTime: localStart.slice(11, 16),
    endTime: localEnd.slice(11, 16),
    notes: `${departureCode} ${draft.departureDate} ${draft.departureTime} (UTC${draft.departureOffset}) → ${arrivalCode} ${draft.arrivalDate} ${draft.arrivalTime} (UTC${draft.arrivalOffset}).`,
  });
  return {
    identity,
    details: publicDetails,
    booking_reference: reference || null,
    departure_at: start.toISOString(),
    arrival_at: end.toISOString(),
    calendar,
  };
}
