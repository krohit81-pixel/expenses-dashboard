import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  filters: [] as unknown[][],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/services/AccountService", () => ({
  listAccounts: async () => [
    {
      id: "hdfc",
      name: "HDFC Infinia",
      accountType: "credit_card",
      currencyCode: "INR",
    },
  ],
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from(table: string) {
      let data = [...(mocks.rows[table] ?? [])];
      const chain = {
        select: () => chain,
        eq: (key: string, value: unknown) => {
          mocks.filters.push([table, key, value]);
          data = data.filter((row) => row[key] === value);
          return chain;
        },
        lte: (key: string, value: string) => {
          data = data.filter((row) => String(row[key]) <= value);
          return chain;
        },
        gte: (key: string, value: string) => {
          data = data.filter((row) => String(row[key]) >= value);
          return chain;
        },
        order: () => chain, // Fixtures are already sorted by the query's order.
        range: async (start: number, end: number) => ({
          data: data.slice(start, end + 1),
          error: null,
        }),
        then: (
          resolve: (value: { data: typeof data; error: null }) => unknown,
        ) => Promise.resolve({ data, error: null }).then(resolve),
      };
      return chain;
    },
  }),
}));

import { allRows, readAtlas } from "./atlas-data";
import { mergeAtlasItems } from "./atlas-answer";
import { type AtlasQuery } from "./atlas-intent";

const now = new Date("2026-11-29T07:00:00Z");
const month = { from: "2026-11-01", through: "2026-11-30" };
beforeEach(() => {
  mocks.rows = {};
  mocks.filters = [];
});

it("adds every posted expense page with exact arithmetic and owner isolation", async () => {
  const row = {
    user_id: "owner",
    status: "posted",
    kind: "expense",
    amount: 0.1,
    currency_code: "INR",
    occurred_on: "2026-11-20",
  };
  mocks.rows.transactions = [
    ...Array.from({ length: 251 }, () => row),
    { ...row, user_id: "other", amount: 800 },
    { ...row, kind: "transfer", amount: 700 },
    { ...row, status: "pending", amount: 600 },
  ];
  const result = await readAtlas({ ...month, tool: "spending" }, now);
  expect(result.items[0].detail).toContain("INR 25.10 · 251 entries");
  expect(mocks.filters).toContainEqual(["transactions", "user_id", "owner"]);
});

it("fails closed when a later data page is unavailable", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce({ data: Array(250).fill(1), error: null })
    .mockResolvedValueOnce({ data: null, error: "unavailable" });
  await expect(allRows(read)).rejects.toThrow("unavailable");
  expect(read).toHaveBeenLastCalledWith(250, 499);
});

it("shows a matched posted card payment even when the latest import still shows the original due", async () => {
  const statement = {
    user_id: "owner",
    issuer: "HDFC",
    card_type: "Infinia",
    card_last4: "1234",
    statement_date: "2026-11-15",
    due_date: "2026-11-28",
    total_amount_due: 1250,
    statement_currency: "INR",
  };
  mocks.rows.credit_card_statements = [
    { ...statement, id: "current" },
    {
      ...statement,
      id: "previous",
      statement_date: "2026-10-15",
      total_amount_due: 1200,
    },
  ];
  mocks.rows.transactions = [
    {
      user_id: "owner",
      kind: "transfer",
      status: "posted",
      transfer_account_id: "hdfc",
      currency_code: "INR",
      occurred_on: "2026-11-25",
      amount: 1250,
    },
  ];
  const query = { ...month, tool: "cards", mode: "status" } as const;
  const result = await readAtlas(query, now);
  expect(result.items).toHaveLength(1);
  expect(result.items[0].detail).toContain("Matching payment posted");
  expect(result.items[0].attention).toBe("info");
  expect((await readAtlas({ ...query, mode: "upcoming" }, now)).items).toEqual(
    [],
  );
  mocks.rows.transactions[0].user_id = "other";
  expect((await readAtlas(query, now)).items[0].detail).toContain(
    "payment unverified",
  );
});

it("carries attendee tags from manual events, trips, and recurring rules", async () => {
  const day = "2026-11-29";
  const row = {
    user_id: "owner",
    start_date: day,
    end_date: day,
    remind_enabled: false,
  };
  mocks.rows.calendar_events = [
    { ...row, id: "event", title: "Family lunch", people: ["Rohit", "Rohana"] },
  ];
  mocks.rows.trips = [
    {
      ...row,
      id: "trip",
      destination: "Pune",
      traveler_names: ["Rohit Kohli"],
    },
  ];
  mocks.rows.recurring_calendar_events = [
    {
      ...row,
      id: "class",
      title: "Calculus",
      people: ["Rohana"],
      days_of_week: [0],
      start_time: "08:00:00",
      end_time: "09:00:00",
    },
  ];

  const { items } = await readAtlas(
    { tool: "calendar", from: day, through: day },
    now,
  );
  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        key: "event",
        calendarPeople: ["Rohit", "Rohana"],
      }),
      expect.objectContaining({ key: "trip", calendarPeople: ["Rohit Kohli"] }),
      expect.objectContaining({
        key: `class-${day}`,
        calendarPeople: ["Rohana"],
      }),
    ]),
  );
});

it("merges identical commitments and preserves incompatible times and dates", () => {
  const calendar: AtlasQuery = { ...month, tool: "calendar" };
  const school: AtlasQuery = { ...month, tool: "school" };
  const item = {
    key: "1",
    identity: "grade 8 parent meeting",
    label: "Grade 8 parent meeting",
    detail: "29 Nov · 09:00",
    date: "2026-11-29",
    time: "09:00",
    source: "Atlas calendar",
  };
  const entries = [{ query: calendar, item }];
  const same = mergeAtlasItems([
    ...entries,
    { query: school, item: { ...item, source: "School Mails" } },
  ]);
  expect(same.merged).toHaveLength(1);
  expect(same.merged[0].item.source).toContain("School Mails");
  const conflict = mergeAtlasItems([
    ...entries,
    {
      query: school,
      item: { ...item, date: "2026-11-30", source: "School Mails" },
    },
  ]);
  expect(conflict.merged).toHaveLength(2);
  expect(conflict.notes.join()).toContain("different dates");
  const time = mergeAtlasItems([
    ...entries,
    { query: school, item: { ...item, time: "10:00", source: "School Mails" } },
  ]);
  expect(time.notes.join()).toContain("Different times");
});
