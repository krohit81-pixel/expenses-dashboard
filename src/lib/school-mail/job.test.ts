import { describe, expect, it, vi } from "vitest";
import { SchoolMailError } from "./reader";
import { runReportJob, type ReportRecord, type ReportStore } from "./job";
const now = new Date("2026-11-28T00:00:00Z");
function setup() {
  let row: ReportRecord | null = null;
  let last: string | undefined;
  const store: ReportStore = {
    pending: async () =>
      row && row.status !== "sent" ? structuredClone(row) : null,
    lastSent: async () => last,
    reserve: async (window) => {
      if (row) return false;
      row = {
        window_start: window.start.toISOString(),
        window_end: window.end.toISOString(),
        status: "preparing",
        report: null,
        chunks: [],
        sent_parts: 0,
        delivery_ids: [],
        target: null,
        error: null,
      };
      return true;
    },
    update: async (end, expected, patch, part) => {
      if (
        !row ||
        row.window_end !== end ||
        row.status !== expected ||
        (part !== undefined && row.sent_parts !== part)
      )
        return false;
      Object.assign(row, patch);
      if (row.status === "sent") last = new Date(row.window_end).toISOString();
      return true;
    },
  };
  const deps = {
    store,
    prepare: vi.fn().mockResolvedValue("School mails\n• School update"),
    getTarget: vi.fn().mockResolvedValue("verified-chat"),
    send: vi.fn().mockResolvedValue("message-1"),
  };
  return {
    deps,
    get: () => row!,
    set: (value: Partial<ReportRecord>) => {
      row = { ...row!, ...value };
    },
  };
}
describe("durable daily report delivery", () => {
  it("sends a clean Telegram digest and preserves the full report in Atlas", async () => {
    const { deps, get } = setup();
    const report = [
      "School mails · 29 Nov, 04:00 IST",
      "Student action required\n• Complete Q7 and Q8. Image text incomplete; check original lesson table. [Gmail + Yahoo #2 image 2]",
      "Suggested reminders — not created\n• Create reminder: Check Ahaana’s PTM slot before 5 Dec 2026 — choose a reminder time [Yahoo #1]\n• Create reminder: Sports day — 6 Dec 2026, 09:00 IST [Yahoo #2]",
      "• Reminder suggestions need date/time review for #2; confirm the original notice before creating a reminder.",
      "Details quoted from images\n• Duplicate lesson notes. [Yahoo #2 image 2]",
      "Needs manual review\n• Incomplete image.",
      "Sources:\n• #2 Yahoo — school@example.test",
    ].join("\n\n");
    deps.prepare.mockResolvedValue(report);
    expect((await runReportJob(deps, now)).status).toBe("sent");
    expect(deps.send).toHaveBeenCalledWith(
      "verified-chat",
      expect.any(String),
      [
        "School mails · 29 Nov, 04:00 IST",
        "Student action required\n• Complete Q7 and Q8.",
      ].join("\n\n"),
    );
    expect(deps.send).toHaveBeenCalledTimes(3);
    expect(deps.send).toHaveBeenNthCalledWith(
      2,
      "verified-chat",
      "",
      "Remind Rohit, Ahaana, and Aradhana to check Ahaana’s PTM slot on 4 Dec 2026, with a same-day alert.",
    );
    expect(deps.send).toHaveBeenNthCalledWith(
      3,
      "verified-chat",
      "",
      "Remind me about Sports day on 6 Dec 2026 at 09:00 IST.",
    );
    expect(get().report).toBe(report);
  });
  it("pauses between confirmed parts and resumes without repeating them", async () => {
    const { deps, get } = setup();
    deps.prepare.mockResolvedValue("x".repeat(4000));
    const pause = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const run = { ...deps, shouldPause: pause };
    expect((await runReportJob(run, now)).status).toBe("paused");
    expect(get().status).toBe("ready");
    expect(get().sent_parts).toBe(1);
    expect(deps.send).toHaveBeenCalledTimes(1);
    pause.mockReturnValue(false);
    expect((await runReportJob(run, now)).status).toBe("sent");
    expect(deps.send).toHaveBeenCalledTimes(3);
    expect(deps.prepare).toHaveBeenCalledTimes(1);
  });
  it("prepares, claims, confirms and does not resend repeated cron events", async () => {
    const { deps, get } = setup();
    expect((await runReportJob(deps, now)).status).toBe("sent");
    expect(get().status).toBe("sent");
    expect(get().sent_parts).toBe(1);
    expect(get().delivery_ids).toEqual(["message-1"]);
    expect((await runReportJob(deps, now)).status).toBe("already_sent");
    expect(deps.send).toHaveBeenCalledTimes(1);
  });
  it("permits only one concurrent caller to send", async () => {
    const { deps } = setup();
    await Promise.all([runReportJob(deps, now), runReportJob(deps, now)]);
    expect(deps.send).toHaveBeenCalledTimes(1);
  });
  it("does not send on mailbox/LLM failure and can safely retry preparation", async () => {
    const { deps, get } = setup();
    deps.prepare.mockRejectedValueOnce(
      new SchoolMailError("AI report generation failed (HTTP 429)."),
    );
    expect((await runReportJob(deps, now)).status).toBe("failed");
    expect(get().status).toBe("failed");
    expect(get().error).toBe("AI report generation failed (HTTP 429).");
    expect(deps.send).not.toHaveBeenCalled();
    expect((await runReportJob(deps, now)).status).toBe("sent");
  });
  it("shows which stage failed without saving unexpected error details", async () => {
    const { deps, get } = setup();
    deps.getTarget.mockRejectedValueOnce(new Error("internal details"));
    expect((await runReportJob(deps, now)).status).toBe("failed");
    expect(get().error).toContain("Could not verify the Telegram destination");
    expect(get().error).not.toContain("internal details");
    expect(deps.prepare).not.toHaveBeenCalled();
  });
  it("holds uncertain delivery for review rather than duplicating earlier successful parts", async () => {
    const { deps, get } = setup();
    deps.prepare.mockResolvedValue("a".repeat(4000));
    deps.send
      .mockResolvedValueOnce("confirmed-1")
      .mockRejectedValueOnce(new Error("timeout"));
    expect((await runReportJob(deps, now)).status).toBe("uncertain");
    expect(get().sent_parts).toBe(1);
    expect(get().delivery_ids).toEqual(["confirmed-1"]);
    expect((await runReportJob(deps, now)).status).toBe("blocked");
    expect(deps.send).toHaveBeenCalledTimes(2);
  });
  it("refuses automatic recovery of an abandoned preparation or send claim", async () => {
    const { deps, set } = setup();
    await runReportJob(deps, now);
    set({ status: "sending" });
    expect((await runReportJob(deps, now)).status).toBe("blocked");
    expect(deps.send).toHaveBeenCalledTimes(1);
  });
  it("does not deliver a prepared report to a changed destination", async () => {
    const { deps, set } = setup();
    await runReportJob(deps, now);
    set({ status: "ready" });
    deps.getTarget.mockResolvedValue("different-chat");
    expect((await runReportJob(deps, now)).status).toBe("blocked");
    expect(deps.send).toHaveBeenCalledTimes(1);
  });
});
