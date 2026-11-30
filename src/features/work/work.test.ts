import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  match: vi.fn(),
  update: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("./store", () => ({
  readWork: mocks.read,
  matchingActions: mocks.match,
  updateWorkAction: mocks.update,
}));
import { answerWorkRequest, parseWorkRead } from "./telegram";
import { buildWorkBriefing } from "./briefing";
import { resolveWorkDate, sectionsFor, type WorkRecord } from "./model";

const now = new Date("2026-11-30T04:00:00Z");
const row: WorkRecord = {
  record_key: "follow-up",
  title: "EMEA follow-up with David",
  summary: "Check status.",
  status: "needs_review",
  source_ref: "fixture",
  as_of: "2026-11-29",
  due_date: "2026-11-30",
  priority: 2,
  updated_at: "2026-11-29T02:00:00.000Z",
  details: {},
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue({
    records: [row],
    total: 1,
    last_updated: row.updated_at,
  });
  mocks.match.mockResolvedValue({ records: [row], total: 1 });
  mocks.update.mockResolvedValue({
    status: "saved",
    record_key: row.record_key,
    title: row.title,
  });
});

it("keeps imported needs-review actions out of due or outstanding lists", async () => {
  const buckets = sectionsFor(now, [
    row,
    { ...row, record_key: "confirmed", status: "outstanding" },
  ]);
  expect(buckets.Today.map((entry) => entry.record_key)).toEqual(["confirmed"]);
  expect(buckets["Needs confirmation"]).toEqual([row]);
  expect(buckets.Outstanding).toHaveLength(0);
  const conflict = {
    ...row,
    status: "completed",
    details: { import_conflict: { status: "needs_review" } },
  };
  expect(sectionsFor(now, [conflict])["Import conflicts"]).toEqual([conflict]);
  const response = await buildWorkBriefing("today", now);
  expect(response).toContain("Needs confirmation");
  expect(response).not.toContain("Due today or overdue");
});

it("plans bounded meeting history, stakeholder briefings and work queries", async () => {
  expect(
    parseWorkRead("What did I discuss with Tim in my last meeting?"),
  ).toEqual(["history", "Tim"]);
  expect(parseWorkRead("What are my Mizuho priorities this week?")).toEqual([
    "week",
  ]);
  expect(parseWorkRead("What are the upcoming HMD milestones?")).toEqual([
    "milestones",
    "HMD",
  ]);
  expect(parseWorkRead("How much is my HDFC Infinia due?")).toBeNull();
  await answerWorkRequest(
    "Prepare me for my meeting with Chandra",
    undefined,
    now,
    "req",
  );
  expect(mocks.read.mock.calls.map(([kind]) => kind)).toEqual([
    "stakeholders",
    "meetings",
    "actions",
    "decisions",
  ]);
  expect(mocks.read).toHaveBeenCalledWith("meetings", {
    terms: ["chandra"],
    limit: 4,
  });
});

it("requires an explicit selection when a Telegram update has multiple matches", async () => {
  mocks.match.mockResolvedValue({
    records: [
      row,
      { ...row, record_key: "another", title: "EMEA follow-up agenda" },
    ],
    total: 2,
  });
  const pending = await answerWorkRequest(
    "Mark the EMEA follow-up as completed",
    undefined,
    now,
    "req",
  );
  expect(pending?.confirmation?.choices).toHaveLength(2);
  expect(mocks.update).not.toHaveBeenCalled();
  expect(
    await answerWorkRequest(
      "Confirm 1",
      pending?.confirmation ?? undefined,
      now,
      "req",
    ),
  ).toBeNull();
  await answerWorkRequest(
    "Confirm work 2",
    pending?.confirmation ?? undefined,
    now,
    "req",
  );
  expect(mocks.update).toHaveBeenCalledWith({
    key: "another",
    expected: row.updated_at,
    patch: { status: "completed" },
    source: "telegram",
  });
});

it("validates priority, date changes and new work actions", async () => {
  await answerWorkRequest(
    "Change EMEA follow-up priority to high",
    undefined,
    now,
    "req",
  );
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({ patch: { priority: 2 }, source: "telegram" }),
  );
  expect(resolveWorkDate("Friday", now)).toBe("2026-12-04");
  await answerWorkRequest(
    "Defer EMEA follow-up until Friday",
    undefined,
    now,
    "req",
  );
  expect(mocks.update).toHaveBeenLastCalledWith(
    expect.objectContaining({
      patch: { status: "deferred", due_date: "2026-12-04" },
    }),
  );
  await answerWorkRequest(
    "Add an action to discuss HMD readiness with Chandra",
    undefined,
    now,
    "telegram-1-22",
  );
  expect(mocks.update).toHaveBeenLastCalledWith({
    key: "telegram-1-22",
    patch: {
      title: "discuss HMD readiness with Chandra",
      status: "outstanding",
    },
    source: "telegram",
  });
});
