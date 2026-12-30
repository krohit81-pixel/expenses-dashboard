import { describe, expect, it, vi } from "vitest";

// server-only throws unconditionally outside a real Next.js build, and
// importing this module transitively imports lib/ai/providers.ts, which
// reads serverEnv eagerly at module load — same reasoning/convention as
// MerchantMergeSuggestionService.test.ts's own mocks. This file only
// exercises parseReminderMessage (pure, no env/network access at all).
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/server", () => ({
  serverEnv: {
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
    APP_OWNER_USER_ID: "550e8400-e29b-41d4-a716-446655440000",
    APP_ACCESS_PASSWORD: "test-password",
    APP_SESSION_SECRET: "a".repeat(32),
  },
}));

import {
  extractReminderFromMessage,
  parseReminderMessage,
} from "./parse-reminder";

// 2026-09-05T06:15:00Z is 11:45 AM IST — the exact real-world moment
// behind the v3.7.1/v3.7.2 "remind me in 1 hour" household report
// (docs/00-current-state.md's v3.7.1 section).
const SENT_AT = new Date("2026-09-05T06:15:00Z");

const rawJson = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: "Tutorial class",
    date: "2026-09-12",
    time: "08:00",
    people: [],
    tag: "event",
    notes: null,
    leadHours: null,
    leadDays: null,
    inMinutes: null,
    ...overrides,
  });

describe("parseReminderMessage", () => {
  it("preserves Action for a timed task extracted from Telegram", () => {
    const result = parseReminderMessage(
      rawJson({
        tag: "action",
        title: "Call school",
        date: "2026-11-19",
        time: "10:00",
      }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok && result.event.tag).toBe("action");
    expect(result.ok && result.event.startTime).toBe("10:00");
  });
  it("defaults to a 1-hour reminder when a time is given and no explicit lead time is mentioned", () => {
    const result = parseReminderMessage(rawJson(), "Rohana", SENT_AT);
    expect(result).toEqual({
      ok: true,
      event: {
        title: "Tutorial class",
        tag: "event",
        people: ["Rohana"],
        startDate: "2026-09-12",
        startTime: "08:00",
        notes: null,
        remindLeadDays: 0,
        remindLeadHours: 1,
      },
    });
  });

  it("defaults to a 1-day reminder when no time of day is given at all", () => {
    const result = parseReminderMessage(
      rawJson({ time: null }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.startTime).toBeNull();
    expect(result.event.remindLeadDays).toBe(1);
    expect(result.event.remindLeadHours).toBeNull();
  });

  it("honors an explicit hours-before lead time when a time of day is given", () => {
    const result = parseReminderMessage(
      rawJson({ leadHours: 3 }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.remindLeadHours).toBe(3);
    expect(result.event.remindLeadDays).toBe(0);
  });

  it("honors an explicit days-before lead time when no time of day is given", () => {
    const result = parseReminderMessage(
      rawJson({ time: null, leadDays: 3 }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.remindLeadDays).toBe(3);
    expect(result.event.remindLeadHours).toBeNull();
  });

  it("returns no-date when there's a title but no date", () => {
    const result = parseReminderMessage(
      rawJson({ date: null }),
      "Rohit",
      SENT_AT,
    );
    expect(result).toEqual({ ok: false, reason: "no-date" });
  });

  it("returns low-confidence when there's no title at all, even with a date", () => {
    const result = parseReminderMessage(
      rawJson({ title: null }),
      "Rohit",
      SENT_AT,
    );
    expect(result).toEqual({ ok: false, reason: "low-confidence" });
  });

  it("returns low-confidence when neither title nor date could be extracted", () => {
    const result = parseReminderMessage(
      rawJson({ title: null, date: null }),
      "Rohit",
      SENT_AT,
    );
    expect(result).toEqual({ ok: false, reason: "low-confidence" });
  });

  it("uses an explicitly named person instead of the sender, without also injecting the sender", () => {
    const result = parseReminderMessage(
      rawJson({ people: ["Ahaana"] }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.people).toEqual(["Ahaana"]);
  });

  it("falls back to the sender's own name when nobody is explicitly named", () => {
    const result = parseReminderMessage(
      rawJson({ people: [] }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.people).toEqual(["Rohit"]);
  });

  // Confirmed via a real test call against a live provider: the model
  // sometimes mirrors a message's own literal casing into `people`
  // (e.g. "remind rohana..." -> {"people": ["rohana"]}) even while
  // correctly capitalizing the same name elsewhere in its response.
  // That's not cosmetic — offsetMinutesFor (build-calendar-feed.ts,
  // detect-reminders.ts) does a case-sensitive
  // `people.includes("Rohana")` for her Singapore-timezone reminders;
  // an uncorrected "rohana" would silently reintroduce the exact
  // IST-instead-of-Singapore bug v3.6.10 just fixed.
  it("canonicalizes a known household member's name regardless of the casing the model returned", () => {
    const result = parseReminderMessage(
      rawJson({ people: ["rohana"] }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.people).toEqual(["Rohana"]);
  });

  it("Title-Cases an unrecognized name rather than leaving whatever casing the model returned", () => {
    const result = parseReminderMessage(
      rawJson({ people: ["sunita AUNTY"] }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.people).toEqual(["Sunita Aunty"]);
  });

  it("never lets a hallucinated leadHours through when no startTime was extracted", () => {
    // The model shouldn't be asked to set both, but a defensive parser
    // has to assume it might anyway — this is exactly the case that
    // would otherwise violate createCalendarEventInputSchema's
    // "remindLeadHours needs a startTime" refinement downstream.
    const result = parseReminderMessage(
      rawJson({ time: null, leadHours: 5 }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.startTime).toBeNull();
    expect(result.event.remindLeadHours).toBeNull();
    expect(result.event.remindLeadDays).toBe(1);
  });

  it("falls back to 'event' for an unrecognized or missing tag", () => {
    const result = parseReminderMessage(
      rawJson({ tag: "birthday-party" }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.tag).toBe("event");
  });

  it("strips a markdown code fence before parsing", () => {
    const fenced = "```json\n" + rawJson() + "\n```";
    const result = parseReminderMessage(fenced, "Rohana", SENT_AT);
    expect(result.ok).toBe(true);
  });

  it("returns low-confidence for malformed, non-JSON responses without throwing", () => {
    expect(() =>
      parseReminderMessage("not json at all", "Rohit", SENT_AT),
    ).not.toThrow();
    expect(parseReminderMessage("not json at all", "Rohit", SENT_AT)).toEqual({
      ok: false,
      reason: "low-confidence",
    });
  });

  it("returns low-confidence when the response is valid JSON but not an object", () => {
    expect(parseReminderMessage("[]", "Rohit", SENT_AT)).toEqual({
      ok: false,
      reason: "low-confidence",
    });
    expect(parseReminderMessage("null", "Rohit", SENT_AT)).toEqual({
      ok: false,
      reason: "low-confidence",
    });
  });
});

// v3.7.2 — a real household report: Rohana said "remind me in 1 hour
// for Gei quiz due today" and got a 1-DAY-before reminder instead,
// because "in 1 hour" isn't "1 hour before a scheduled time" (there
// was no scheduled time at all, just "due today") — it's a delay
// measured from when the message was itself sent. Solved using
// Telegram's own message.date as an exact anchor (see the route
// handler), converted back to a wall-clock date+time via the same
// per-person timezone offset the rest of the reminder system uses.
describe('parseReminderMessage — delay-from-now ("remind me in N hours/minutes")', () => {
  it("computes the wall-clock date+time from the message's own send time, not from an unrelated date/time", () => {
    // SENT_AT is 11:45 AM IST; +60 minutes = 12:45 PM IST, same day.
    const result = parseReminderMessage(
      rawJson({ inMinutes: 60, date: null, time: null }),
      "Rohit",
      SENT_AT,
    );
    expect(result).toEqual({
      ok: true,
      event: {
        title: "Tutorial class",
        tag: "event",
        people: ["Rohit"],
        startDate: "2026-09-05",
        startTime: "12:45",
        notes: null,
        remindLeadDays: 0,
        remindLeadHours: 0,
      },
    });
  });

  it("uses Singapore time, not IST, when the reminder is tagged to Rohana", () => {
    // Same instant as above, but read on Rohana's own (Singapore,
    // UTC+8) clock instead of IST — a different wall-clock time for
    // the exact same underlying moment.
    const result = parseReminderMessage(
      rawJson({ inMinutes: 60, people: ["Rohana"] }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.startDate).toBe("2026-09-05");
    expect(result.event.startTime).toBe("15:15");
  });

  it("rolls over into the next calendar day when the delay crosses midnight", () => {
    // 22:30 IST + 2 hours = 00:30 IST the next day.
    const sentLateAtNight = new Date("2026-09-05T17:00:00Z"); // 22:30 IST
    const result = parseReminderMessage(
      rawJson({ inMinutes: 120 }),
      "Rohit",
      sentLateAtNight,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.startDate).toBe("2026-09-06");
    expect(result.event.startTime).toBe("00:30");
  });

  it("fires right at the computed instant (remindLeadHours: 0), not an hour before it", () => {
    const result = parseReminderMessage(
      rawJson({ inMinutes: 30 }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.remindLeadHours).toBe(0);
    expect(result.event.remindLeadDays).toBe(0);
  });

  it("takes precedence over date/time/leadHours/leadDays even if the model confusingly sets both", () => {
    const result = parseReminderMessage(
      rawJson({
        inMinutes: 60,
        date: "2026-01-01",
        time: "23:59",
        leadHours: 5,
        leadDays: 5,
      }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Derived from SENT_AT + 60 min, not from the bogus date/time above.
    expect(result.event.startDate).toBe("2026-09-05");
    expect(result.event.startTime).toBe("12:45");
    expect(result.event.remindLeadHours).toBe(0);
    expect(result.event.remindLeadDays).toBe(0);
  });

  it("still requires a title, even with a valid inMinutes", () => {
    const result = parseReminderMessage(
      rawJson({ title: null, inMinutes: 60 }),
      "Rohit",
      SENT_AT,
    );
    expect(result).toEqual({ ok: false, reason: "low-confidence" });
  });

  it("ignores an out-of-sane-range inMinutes and falls back to the normal date/time path", () => {
    const result = parseReminderMessage(
      rawJson({ inMinutes: 999_999 }),
      "Rohit",
      SENT_AT,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Falls through to the ordinary date-required path using the
    // rawJson fixture's own date/time, exactly as if inMinutes had
    // never been set.
    expect(result.event.startDate).toBe("2026-09-12");
    expect(result.event.startTime).toBe("08:00");
  });
});

describe("explicit date-only Telegram requests", () => {
  it.each([
    [
      "Atlas remind Rohana for academic plan declaration on 28 December one day in advance",
      "2026-12-28",
      1,
    ],
    ["Remind me on 27 dec for academic plan declaration", "2026-12-27", 0],
    [
      "Remind Rohana for “academic plan declaration ” due on 27 Dec",
      "2026-12-27",
      1,
    ],
  ])(
    "handles %s without an AI response",
    async (message, startDate, remindLeadDays) => {
      await expect(
        extractReminderFromMessage(
          message,
          "Rohana",
          new Date("2026-12-21T09:20:00Z"),
        ),
      ).resolves.toMatchObject({
        ok: true,
        event: {
          title: "academic plan declaration",
          people: ["Rohana"],
          startDate,
          startTime: null,
          remindLeadDays,
          remindLeadHours: null,
        },
      });
    },
  );
});

it("creates a one-hour reminder from a pasted appointment confirmation", async () => {
  const message = [
    "Remind Rohit, 👋",
    "",
    "Your appointment with F TRY Salon is confirmed! 🎉",
    "📅 29-12-2026",
    "🕒 5:00 pm",
    "📍 Location: https://example.test/salon",
  ].join("\n");

  await expect(
    extractReminderFromMessage(
      message,
      "Rohit",
      new Date("2026-12-28T15:29:00Z"),
    ),
  ).resolves.toEqual({
    ok: true,
    event: {
      title: "Appointment with F TRY Salon",
      people: ["Rohit"],
      tag: "event",
      startDate: "2026-12-29",
      startTime: "17:00",
      notes: "Location: https://example.test/salon",
      remindLeadDays: 0,
      remindLeadHours: 1,
    },
  });
});

describe("explicit date-only action requests", () => {
  it.each([
    ["Remind Rohit to check for Kuber return ticket on 24th Jan 2027", 0],
    ["Remind Rohit on 24 January 2027 to check for Kuber return ticket", 0],
    [
      "Remind Rohit to check for Kuber return ticket on 24 Jan 2027 one day in advance",
      1,
    ],
    ["Remind Rohit to check for Kuber return ticket due on 24 Jan 2027", 1],
  ])("handles %s", async (message, remindLeadDays) => {
    await expect(
      extractReminderFromMessage(
        message,
        "Rohit",
        new Date("2026-12-30T04:32:00Z"),
      ),
    ).resolves.toMatchObject({
      ok: true,
      event: {
        title: "check for Kuber return ticket",
        tag: "action",
        people: ["Rohit"],
        startDate: "2027-01-24",
        startTime: null,
        remindLeadDays,
        remindLeadHours: null,
      },
    });
  });
});

describe("common schedules work before the AI fallback", () => {
  const sent = new Date("2026-12-30T04:32:00Z");

  it.each([
    [
      "Please remind Rohit tomorrow at 6pm to call the plumber",
      "2026-12-31",
      "18:00",
      0,
      0,
    ],
    ["Remind Rohit to check the ticket on 24 Jan", "2027-01-24", null, 0, null],
    [
      "Remind Rohit to check the ticket on 24/01/2027",
      "2027-01-24",
      null,
      0,
      null,
    ],
    [
      "Remind Rohit about the appointment on 2027-01-24 at 17:00, one day before",
      "2027-01-24",
      "17:00",
      1,
      null,
    ],
    [
      "Remind Rohit about the appointment on 24 Jan 2027 at 5 pm 2 hours before",
      "2027-01-24",
      "17:00",
      0,
      2,
    ],
    [
      "Remind me in 30 minutes to call the plumber",
      "2026-12-30",
      "10:32",
      0,
      0,
    ],
  ])(
    "handles %s",
    async (message, startDate, startTime, remindLeadDays, remindLeadHours) => {
      const result = await extractReminderFromMessage(message, "Rohit", sent);
      expect(result).toMatchObject({
        ok: true,
        event: { startDate, startTime, remindLeadDays, remindLeadHours },
      });
    },
  );

  it.each([
    "Remind Rohit to call on 31 February 2027",
    "Remind Rohit to call on 24 Jan 2027 at 5",
    "Remind Rohit to call on 24 Jan 2027 at 25:00",
    "Remind Rohit to call on 29 Dec 2026",
    "Remind Rohit to review the 25 Jan 2027 and 24 Jan 2027",
  ])("asks for clarification for %s", async (message) => {
    expect(await extractReminderFromMessage(message, "Rohit", sent)).toEqual({
      ok: false,
      reason: "invalid-schedule",
    });
  });
});

it("keeps a pasted fee breakdown separate from the explicit reminder schedule", async () => {
  const text = [
    "Add the following reminder for Rohit on 30th Jan 2027, to pay school fees",
    "Tuition: 88500.00 (Due Date 01/02/2027)",
    "Term fees: 7375.00 (Due Date 01/02/2027)",
  ].join("\n");
  const result = await extractReminderFromMessage(
    text,
    "Rohit",
    new Date("2026-12-30T04:32:00Z"),
  );
  expect(result).toMatchObject({
    ok: true,
    event: {
      startDate: "2027-01-30",
      remindLeadDays: 0,
      notes: expect.stringContaining(
        "Term fees: 7375.00 (Due Date 01/02/2027)",
      ),
    },
  });
});

describe("group reminders with pasted event details", () => {
  const sent = new Date("2026-12-30T06:44:00Z");
  const notice = [
    "Remind Aradhana, Ahaana and Rohit for miles for smiles run Registration number:",
    "MFS-0032",
    "Event date: Saturday, 9 January 2027",
    "Venue: Chatrabhuj Narsee School (CNS), Amanora, Pune",
    "Reporting at CNS: 6:30 am IST",
  ].join("\n");

  it("creates the event directly with all three people and the reporting time", async () => {
    expect(await extractReminderFromMessage(notice, "Rohit", sent)).toEqual({
      ok: true,
      event: {
        title: "miles for smiles run",
        tag: "event",
        people: ["Aradhana", "Ahaana", "Rohit"],
        startDate: "2027-01-09",
        startTime: "06:30",
        notes: expect.stringContaining(
          "MFS-0032\nEvent date: Saturday, 9 January 2027",
        ),
        remindLeadDays: 0,
        remindLeadHours: 1,
      },
    });
  });

  it("supports group names in one-line requests", async () => {
    const message =
      "Remind Rohit, Ahaana, and Aradhana about sports day on 9 January 2027";
    expect(
      await extractReminderFromMessage(message, "Rohit", sent),
    ).toMatchObject({
      ok: true,
      event: {
        people: ["Rohit", "Ahaana", "Aradhana"],
        startDate: "2027-01-09",
      },
    });
  });

  it("keeps the instant when an IST event includes Rohana", async () => {
    const message = notice.replace("Ahaana and Rohit", "Rohana and Rohit");
    expect(
      await extractReminderFromMessage(message, "Rohit", sent),
    ).toMatchObject({
      ok: true,
      event: { people: ["Aradhana", "Rohana", "Rohit"], startTime: "09:00" },
    });
  });

  it.each([
    notice.replace("Saturday", "Sunday"),
    notice + "\nEvent date: 10 January 2027",
    notice + "\nReporting time: 7 am IST",
    notice.replace("6:30 am IST", "6:30 am EST"),
  ])(
    "asks for clarification when the supplied schedule is unclear",
    async (message) => {
      expect(await extractReminderFromMessage(message, "Rohit", sent)).toEqual({
        ok: false,
        reason: "invalid-schedule",
      });
    },
  );
});
