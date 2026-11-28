import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  env: {
    SCHOOL_MAIL_REPORT_ENABLED: "false",
    SCHOOL_MAIL_REPORT_PROVIDERS: undefined as string | undefined,
  },
  accounts: vi.fn(),
  read: vi.fn(),
  generate: vi.fn(),
  ai: vi.fn(),
  db: vi.fn(),
}));
vi.mock("@/lib/env/server", () => ({ serverEnv: mocks.env }));
vi.mock("@/lib/owner", () => ({ OWNER_USER_ID: "owner" }));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: mocks.db }));
vi.mock("@/lib/ai/providers", () => ({
  callConfiguredProvider: mocks.generate,
  callConfiguredImageProvider: vi.fn(),
  hasAiProviderConfigured: mocks.ai,
}));
vi.mock("@/lib/school-mail/server", () => ({
  schoolMailAccounts: mocks.accounts,
}));
vi.mock("@/lib/school-mail/reader", () => ({
  readSchoolMailbox: mocks.read,
  SchoolMailError: class extends Error {},
}));
vi.mock("@/services/NotificationChannelService", () => ({
  getChannel: vi.fn(),
}));
import {
  previewSchoolReport,
  previewSchoolReportDate,
  runSchoolMailReport,
  recentSchoolReports,
} from "./SchoolMailReportService";
describe("combined School mails workflow", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.env.SCHOOL_MAIL_REPORT_ENABLED = "false";
    mocks.env.SCHOOL_MAIL_REPORT_PROVIDERS = undefined;
    mocks.ai.mockReturnValue(true);
    mocks.accounts.mockReturnValue([
      { provider: "gmail", email: "a@gmail.com", password: "app" },
      { provider: "yahoo", email: "a@yahoo.com", password: "app" },
    ]);
  });
  it("reads both inboxes, deduplicates copies and produces the LLM report without delivery", async () => {
    const email = {
      id: "1",
      mailbox: "gmail",
      address: "teacher@school.test",
      sender: "Teacher",
      subject: "Consent",
      receivedAt: "2026-11-27T10:00:00Z",
      unread: true,
      body: "Return trip consent by 30 November.",
      bodyStatus: "complete",
    };
    mocks.read
      .mockResolvedValueOnce({ messages: [email], moreCandidates: false })
      .mockResolvedValueOnce({
        messages: [{ ...email, id: "2", mailbox: "yahoo" }],
        moreCandidates: false,
      });
    mocks.generate.mockResolvedValue(
      '{"items":[{"emailId":1,"category":"Actions for parents","summary":"Return trip consent by 30 November."}]}',
    );
    const report = await previewSchoolReport();
    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(report).toContain("1 unique emails");
    expect(report).toContain("Gmail + Yahoo #1");
    expect(report).toContain("Actions for parents");
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("does not call an incomplete two-inbox result a complete report", async () => {
    mocks.read
      .mockResolvedValueOnce({ messages: [], moreCandidates: false })
      .mockRejectedValueOnce(new Error("Yahoo expired"));
    await expect(previewSchoolReport()).rejects.toThrow(
      "One or more mailboxes",
    );
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("refuses reporting when input bounds would omit emails", async () => {
    mocks.read.mockResolvedValue({ messages: [], moreCandidates: true });
    await expect(previewSchoolReport()).rejects.toThrow("safe batch limit");
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("requires both mailboxes and an LLM provider", async () => {
    mocks.ai.mockReturnValue(false);
    await expect(previewSchoolReport()).rejects.toThrow("LLM");
    mocks.ai.mockReturnValue(true);
    mocks.accounts.mockReturnValue([{ provider: "gmail" }]);
    await expect(previewSchoolReport()).rejects.toThrow(
      "every selected report mailbox",
    );
  });
  it("keeps scheduled delivery disabled until explicitly configured", async () => {
    expect(await runSchoolMailReport()).toEqual({ status: "disabled" });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("filters the selected date in India before reading images and uses only connected inboxes", async () => {
    mocks.accounts.mockReturnValue([
      { provider: "gmail", email: "a@gmail.com" },
      { provider: "yahoo", email: "a@yahoo.com", password: "app" },
    ]);
    mocks.read.mockResolvedValue({ messages: [], moreCandidates: false });
    const result = await previewSchoolReportDate("2026-11-27");
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ provider: "yahoo" }),
      "read",
      undefined,
      {
        start: new Date("2026-11-26T18:30Z"),
        end: new Date("2026-11-27T18:30Z"),
      },
    );
    expect(result.report).toContain("from Yahoo (date preview)");
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("retains safe source inspection when a selected-date AI summary is invalid", async () => {
    mocks.accounts.mockReturnValue([
      { provider: "yahoo", email: "a@yahoo.com", password: "app" },
    ]);
    mocks.read.mockResolvedValue({
      messages: [
        {
          id: "1",
          mailbox: "yahoo",
          sender: "School",
          address: "teacher@school.test",
          subject: "Parent action",
          body: "Return consent",
          bodyStatus: "complete",
          receivedAt: "2026-11-27T10:00Z",
          unread: true,
        },
      ],
      moreCandidates: false,
    });
    mocks.generate.mockResolvedValue('{"items":[]}');
    const result = await previewSchoolReportDate("2026-11-27");
    expect(result.error).toContain("AI report generation failed");
    expect(result.result.messages).toHaveLength(1);
    expect(result.report).toBe("");
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("runs the scheduled Yahoo report without claiming unconfigured Gmail was checked", async () => {
    mocks.env.SCHOOL_MAIL_REPORT_PROVIDERS = "yahoo";
    mocks.accounts.mockReturnValue([
      { provider: "gmail", email: "a@gmail.com" },
      { provider: "yahoo", email: "a@yahoo.com", password: "app" },
    ]);
    mocks.read.mockResolvedValue({ messages: [], moreCandidates: false });
    const report = await previewSchoolReport();
    expect(report).toContain("from Yahoo.");
    expect(report).not.toContain("across Gmail and Yahoo");
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it("uses both explicitly selected inboxes and fails if either cannot authenticate", async () => {
    mocks.env.SCHOOL_MAIL_REPORT_PROVIDERS = "gmail;yahoo";
    mocks.read
      .mockResolvedValueOnce({ messages: [], moreCandidates: false })
      .mockRejectedValueOnce(new Error("Authentication failed"));
    await expect(previewSchoolReport()).rejects.toThrow(
      "One or more mailboxes",
    );
    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("cleans before running and stops delivery if cleanup fails", async () => {
    mocks.env.SCHOOL_MAIL_REPORT_ENABLED = "true";
    const rpc = vi
      .fn()
      .mockResolvedValue({ error: { message: "Unavailable" } });
    mocks.db.mockReturnValue({ rpc });
    await expect(runSchoolMailReport()).rejects.toThrow("cleanup failed");
    expect(rpc).toHaveBeenCalledWith("expire_school_mail_reports", {
      p_user_id: "owner",
    });
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("returns saved reports only for the last ten India dates, scoped to the owner", async () => {
    const saved = [
      {
        window_end: "2026-11-27T22:30Z",
        status: "sent",
        report: "Saved Telegram body",
      },
    ];
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: saved, error: null }),
    };
    const rpc = vi.fn().mockResolvedValue({ data: 1, error: null });
    mocks.db.mockReturnValue({ rpc, from: vi.fn().mockReturnValue(query) });
    expect(await recentSchoolReports(new Date("2026-11-28T07:00Z"))).toEqual(
      saved,
    );
    expect(rpc).toHaveBeenCalledWith("expire_school_mail_reports", {
      p_user_id: "owner",
    });
    expect(query.eq).toHaveBeenCalledWith("user_id", "owner");
    expect(query.gte).toHaveBeenCalledWith(
      "window_end",
      "2026-11-18T18:30:00.000Z",
    );
    expect(query.lte).toHaveBeenCalledWith(
      "window_end",
      "2026-11-28T07:00:00.000Z",
    );
    expect(query.limit).toHaveBeenCalledWith(10);
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it("reports unavailable history instead of an empty success when cleanup fails", async () => {
    const from = vi.fn();
    mocks.db.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ error: {} }),
      from,
    });
    expect(await recentSchoolReports()).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});
