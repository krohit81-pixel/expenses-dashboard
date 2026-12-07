import { expect, it, vi } from "vitest";

const select = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ from: () => ({ select }) }),
}));
import { travelFlightsByMonth } from "./flight-catalogue";

it("loads only public ticket fields before login and groups new flights by departure month", async () => {
  const details = {
    travellers: "Aradhana Kohli",
    flightNumber: "UK 123",
    departureDate: "2027-02-28",
    arrivalDate: "2027-03-01",
  };
  const row = {
    id: "imported-flight",
    details,
    departure_at: "2027-02-28T16:00:00Z",
    arrival_at: "2027-02-28T22:00:00Z",
  };
  select.mockImplementation((columns: string) => ({
    eq: (key: string, value: string) => {
      expect([key, value]).toEqual(["user_id", "owner"]);
      return {
        order: async () => ({
          data: [
            columns.includes("booking_reference")
              ? { ...row, booking_reference: "TST123" }
              : row,
          ],
        }),
      };
    },
  }));
  const now = new Date("2026-12-07T00:00:00Z");
  const publicFlights = await travelFlightsByMonth(false, now);
  expect(publicFlights.upcoming.map(([month]) => month)).toEqual([
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
  expect(publicFlights.upcoming[2][1][0]).toMatchObject({
    travellers: "Aradhana Kohli",
    bookingReference: undefined,
  });
  expect(select.mock.calls[0][0]).not.toContain("booking_reference");
  const privateFlights = await travelFlightsByMonth(true, now);
  expect(privateFlights.upcoming[2][1][0].bookingReference).toBe("TST123");
});

it("separates past trips at India midnight and keeps overnight flights until their arrival day ends", async () => {
  const details = { departureDate: "2026-12-07", arrivalDate: "2026-12-07" };
  select.mockReturnValue({
    eq: () => ({
      order: async () => ({
        data: [
          {
            id: "past",
            details: { ...details, flightNumber: "6E 6359" },
            departure_at: "2026-12-07T15:00:00Z",
            arrival_at: "2026-12-07T18:10:00Z",
          },
          // Ticketed arrival is 7 December local time, which is 8 December in India.
          {
            id: "overnight",
            details: { ...details, flightNumber: "BA 115" },
            departure_at: "2026-12-07T16:00:00Z",
            arrival_at: "2026-12-07T19:35:00Z",
          },
        ],
      }),
    }),
  });
  const today = await travelFlightsByMonth(
    false,
    new Date("2026-12-07T19:00:00Z"),
  );
  expect(
    today.past.map(([month, flights]) => [month, flights.map(({ id }) => id)]),
  ).toEqual([["2026-12", ["past"]]]);
  expect(today.upcoming[0][1].map(({ id }) => id)).toEqual([
    "overnight",
    "2026-12-09-sq424",
  ]);
  const tomorrow = await travelFlightsByMonth(
    false,
    new Date("2026-12-08T18:30:00Z"),
  );
  expect(tomorrow.past[0][1].map(({ id }) => id)).toEqual([
    "past",
    "overnight",
  ]);
});
