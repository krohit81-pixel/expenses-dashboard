import { describe, expect, it, vi } from "vitest";
import {
  collectReminderSuggestions,
  explicitDates,
  explicitTimes,
} from "./reminder-suggestions";
import { buildReport, dailyWindow, reportChunks } from "./report";
import type { SchoolEmail } from "./reader";
const due = "Pay cafeteria fees by 28 November 2026.";
const proposal = {
  title: "Pay cafeteria fees",
  date: "2026-11-28",
  time: "",
  evidence: [due],
};
const item = {
  emailId: 1,
  category: "Actions for parents",
  reminder: proposal,
};
const asOf = new Date("2026-11-27T22:30:00Z"); // 28 Nov, 04:00 IST
const collect = (reminder: unknown, source = due) =>
  collectReminderSuggestions([{ ...item, reminder }], () => source, asOf);
const mail: SchoolEmail = {
  id: "school",
  mailbox: "yahoo",
  address: "school@example.test",
  sender: "School",
  subject: "Cafeteria deadline",
  receivedAt: null,
  unread: true,
  bodyStatus: "complete",
  body: due,
};
describe("school report reminder suggestions", () => {
  it.each([
    "28 November 2026",
    "28th Nov 2026",
    "November 28, 2026",
    "2026-11-28",
    "28/11/2026",
    "28 November\n2026",
  ])("accepts the explicit date %s", (source) =>
    expect(explicitDates(source).has("2026-11-28")).toBe(true),
  );
  it.each(["28 November", "tomorrow", "06/07/2026", "31 February 2026"])(
    "holds ambiguous or invalid dates %s for review",
    (source) => expect(explicitDates(source).size).toBe(0),
  );
  it("supports printed clock times without changing their meaning", () => {
    expect([...explicitTimes("5:30 pm")]).toEqual(["17:30"]);
    expect([...explicitTimes("10 am")]).toEqual(["10:00"]);
    expect([...explicitTimes("12 am")]).toEqual(["00:00"]);
    expect([...explicitTimes("12 pm")]).toEqual(["12:00"]);
    expect([...explicitTimes("17:30")]).toEqual(["17:30"]);
  });
  it("preserves date-only deadlines without inventing a clock time", () => {
    const result = collect(proposal);
    expect(result.reminders).toHaveLength(1);
    expect(result.reminders[0].time).toBe("");
    expect(result.review).toEqual([]);
    expect(collect({ ...proposal, time: "09:00" }).review).toEqual([1]);
  });
  it("rejects an unsupported date, quote, or mixed date/time evidence", () => {
    expect(collect({ ...proposal, date: "2026-11-29" }).review).toEqual([1]);
    expect(
      collect({ ...proposal, evidence: [due.replace("28", "29")] }).review,
    ).toEqual([1]);
    const mixed = `${due} Sports day is 30 November 2026 at 10 am.`;
    expect(collect({ ...proposal, evidence: [mixed] }, mixed).review).toEqual([
      1,
    ]);
    const missingYear = "Pay by 28 November. Academic year: 2026.";
    expect(
      collect(
        { ...proposal, evidence: ["Pay by 28 November", "2026"] },
        missingYear,
      ).review,
    ).toEqual([1]);
  });
  it("preserves event times and refuses a missing/mismatched time", () => {
    const source = "Sports day is 30 November 2026 at 9 am.";
    const p = {
      ...proposal,
      title: "Sports day",
      date: "2026-11-30",
      time: "09:00",
      evidence: [source],
    };
    expect(collect(p, source).reminders[0].time).toBe("09:00");
    expect(collect({ ...p, time: "" }, source).review).toEqual([1]);
    expect(collect({ ...p, time: "10:00" }, source).review).toEqual([1]);
  });
  it("does not present past dates or elapsed same-day times as upcoming", () => {
    expect(
      collect(
        {
          ...proposal,
          date: "2026-11-27",
          evidence: ["Pay by 27 November 2026."],
        },
        "Pay by 27 November 2026.",
      ).reminders,
    ).toEqual([]);
    const source = "Meet on 28 November 2026 at 3 am.";
    expect(
      collect({ ...proposal, time: "03:00", evidence: [source] }, source)
        .reminders,
    ).toEqual([]);
  });
  it("deduplicates repeated proposals and sorts them chronologically", () => {
    const source = `${due}\nSports day is 30 November 2026 at 9 am.`;
    const later = {
      ...proposal,
      title: "Sports day",
      date: "2026-11-30",
      time: "09:00",
      evidence: ["Sports day is 30 November 2026 at 9 am."],
    };
    const r = collectReminderSuggestions(
      [{ ...item, reminder: later }, item, item],
      () => source,
      asOf,
    );
    expect(r.reminders.map((x) => x.title)).toEqual([
      "Pay cafeteria fees",
      "Sports day",
    ]);
  });
  it("binds PTM suggestions to Ahaana's validated row and date heading", () => {
    const heading = "PTM on 30 November 2026.";
    const row = "Ahaana Kohli | Grade 8B | 10:30 am | Room 12";
    const other = "Riya Sharma | Grade 8B | 10:00 am | Room 12";
    const source = `${heading}\n${other}\n${row}`;
    const scoped = {
      ...item,
      audience: "student",
      evidence: [heading, row],
      reminder: {
        title: "Ahaana's PTM",
        date: "2026-11-30",
        time: "10:30",
        evidence: [heading, row],
      },
    };
    expect(
      collectReminderSuggestions([scoped], () => source, asOf).reminders,
    ).toHaveLength(1);
    expect(
      collectReminderSuggestions(
        [
          {
            ...scoped,
            reminder: {
              ...scoped.reminder,
              time: "10:00",
              evidence: [heading, other],
            },
          },
        ],
        () => source,
        asOf,
      ).reminders,
    ).toEqual([]);
    expect(
      collectReminderSuggestions(
        [{ ...scoped, audience: "review" }],
        () => source,
        asOf,
      ).reminders,
    ).toEqual([]);
  });
  it("adds suggestions to the shared report text without any extra model call or calendar writes", async () => {
    const generate = vi
      .fn()
      .mockResolvedValue(
        JSON.stringify({
          items: [
            {
              emailId: 1,
              category: "Actions for parents",
              summary: due,
              reminder: proposal,
            },
          ],
        }),
      );
    const report = await buildReport(
      [mail],
      dailyWindow(new Date("2026-11-28T00:00:00Z")),
      generate,
    );
    expect(report).toContain("Suggested reminders — not created");
    expect(report).toContain(
      "Create reminder: Pay cafeteria fees — 28 Nov 2026 — choose a reminder time [Yahoo #1]",
    );
    expect(report).toContain("send Atlas a “Remind me…” message");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(reportChunks(report).join("")).toBe(report);
  });
  it("flags unsupported reminder metadata without failing the school summary", async () => {
    const report = await buildReport(
      [mail],
      { start: new Date("2026-11-26T18:30:00Z"), end: asOf },
      async () =>
        JSON.stringify({
          items: [
            {
              emailId: 1,
              category: "Actions for parents",
              summary: due,
              reminder: { ...proposal, date: "2027-11-28" },
            },
          ],
        }),
    );
    expect(report).toContain(due);
    expect(report).toContain("Reminder suggestions need date/time review");
    expect(report).not.toContain("Create reminder:");
  });
  it("does not suggest a reminder for publication dates and general notifications", () => {
    expect(
      collectReminderSuggestions(
        [{ ...item, category: "General notifications" }],
        () => due,
        asOf,
      ).reminders,
    ).toEqual([]);
  });
});
