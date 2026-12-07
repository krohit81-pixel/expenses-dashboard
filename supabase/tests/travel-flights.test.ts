import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { asSuperuser, closePool } from "./setup";

afterAll(closePool);

it("imports flights and calendar entries idempotently, rolls back incomplete imports, and keeps ticket rows service-only", async () => {
  await asSuperuser(async (client) => {
    await client.query("begin");
    try {
      const owner = randomUUID();
      await client.query("insert into auth.users(id) values ($1)", [owner]);
      const flight = {
        identity: "a".repeat(64),
        details: { travellers: "Rohana", flightNumber: "SQ 421" },
        booking_reference: "TST421",
        departure_at: "2027-01-09T06:20:00Z",
        arrival_at: "2027-01-09T11:50:00Z",
        calendar: {
          title: "SQ 421 · BOM → SIN",
          people: ["Rohana"],
          startDate: "2027-01-09",
          endDate: "2027-01-09",
          startTime: "14:20",
          endTime: "19:50",
        },
      };
      const save = (flights: object[]) =>
        client.query(
          "select finance.import_travel_flights($1,$2::jsonb) saved",
          [owner, JSON.stringify(flights)],
        );
      await client.query("set local role service_role");
      expect((await save([flight])).rows[0].saved).toBe(1);
      expect((await save([flight])).rows[0].saved).toBe(0);
      const result = await client.query(
        `select f.details, f.booking_reference, c.title, c.start_time, c.end_time, c.remind_enabled
        from finance.travel_flights f join finance.calendar_events c on c.id=f.calendar_event_id where f.user_id=$1`,
        [owner],
      );
      expect(result.rows).toEqual([
        {
          details: flight.details,
          booking_reference: "TST421",
          title: "SQ 421 · BOM → SIN",
          start_time: "14:20:00",
          end_time: "19:50:00",
          remind_enabled: false,
        },
      ]);

      await client.query("savepoint invalid_ticket");
      await expect(
        save([
          { ...flight, identity: "b".repeat(64) },
          {
            ...flight,
            identity: "c".repeat(64),
            calendar: { ...flight.calendar, title: "" },
          },
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      await client.query("rollback to savepoint invalid_ticket");
      expect(
        (
          await client.query(
            "select count(*)::int count from finance.travel_flights where user_id=$1",
            [owner],
          )
        ).rows[0].count,
      ).toBe(1);
      expect(
        (
          await client.query(
            "select count(*)::int count from finance.calendar_events where user_id=$1",
            [owner],
          )
        ).rows[0].count,
      ).toBe(1);
      await client.query("reset role");
      for (const role of ["anon", "authenticated"]) {
        const { rows } = await client.query(
          `select has_table_privilege($1,'finance.travel_flights','select') read,
          has_function_privilege($1,'finance.import_travel_flights(uuid,jsonb)','execute') execute`,
          [role],
        );
        expect(rows[0]).toEqual({ read: false, execute: false });
      }
    } finally {
      await client.query("rollback");
    }
  });
});
