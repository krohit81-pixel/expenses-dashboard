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
});
