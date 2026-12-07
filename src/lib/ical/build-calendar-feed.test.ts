import { describe, expect, it } from "vitest";

import { buildCalendarFeedEvents } from "./build-calendar-feed";
import type { SchoolCalendarItem } from "@/features/travel/school-items";
import type { CalendarEvent } from "@/services/CalendarEventService";
import type { Trip } from "@/services/TripService";
import type { RecurringCalendarEvent } from "@/services/RecurringCalendarEventService";

function trip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: "t1",
    destination: "Satara",
    startDate: "2026-09-05",
    endDate: "2026-09-06",
    flight: null,
    travelerNames: ["Rohit", "Aradhana"],
    notes: null,
    remindEnabled: false,
    remindLeadDays: 0,
    ...overrides,
  };
}

function schoolItem(
  overrides: Partial<SchoolCalendarItem> = {},
): SchoolCalendarItem {
  return {
    person: "ahaana",
    title: "CA1 – Second Language",
    tag: "exam",
    startDate: "2026-09-01",
    endDate: "2026-09-01",
    ...overrides,
  };
}

function calendarEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: "e1",
    title: "Dinner",
    tag: "event",
    people: ["Rohit"],
    startDate: "2026-09-02",
    endDate: "2026-09-02",
    startTime: null,
    endTime: null,
    notes: null,
    remindEnabled: false,
    remindLeadDays: 0,
    remindLeadHours: null,
    ...overrides,
  };
}

function recurringRule(
  overrides: Partial<RecurringCalendarEvent> = {},
): RecurringCalendarEvent {
  return {
    id: "r1",
    title: "Calculus",
    people: ["Rohana"],
    mode: null,
    daysOfWeek: [2, 5],
    startTime: "08:00",
    endTime: "09:30",
    startDate: "2026-08-11",
    endDate: "2026-12-01",
    notes: null,
    remindEnabled: false,
    remindLeadDays: 0,
    remindLeadHours: null,
    ...overrides,
  };
}

describe("buildCalendarFeedEvents — trips", () => {
  it("makes a multi-day trip all-day with an exclusive end date", () => {
    const [event] = buildCalendarFeedEvents([trip()], [], [], []);
    expect(event.allDay).toBe(true);
    expect(event.start).toBe("2026-09-05");
    expect(event.end).toBe("2026-09-07"); // endDate 09-06 + 1 day
    expect(event.summary).toBe("Satara");
  });

  it("composes the description from flight, travelers, and notes, skipping empty ones", () => {
    const [event] = buildCalendarFeedEvents(
      [trip({ flight: "6E 5123", notes: "Book cabs in advance" })],
      [],
      [],
      [],
    );
    expect(event.description).toBe(
      "Flight: 6E 5123\nTravelling: Rohit, Aradhana\nBook cabs in advance",
    );
  });

  it("has no description when there's nothing to say", () => {
    const [event] = buildCalendarFeedEvents(
      [trip({ flight: null, travelerNames: [], notes: null })],
      [],
      [],
      [],
    );
    expect(event.description).toBeUndefined();
  });

  it("gives every trip a stable, unique id", () => {
    const [event] = buildCalendarFeedEvents(
      [trip({ id: "abc-123" })],
      [],
      [],
      [],
    );
    expect(event.id).toBe("atlas-trip-abc-123");
  });
});

describe("buildCalendarFeedEvents — school items", () => {
  it("prefixes the summary with the person's name and uses the tag's label as category", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [schoolItem({ person: "rohana", title: "Recess Week", tag: "vacation" })],
      [],
      [],
    );
    expect(event.summary).toBe("Rohana: Recess Week");
    expect(event.categories).toEqual([{ name: "Vacation" }]);
  });

  it("uses an exclusive end date for a multi-day school item", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [schoolItem({ startDate: "2026-09-19", endDate: "2026-09-27" })],
      [],
      [],
    );
    expect(event.end).toBe("2026-09-28");
  });
});

describe("buildCalendarFeedEvents — manual calendar events", () => {
  it("exports a timed Action as a one-hour event with its category and reminder", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          tag: "action",
          title: "Call school",
          startDate: "2026-11-19",
          endDate: "2026-11-19",
          startTime: "10:00",
          people: ["Ahaana"],
          remindEnabled: true,
          remindLeadHours: 1,
        }),
      ],
      [],
    );
    expect(event.categories).toEqual([{ name: "Action" }]);
    expect(event.start).toEqual(new Date("2026-11-19T04:30:00Z"));
    expect(event.end).toEqual(new Date("2026-11-19T05:30:00Z"));
    expect(event.alarms).toEqual([
      expect.objectContaining({ triggerBefore: 3600 }),
    ]);
  });
  it("is all-day with no time component when the event has no startTime", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [calendarEvent({ startTime: null })],
      [],
    );
    expect(event.allDay).toBe(true);
    expect(event.floating).toBeUndefined();
  });

  it("is a real UTC-instant event (no timezone/floating field) defaulting to a 1-hour duration, IST for a non-Rohana event", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          people: ["Rohit"],
          startDate: "2026-09-02",
          startTime: "18:00",
        }),
      ],
      [],
    );
    expect(event.floating).toBeUndefined();
    expect(event.timezone).toBeUndefined();
    expect(event.allDay).toBeUndefined();
    const start = event.start as Date;
    const end = event.end as Date;
    expect(end.getTime() - start.getTime()).toBe(60 * 60_000);
    // 18:00 IST == 12:30 UTC.
    expect(start.toISOString()).toBe("2026-09-02T12:30:00.000Z");
  });

  it("uses the Singapore offset instead when the event is tagged to Rohana", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          people: ["Rohana"],
          startDate: "2026-09-02",
          startTime: "18:00",
        }),
      ],
      [],
    );
    // 18:00 Singapore (UTC+8) == 10:00 UTC.
    expect((event.start as Date).toISOString()).toBe(
      "2026-09-02T10:00:00.000Z",
    );
  });

  it("keeps the arrival day for a timed event that crosses midnight", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          startDate: "2027-01-09",
          endDate: "2027-01-10",
          startTime: "23:30",
          endTime: "04:50",
        }),
      ],
      [],
    );
    expect((event.start as Date).toISOString()).toBe(
      "2027-01-09T18:00:00.000Z",
    );
    expect((event.end as Date).toISOString()).toBe("2027-01-09T23:20:00.000Z");
  });

  it("lists tagged people and notes in the description", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [calendarEvent({ people: ["Rohit", "Ahaana"], notes: "Bring the cake" })],
      [],
    );
    expect(event.description).toBe("Tagged: Rohit, Ahaana\nBring the cake");
  });

  it("uses the real end time when set, instead of the 1-hour default", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          people: ["Rohit"],
          startDate: "2026-09-03",
          endDate: "2026-09-03",
          startTime: "16:00",
          endTime: "20:00",
        }),
      ],
      [],
    );
    // 16:00-20:00 IST == 10:30-14:30 UTC -- a real 4-hour span, not the
    // 1-hour default.
    expect((event.start as Date).toISOString()).toBe(
      "2026-09-03T10:30:00.000Z",
    );
    expect((event.end as Date).toISOString()).toBe("2026-09-03T14:30:00.000Z");
  });
});

describe("buildCalendarFeedEvents — recurring rules", () => {
  it("builds a real WEEKLY repeating rule with the correct weekdays", () => {
    const [event] = buildCalendarFeedEvents([], [], [], [recurringRule()]);
    expect(event.repeating).toEqual({
      freq: "WEEKLY",
      byDay: ["TU", "FR"],
      until: expect.any(Date),
    });
  });

  it("anchors start/end on the rule's own start date and start/end time, using the Singapore offset for a Rohana-tagged rule", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [],
      [
        recurringRule({
          people: ["Rohana"],
          startDate: "2026-08-11",
          startTime: "08:00",
          endTime: "09:30",
        }),
      ],
    );
    expect(event.floating).toBeUndefined();
    expect(event.timezone).toBeUndefined();
    // 08:00/09:30 Singapore (UTC+8) == 00:00/01:30 UTC.
    expect((event.start as Date).toISOString()).toBe(
      "2026-08-11T00:00:00.000Z",
    );
    expect((event.end as Date).toISOString()).toBe("2026-08-11T01:30:00.000Z");
  });

  it("uses the IST offset for a rule not tagged to Rohana", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [],
      [
        recurringRule({
          people: ["Ahaana"],
          startDate: "2026-08-01",
          startTime: "17:00",
          endTime: "18:00",
        }),
      ],
    );
    // 17:00 IST == 11:30 UTC.
    expect((event.start as Date).toISOString()).toBe(
      "2026-08-01T11:30:00.000Z",
    );
  });

  it("sets the repeating until bound from the rule's own end date, in the same offset as start/end", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [],
      [recurringRule({ people: ["Rohana"], endDate: "2026-12-01" })],
    );
    const until = (event.repeating as { until: Date }).until;
    // 23:59 Singapore (UTC+8) == 15:59 UTC.
    expect(until.toISOString()).toBe("2026-12-01T15:59:00.000Z");
  });
});

describe("buildCalendarFeedEvents — reminder alarms", () => {
  it("gives a trip no alarm when reminders are off, and a day-based one when on", () => {
    const [off] = buildCalendarFeedEvents(
      [trip({ remindEnabled: false })],
      [],
      [],
      [],
    );
    expect(off.alarms).toBeUndefined();

    const [on] = buildCalendarFeedEvents(
      [trip({ remindEnabled: true, remindLeadDays: 2 })],
      [],
      [],
      [],
    );
    expect(on.alarms).toEqual([
      { type: "display", triggerBefore: 2 * 24 * 60 * 60 },
    ]);
  });

  it("always gives a school item a fixed 1-day-before alarm", () => {
    const [event] = buildCalendarFeedEvents([], [schoolItem()], [], []);
    expect(event.alarms).toEqual([
      { type: "display", triggerBefore: 24 * 60 * 60 },
    ]);
  });

  it("gives a manual event a day-based alarm when only remindLeadDays is set", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [calendarEvent({ remindEnabled: true, remindLeadDays: 1 })],
      [],
    );
    expect(event.alarms).toEqual([
      { type: "display", triggerBefore: 24 * 60 * 60 },
    ]);
  });

  it("prefers an hour-based alarm over the day-based lead when both could apply", () => {
    const [event] = buildCalendarFeedEvents(
      [],
      [],
      [
        calendarEvent({
          remindEnabled: true,
          remindLeadDays: 1,
          remindLeadHours: 3,
          startTime: "18:00",
        }),
      ],
      [],
    );
    expect(event.alarms).toEqual([
      { type: "display", triggerBefore: 3 * 60 * 60 },
    ]);
  });

  it("gives a recurring rule no alarm when reminders are off, and an hour-based one when on", () => {
    const [off] = buildCalendarFeedEvents(
      [],
      [],
      [],
      [recurringRule({ remindEnabled: false })],
    );
    expect(off.alarms).toBeUndefined();

    const [on] = buildCalendarFeedEvents(
      [],
      [],
      [],
      [recurringRule({ remindEnabled: true, remindLeadHours: 1 })],
    );
    expect(on.alarms).toEqual([{ type: "display", triggerBefore: 60 * 60 }]);
  });
});

describe("buildCalendarFeedEvents", () => {
  it("combines all four sources in order", () => {
    const events = buildCalendarFeedEvents(
      [trip()],
      [schoolItem()],
      [calendarEvent()],
      [recurringRule()],
    );
    expect(events).toHaveLength(4);
    expect(events.map((e) => e.id)).toEqual([
      "atlas-trip-t1",
      "atlas-school-ahaana-CA1 – Second Language-2026-09-01",
      "atlas-event-e1",
      "atlas-recurring-r1",
    ]);
  });
});
