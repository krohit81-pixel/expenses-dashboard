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
  const publicFlights = await travelFlightsByMonth(false);
  expect(publicFlights.groups.map(([month]) => month)).toEqual([
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
  expect(publicFlights.groups[2][1][0]).toMatchObject({
    travellers: "Aradhana Kohli",
    bookingReference: undefined,
  });
  expect(select.mock.calls[0][0]).not.toContain("booking_reference");
  const privateFlights = await travelFlightsByMonth(true);
  expect(privateFlights.groups[2][1][0].bookingReference).toBe("TST123");
});
