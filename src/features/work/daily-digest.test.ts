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
  expect(report.body).toContain("Due today or overdue\n• P1 · Review the plan");
  expect(report.body).toContain("Needs confirmation\n• P1 · Imported item");
  expect(report.body).not.toContain("Private note");
  expect(report.body).not.toContain("No priority data update recorded since");
});

it("labels a digest when the priority data predates the 4 a.m. refresh", async () => {
  mocks.read.mockResolvedValue({
    records: [],
    total: 0,
    last_updated: "2026-11-30T22:00:00Z",
  });
  expect((await buildDailyWorkDigest(now)).body).toContain(
    "No priority data update recorded since 4:00 a.m. IST today.",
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
