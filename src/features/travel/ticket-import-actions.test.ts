import { beforeEach, expect, it, vi } from "vitest";
import { prepareTicket } from "./ticket-calendar";
import { readTicketDraft } from "./ticket-fields";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  image: vi.fn(),
  provider: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "fixture" }) }),
}));
vi.mock("@/lib/access-gate", () => ({
  ACCESS_COOKIE_NAME: "app_access",
  verifyAccessToken: mocks.auth,
}));
vi.mock("@/lib/ai/providers", () => ({
  callConfiguredImageProvider: mocks.provider,
}));
vi.mock("@/lib/school-mail/complete-image", () => ({
  completeImage: mocks.image,
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
import { previewTravelTicket, saveTravelTicket } from "./ticket-import-actions";

const ticket = readTicketDraft({
  travellers: "Rohana Rohit Kohli",
  airline: "Singapore Airlines",
  flightNumber: "SQ 421",
  departureCode: "BOM",
  departureDate: "2027-01-09",
  departureTime: "11:50",
  departureOffset: "+05:30",
  arrivalCode: "SIN",
  arrivalDate: "2027-01-09",
  arrivalTime: "19:50",
  arrivalOffset: "+08:00",
  bookingReference: "TST421",
  checkedBaggage: "30 kg",
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockReturnValue(true);
  mocks.image.mockResolvedValue({ mediaType: "image/png", data: "fixture" });
});

it("reads a screenshot without writing, filling known airport offsets without inventing a seat", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  try {
    const input = new FormData();
    input.append(
      "ticket",
      new File(["fixture"], "ticket.png", { type: "image/png" }),
    );
    mocks.provider.mockResolvedValue(
      JSON.stringify({
        flights: [{ ...ticket, departureOffset: "", arrivalOffset: "" }],
      }),
    );
    const result = await previewTravelTicket(input);
    expect(result.drafts?.[0]).toMatchObject({
      departureOffset: "+05:30",
      arrivalOffset: "+08:00",
      seat: "",
      bookingReference: "TST421",
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("saves the reviewed fields and a correctly timed calendar entry through one RPC", async () => {
  mocks.rpc.mockResolvedValue({ data: 1, error: null });
  expect(await saveTravelTicket([ticket])).toEqual({ saved: 1, duplicates: 0 });
  const [
    name,
    {
      p_flights: [flight],
    },
  ] = mocks.rpc.mock.calls[0];
  expect(name).toBe("import_travel_flights");
  expect(flight).toMatchObject({
    booking_reference: "TST421",
    departure_at: "2027-01-09T06:20:00.000Z",
    arrival_at: "2027-01-09T11:50:00.000Z",
    calendar: {
      people: ["Rohana"],
      startTime: "14:20",
      endTime: "19:50",
      remindEnabled: false,
    },
  });
  expect(flight.details).not.toHaveProperty("bookingReference");
  expect(flight.calendar.notes).not.toContain("TST421");
  expect(mocks.revalidate.mock.calls.flat()).toEqual(["/travel", "/calendar"]);
});

it("saves the hyphenated IndiGo code from a reviewed screenshot alongside a second leg", async () => {
  const first = { ...ticket, airline: "IndiGo", flightNumber: "6E-6359" };
  const second = { ...ticket, airline: "IndiGo", flightNumber: "6e – 6563" };
  mocks.rpc.mockResolvedValue({ data: 2, error: null });
  expect(await saveTravelTicket([first, second])).toEqual({
    saved: 2,
    duplicates: 0,
  });
  const [, { p_flights: flights }] = mocks.rpc.mock.calls[0];
  expect(
    flights.map(
      (flight: ReturnType<typeof prepareTicket>) => flight.details.flightNumber,
    ),
  ).toEqual(["6E 6359", "6E 6563"]);
  expect(flights[0].identity).toBe(
    prepareTicket({ ...first, flightNumber: "6E 6359" }).identity,
  );
});

it("pinpoints invalid flight numbers and missing airline names", async () => {
  expect(
    await saveTravelTicket([{ ...ticket, flightNumber: "6E-63-59" }]),
  ).toEqual({
    error: "Flight 1: Enter a flight number such as 6E-6359 or SQ 424.",
  });
  expect(await saveTravelTicket([{ ...ticket, airline: "" }])).toEqual({
    error: "Flight 1: Enter an airline name of up to 60 characters.",
  });
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("rejects unauthenticated imports and invalid timing before any database write", async () => {
  mocks.auth.mockReturnValue(false);
  expect(await previewTravelTicket(new FormData())).toEqual({
    error: expect.stringContaining("Sign in"),
  });
  expect(await saveTravelTicket([ticket])).toEqual({
    error: expect.stringContaining("Sign in"),
  });
  mocks.auth.mockReturnValue(true);
  expect(
    await saveTravelTicket([{ ...ticket, departureOffset: "+00:00" }]),
  ).toEqual({ error: expect.stringContaining("BOM uses UTC+05:30") });
  expect(mocks.image).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});

it("preserves overnight flight dates and deduplicates formatting variants of the same ticket", () => {
  const overnight = prepareTicket({
    ...ticket,
    travellers: "Rohit Kohli, Aradhana Kohli",
    departureTime: "23:30",
    arrivalDate: "2027-01-10",
    arrivalTime: "07:20",
  });
  expect(overnight.calendar).toMatchObject({
    startDate: "2027-01-09",
    startTime: "23:30",
    endDate: "2027-01-10",
    endTime: "04:50",
  });
  expect(
    prepareTicket({
      ...ticket,
      flightNumber: "sq421",
      travellers: "rohana  Rohit Kohli",
    }).identity,
  ).toBe(prepareTicket(ticket).identity);
});
