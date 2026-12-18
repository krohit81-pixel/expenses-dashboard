import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  send: vi.fn(),
  existing: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: { PERSONAL_ASSISTANT_CHAT_ID: "-123" },
}));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("./store", () => ({ readWork: mocks.read }));
vi.mock("@/lib/notifications/providers/telegram", () => ({
  telegramProvider: { isConfigured: () => true, send: mocks.send },
}));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: () => {
      const table = {
        select: () => table,
        eq: () => table,
        maybeSingle: mocks.existing,
        insert: mocks.insert,
        update: mocks.update,
      };
      return table;
    },
  }),
}));
import { buildDailyWorkDigest, runDailyWorkDigest } from "./daily-digest";
import type { WorkRecord } from "./model";

const now = new Date("2026-11-30T23:30:00Z");
const row: WorkRecord = {
  record_key: "a",
  title: "Review the plan",
  summary: "Private note",
  status: "outstanding",
  source_ref: "fixture",
  as_of: "2026-11-30",
  due_date: "2026-12-01",
  priority: 1,
  updated_at: "2026-11-30T22:31:00.000Z",
  details: {},
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockImplementation(async (kind) =>
    kind === "actions"
      ? {
          records: [
            row,
            { ...row, title: "Imported item", status: "needs_review" },
          ],
          total: 2,
          last_updated: row.updated_at,
        }
      : { records: [], total: 0, last_updated: null },
  );
  mocks.existing.mockResolvedValue({ data: null, error: null });
  mocks.insert.mockResolvedValue({ error: null });
  const filter = { eq: () => filter };
  mocks.update.mockReturnValue(filter);
  mocks.send.mockResolvedValue({ ok: true, providerMessageId: "19" });
});

it("uses the IST report day and keeps imported items out of confirmed priorities", async () => {
  const report = await buildDailyWorkDigest(now);
  expect(report.today).toBe("2026-12-01");
  expect(report.body).toContain("Confirmed deadlines\n• P1 · Review the plan");
  expect(report.body).toContain("Needs confirmation\n• P1 · Imported item");
  expect(report.body).not.toContain("Private note");
  expect(report.body).not.toContain("No priority data update recorded today");
});

it.each([
  "2026-12-01T22:31:00Z",
  "2026-12-01T22:29:59.765682Z",
  "2026-12-01T22:28:00Z",
])(
  "leads with the daily briefing saved at %s for yesterday’s meeting",
  async (updatedAt) => {
    const nextDay = new Date("2026-12-01T23:30:00Z");
    const daily = {
      ...row,
      record_key: "day-20261202",
      as_of: "2026-12-01",
      updated_at: updatedAt,
      status: "needs_review",
      summary:
        "Suggested focus: Prepare for the leadership visit; validate the 17 March 2027 vendor exit target; review hiring, UAT readiness and mentoring feedback.",
    };
    const records = Array.from({ length: 13 }, (_, index) => ({
      ...row,
      record_key: `action-${index}`,
      title: `Review item ${index + 1}`,
      status: "needs_review",
    }));
    mocks.read.mockImplementation(async (kind) => ({
      records:
        kind === "briefings" ? [daily] : kind === "actions" ? records : [],
      total: kind === "briefings" ? 1 : kind === "actions" ? records.length : 0,
      last_updated: row.updated_at,
    }));

    const { body } = await buildDailyWorkDigest(nextDay);
    expect(mocks.read).toHaveBeenCalledWith("briefings", {
      terms: ["day", "20261202"],
      limit: 6,
    });
    expect(body).toContain(
      "Suggested focus\nPrepare for the leadership visit; validate the 17 March 2027 vendor exit target; review hiring, UAT readiness and mentoring feedback.",
    );
    expect(body).toContain(
      "Needs confirmation (13 total)\n• P1 · Review item 1",
    );
    expect(body).not.toContain("Confirmed deadlines");
    expect(body).not.toContain("Review item 3");
    expect(body).not.toContain("No priority data update recorded today");
  },
);

it("omits older and weekly briefings and retains confirmed deadlines if the briefing read fails", async () => {
  mocks.read.mockResolvedValueOnce({
    records: [row],
    total: 1,
    last_updated: row.updated_at,
  });
  mocks.read.mockResolvedValueOnce({
    records: [],
    total: 0,
    last_updated: null,
  });
  mocks.read.mockResolvedValueOnce({
    records: [
      { ...row, record_key: "day-20261130", summary: "Yesterday’s focus" },
      { ...row, record_key: "week-20261130", summary: "Weekly focus" },
      {
        ...row,
        record_key: "day-20261201",
        summary: "Focus written on the previous IST day",
        updated_at: "2026-11-30T18:29:59Z",
      },
      {
        ...row,
        record_key: "day-20261201",
        summary: "Focus timestamped after dispatch",
        updated_at: "2026-11-30T23:30:01Z",
      },
    ],
    total: 4,
    last_updated: row.updated_at,
  });
  expect((await buildDailyWorkDigest(now)).body).not.toContain(
    "Suggested focus",
  );

  const originalRead = mocks.read.getMockImplementation()!;
  mocks.read.mockImplementation(async (kind) => {
    if (kind === "briefings") throw new Error("unavailable");
    return originalRead(kind);
  });
  const { body } = await buildDailyWorkDigest(now);
  expect(body).toContain("Today’s saved briefing is unavailable.");
  expect(body).toContain("Confirmed deadlines\n• P1 · Review the plan");
});

it("labels a digest when the priority data predates the IST report day", async () => {
  mocks.read.mockResolvedValue({
    records: [],
    total: 0,
    last_updated: "2026-11-30T18:29:00Z",
  });
  expect((await buildDailyWorkDigest(now)).body).toContain(
    "No priority data update recorded today (IST).",
  );
});

it("sends to the configured PA chat once and records Telegram confirmation", async () => {
  await expect(runDailyWorkDigest(now)).resolves.toEqual({ status: "sent" });
  expect(mocks.insert).toHaveBeenCalledWith({
    user_id: "owner",
    day_ist: "2026-12-01",
  });
  expect(mocks.send).toHaveBeenCalledWith(
    "-123",
    expect.objectContaining({ title: "Mizuho Priorities" }),
  );
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ status: "sent", provider_message_id: "19" }),
  );
  mocks.existing.mockResolvedValue({ data: { status: "sent" }, error: null });
  await expect(runDailyWorkDigest(now)).resolves.toMatchObject({
    status: "already_claimed",
  });
  expect(mocks.send).toHaveBeenCalledOnce();
});

it("keeps a failed or ambiguous transmission from being sent twice", async () => {
  mocks.send.mockRejectedValue(new Error("timeout after sending"));
  await expect(runDailyWorkDigest(now)).resolves.toEqual({
    status: "uncertain",
  });
  mocks.insert.mockResolvedValue({ error: { code: "23505" } });
  await expect(runDailyWorkDigest(now)).resolves.toMatchObject({
    status: "already_claimed",
  });
  expect(mocks.send).toHaveBeenCalledOnce();
});
