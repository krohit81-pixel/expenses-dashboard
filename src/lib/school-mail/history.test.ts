import { describe, expect, it } from "vitest";
import { schoolReportHistoryStart, schoolReportStatus } from "./history";

describe("School mails history", () => {
  it("retains today and nine preceding dates in India", () => {
    expect(schoolReportHistoryStart(new Date("2026-11-28T07:00Z"))).toBe(
      "2026-11-18T18:30:00.000Z",
    );
  });
  it("expires the eleventh day exactly at India midnight", () => {
    expect(schoolReportHistoryStart(new Date("2026-11-28T18:29:59Z"))).toBe(
      "2026-11-18T18:30:00.000Z",
    );
    expect(schoolReportHistoryStart(new Date("2026-11-28T18:30:00Z"))).toBe(
      "2026-11-19T18:30:00.000Z",
    );
  });
  it("handles month and year boundaries", () => {
    expect(schoolReportHistoryStart(new Date("2027-01-02T00:00Z"))).toBe(
      "2026-12-23T18:30:00.000Z",
    );
  });
  it("only describes confirmed sends as delivered", () => {
    expect(schoolReportStatus("sent")).toBe("Delivered to Telegram");
    for (const state of [
      "uncertain",
      "ready",
      "sending",
      "failed",
      "preparing",
    ])
      expect(schoolReportStatus(state)).not.toBe("Delivered to Telegram");
  });
});
