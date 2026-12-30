import "server-only";

import { callConfiguredProvider } from "@/lib/ai/providers";
import { shiftDate, todayISODate } from "@/lib/dates/calendar-grid";
import { knownTravelers } from "@/features/travel/travelers";

/**
 * v3.7.0 — turns a free-text Telegram message ("can you remind Rohana
 * to fill the online application before 10th sept") into the fields
 * needed to create a real calendar event. Mirrors
 * MerchantMergeSuggestionService.ts's exact shape: buildPrompt ->
 * callConfiguredProvider -> stripCodeFence -> JSON.parse -> defensive
 * field-by-field validation -> never throw. Deliberately DB-free (no
 * Supabase access anywhere in this file) — lives under lib/, not
 * services/, same reasoning as lib/ical/build-calendar-feed.ts staying
 * out of services/.
 *
 * The reminder-timing defaulting (remindLeadDays/remindLeadHours) is
 * computed here in code from whether a startTime was extracted, never
 * copied verbatim from the model's own raw fields — this is what keeps
 * an LLM hallucination (e.g. an hours-before lead time with no time of
 * day at all) from ever reaching createCalendarEvent's Zod refinement
 * that remindLeadHours requires a non-null startTime. See
 * parseReminderMessage's own comment below for the exact rule.
 *
 * v3.7.2 — "remind me in N hours/minutes" (a delay from when the
 * message was SENT, not from any scheduled event time — see a real
 * example in docs/00-current-state.md's v3.7.1 section) is its own
 * separate path, using Telegram's own message.date as an exact anchor
 * rather than approximating with "now" at processing time.
 */

const EVENT_TAGS = ["vacation", "holiday", "exam", "event", "action"] as const;
type EventTag = (typeof EVENT_TAGS)[number];

const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const IST_OFFSET_MINUTES = 5 * 60 + 30;
const SINGAPORE_OFFSET_MINUTES = 8 * 60;

/**
 * v3.7.2 — same per-person timezone split as build-calendar-feed.ts
 * and detect-reminders.ts (Rohana studies in Singapore, UTC+8;
 * everyone else is IST), own tiny local copy per that established
 * convention. Needed here to convert a "remind me in N hours" delay
 * (computed as a real absolute instant, see instantToWallClock below)
 * back into the wall-clock date+time the person it's tagged to would
 * actually read on a clock.
 */
function offsetMinutesFor(people: string[]): number {
  return people.includes("Rohana")
    ? SINGAPORE_OFFSET_MINUTES
    : IST_OFFSET_MINUTES;
}

/** Inverse of the utcInstant/dateTimeToUtcMillis pattern those other two modules use to go FROM a wall-clock date+time TO an absolute instant — this goes the other way, turning an absolute instant back into the "YYYY-MM-DD"/"HH:MM" a person in `offsetMinutes`'s zone would see on their own clock. Correctly rolls over into the next (or previous) calendar day when the offset pushes across midnight. */
function instantToWallClock(
  epochMs: number,
  offsetMinutes: number,
): { date: string; time: string } {
  const local = new Date(epochMs + offsetMinutes * 60_000);
  const date = `${local.getUTCFullYear()}-${String(
    local.getUTCMonth() + 1,
  ).padStart(2, "0")}-${String(local.getUTCDate()).padStart(2, "0")}`;
  const time = `${String(local.getUTCHours()).padStart(2, "0")}:${String(
    local.getUTCMinutes(),
  ).padStart(2, "0")}`;
  return { date, time };
}

/**
 * Sanity ceiling on "remind me in N hours/minutes" — this phrasing
 * pattern is naturally a short-term one ("in an hour", "in 30 mins");
 * a much larger value is more likely a misparse than a genuine request
 * (someone meaning "in 3 days" says exactly that — a leadDays-style
 * phrase — not "in 4320 minutes"). 48 hours is generous headroom
 * without accepting an obviously-wrong extraction at face value.
 */
const MAX_DELAY_MINUTES = 48 * 60;

export interface ParsedReminder {
  title: string;
  tag: EventTag;
  people: string[];
  startDate: string;
  startTime: string | null;
  notes: string | null;
  remindLeadDays: number;
  remindLeadHours: number | null;
}

export type ParseReminderResult =
  | { ok: true; event: ParsedReminder }
  | {
      ok: false;
      reason:
        "no-date" | "invalid-schedule" | "low-confidence" | "provider-error";
    };

function buildPrompt(
  messageText: string,
  senderFirstName: string,
  todayISO: string,
): string {
  return `You are extracting a calendar event from one message posted in a family's group chat. Today's date is ${todayISO} (use it to resolve relative phrases like "tomorrow" or "next Friday" into an actual date). The message was sent by "${senderFirstName}".

Message: "${messageText}"

FIRST, decide which of these two the message is actually asking for —
they are mutually exclusive, and getting this right matters more than
anything else below:

(A) A DELAY from right now — "remind me IN 1 hour", "remind me in 30
    minutes", "ping me in 2 hours". There is no separate scheduled
    date/time here; the delay itself is the entire instruction, even
    if the message also mentions an unrelated day like "due today" or
    "due tomorrow" — that's just when the underlying task is due, NOT
    when to send the reminder. Use "inMinutes" for this, and leave
    "date", "time", "leadHours", and "leadDays" ALL null — they don't
    apply here.
(B) A specific scheduled date and/or time to remind BEFORE — "remind
    me about the meeting at 3pm", "exam on the 12th", "remind me 2
    hours before the meeting". Use "date"/"time"/"leadHours"/"leadDays"
    for this, and leave "inMinutes" null.

Extract:
- "title": a short description of what the reminder is for (a few words, not a full sentence). null if you can't tell at all what this is about.
- "inMinutes": ONLY for case (A) above — the delay in MINUTES (60 for "1 hour", 30 for "30 minutes", 90 for "an hour and a half"). null for case (B) or if neither applies.
- "date": ONLY for case (B) — the date the reminder/event is for, as "YYYY-MM-DD". null for case (A), or if no date/day reference is given.
- "time": ONLY for case (B) — a specific time of day, as 24-hour "HH:MM". null for case (A), or if no specific time is mentioned.
- "people": an array of household member names EXPLICITLY mentioned in the message (e.g. ["Rohana"]). Do NOT include the sender's own name unless their name is also literally written in the message — just leave this empty if nobody is named. Empty array if nobody is named.
- "tag": one of "exam", "vacation", "holiday", "event", or "action" — only pick something other than "event" if the message clearly implies it (e.g. mentions an exam, a school holiday, a vacation/trip). Use "action" for a task to do (call, check, submit, pay, follow up), rather than attending an event. Default "event" otherwise.
- "notes": any extra detail worth keeping that isn't already captured in the title. null if there's nothing extra.
- "leadHours": ONLY for case (B) — if the message explicitly says how many HOURS BEFORE the event's own date/time to remind (e.g. "2 hours before the meeting"), that number. null for case (A), or otherwise.
- "leadDays": ONLY for case (B) — if the message explicitly says how many DAYS BEFORE the event's own date to remind (e.g. "a day in advance", "3 days before"), that number. null for case (A), or otherwise. Never set both leadHours and leadDays.

Respond with ONLY a JSON object, no markdown formatting and no commentary before or after it. It must look exactly like this shape:
{"title": "...", "inMinutes": null, "date": "2026-09-12", "time": "08:00", "people": [], "tag": "event", "notes": null, "leadHours": null, "leadDays": null}`;
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

interface RawExtraction {
  title?: unknown;
  date?: unknown;
  time?: unknown;
  people?: unknown;
  tag?: unknown;
  notes?: unknown;
  leadHours?: unknown;
  leadDays?: unknown;
  inMinutes?: unknown;
}

function asTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 200) : null;
}

function asDate(value: unknown): string | null {
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return null;
  const day = new Date(value + "T00:00:00Z");
  return Number.isFinite(+day) && day.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function asTime(value: unknown): string | null {
  return typeof value === "string" && TIME_OF_DAY_PATTERN.test(value)
    ? value
    : null;
}

/**
 * Confirmed via a real test call: the model sometimes mirrors the
 * message's own literal casing for a name it copies into `people`
 * (e.g. "remind me to inform ahaana..." -> {"people": ["ahaana"]}),
 * even while correctly capitalizing the same name in its own `title`.
 * That's not just cosmetic — offsetMinutesFor (build-calendar-feed.ts,
 * detect-reminders.ts) does a case-sensitive `people.includes("Rohana")`
 * for her Singapore-timezone reminders; a lowercase "rohana" would
 * silently reintroduce the exact IST-instead-of-Singapore bug v3.6.10
 * just fixed, just via a different path. Canonicalizes against the
 * same known-household roster travelerColorClass etc. already use
 * (features/travel/travelers.ts) case-insensitively; anyone else
 * (a friend, not one of the four) still gets a reasonable
 * Title-Cased fallback rather than whatever raw casing came back.
 */
function canonicalizePersonName(name: string): string {
  const known = knownTravelers();
  const match = known.find(
    (person) => person.toLowerCase() === name.toLowerCase(),
  );
  if (match) return match;
  return name
    .split(/\s+/)
    .map((word) =>
      word.length > 0
        ? word[0].toUpperCase() + word.slice(1).toLowerCase()
        : word,
    )
    .join(" ");
}

function asPeople(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter((v) => v.length > 0 && v.length <= 60)
    .map(canonicalizePersonName);
  return Array.from(new Set(names));
}

function asTag(value: unknown): EventTag {
  return typeof value === "string" &&
    (EVENT_TAGS as readonly string[]).includes(value)
    ? (value as EventTag)
    : "event";
}

function asNotes(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 1000) : null;
}

/** A whole number in [min, max], else null — used for both leadHours/leadDays, which have different valid ranges (matches zHourlyReminderFields/zReminderFields in features/calendar/schemas.ts). */
function asBoundedInt(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : null;
}

/**
 * Pure, exported for direct testing — never throws. A malformed/
 * unparseable response, or one with nothing sensible to extract at
 * all, comes back as a `low-confidence` result rather than an error:
 * "the model had nothing to say" and "the model's output was junk"
 * should look the same to whoever sent the message — either way,
 * nothing worth creating was found, and the caller replies with a
 * rephrasing nudge instead of a wrong calendar event.
 */
export function parseReminderMessage(
  responseText: string,
  senderFirstName: string,
  messageSentAt: Date,
): ParseReminderResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(responseText));
  } catch {
    return { ok: false, reason: "low-confidence" };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, reason: "low-confidence" };
  }

  const raw = parsed as RawExtraction;
  const title = asTitle(raw.title);

  // No title at all: nothing to remind about, regardless of what else
  // might be present. The model had nothing confident to say.
  if (title === null) {
    return { ok: false, reason: "low-confidence" };
  }

  const explicitPeople = asPeople(raw.people);
  const people =
    explicitPeople.length > 0
      ? explicitPeople
      : [canonicalizePersonName(senderFirstName)];

  // "Remind me in N hours/minutes" is a delay measured from when the
  // message was actually SENT (Telegram's own message.date, passed in
  // as messageSentAt — see the route handler), not "N hours before
  // some other stated event time." When present it fully determines
  // startDate/startTime/remindLeadHours on its own; any separately
  // extracted date/time/leadHours/leadDays are irrelevant here (there
  // may be nothing else to remind against — a bare "due today" has no
  // real time of day at all — so this branch never touches them).
  const inMinutes = asBoundedInt(raw.inMinutes, 1, MAX_DELAY_MINUTES);
  if (inMinutes !== null) {
    const offset = offsetMinutesFor(people);
    const targetInstant = messageSentAt.getTime() + inMinutes * 60_000;
    const { date: startDate, time: startTime } = instantToWallClock(
      targetInstant,
      offset,
    );
    return {
      ok: true,
      event: {
        title,
        tag: asTag(raw.tag),
        people,
        startDate,
        startTime,
        notes: asNotes(raw.notes),
        remindLeadDays: 0,
        // 0, not the usual "no explicit lead -> default 1" rule below:
        // the delay itself IS the whole point here, so the reminder
        // fires right at the computed instant, not an hour before it.
        // Needs zHourlyReminderFields' floor widened from 1 to 0 (see
        // that schema's own v3.7.2 comment) — never reachable from the
        // manual Add Event/Recurring forms, only from this path.
        remindLeadHours: 0,
      },
    };
  }

  const startDate = asDate(raw.date);
  if (startDate === null) {
    return { ok: false, reason: "no-date" };
  }

  const startTime = asTime(raw.time);

  const leadDays = asBoundedInt(raw.leadDays, 0, 365);
  const leadHours = asBoundedInt(raw.leadHours, 0, 23);
  const remindLeadHours =
    !startTime || leadDays !== null ? null : (leadHours ?? 1);
  const remindLeadDays = leadDays ?? (startTime ? 0 : 1);

  return {
    ok: true,
    event: {
      title,
      tag: asTag(raw.tag),
      people,
      startDate,
      startTime,
      notes: asNotes(raw.notes),
      remindLeadDays,
      remindLeadHours,
    },
  };
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_WORD = MONTHS.flatMap((month) => [month, month.slice(0, 3)])
  .concat("sept")
  .join("|");
const DATE = String.raw`(?<date>\d{4}-\d{2}-\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:${MONTH_WORD})(?:\s+\d{4})?|today|tomorrow)`;
const SUBJECT = String.raw`(?<verb>for|about|to)\s+(?<title>.+?)`;
const TIME = String.raw`(?:\s+at\s+(?<time>\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?`;
const LEAD = String.raw`(?:,?\s+(?<lead>a|an|one|\d{1,3})\s+(?<unit>days?|hours?)\s+(?:in advance|beforehand|before))?`;
const DATE_FIRST = new RegExp(
  String.raw`^(?:on\s+)?${DATE}${TIME},?\s+${SUBJECT}${LEAD}$`,
  "i",
);
const SUBJECT_FIRST = new RegExp(
  String.raw`^${SUBJECT}\s+(?:(?<relation>due on|on)\s+)?${DATE}${TIME}${LEAD}$`,
  "i",
);

function resolveReminderDate(value: string, today: string): string | null {
  const text = value.toLowerCase();
  if (text === "today") return today;
  if (text === "tomorrow") return shiftDate(today, 1);
  if (ISO_DATE_PATTERN.test(text)) return asDate(text);
  const numeric = text.match(/^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/);
  if (numeric) {
    const [, day, , month, year] = numeric;
    return asDate(
      [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-"),
    );
  }
  const words = text.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/,
  );
  if (!words) return null;
  const [, day, month, year] = words;
  const index = MONTHS.findIndex(
    (name) =>
      name === month ||
      name.slice(0, 3) === month ||
      (name === "september" && month === "sept"),
  );
  if (index < 0) return null;
  const monthDay = `${String(index + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
  const currentYear = Number(today.slice(0, 4));
  const candidate = `${year ?? currentYear}-${monthDay}`;
  return asDate(
    !year && candidate < today ? `${currentYear + 1}-${monthDay}` : candidate,
  );
}

function resolveReminderTime(value: string): string | null {
  const time = value.match(/^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/i);
  if (!time) return null;
  const [, hour, minute, meridiem] = time;
  let hours = Number(hour);
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0);
  } else if (!minute || hours > 23) return null;
  return `${String(hours).padStart(2, "0")}:${minute ?? "00"}`;
}

function parseLabeledEvent(
  instruction: string,
  lines: string[],
  people: string[],
  messageSentAt: Date,
): ParseReminderResult | undefined {
  const dateLabels = lines.flatMap((line) => {
    const value = line.match(/^\s*(?:event\s+)?date\s*:\s*(.*)$/i)?.[1];
    return value === undefined ? [] : [value];
  });
  if (!dateLabels.length) return;

  const subject = instruction.match(/^(for|about|to)\s+(.+)$/i);
  if (!subject) return;

  const timeLabels = lines.flatMap((line) => {
    const value = line.match(
      /^\s*(?:reporting(?:\s+(?:time|at\s+[^:]+))?|(?:event|start)\s+time|time)\s*:\s*(.*)$/i,
    )?.[1];
    return value === undefined ? [] : [value];
  });
  const invalid = { ok: false, reason: "invalid-schedule" } as const;
  if (dateLabels.length !== 1 || timeLabels.length > 1) return invalid;

  const offset = offsetMinutesFor(people);
  const today = instantToWallClock(messageSentAt.valueOf(), offset).date;
  const dateText = dateLabels[0].trim();
  const weekday = dateText.match(
    /^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),?\s+/i,
  );
  const date = resolveReminderDate(
    weekday ? dateText.slice(weekday[0].length) : dateText,
    today,
  );
  if (!date || date < today) return invalid;
  if (weekday) {
    const actual = new Intl.DateTimeFormat("en", {
      weekday: "long",
      timeZone: "UTC",
    }).format(new Date(date + "T00:00:00Z"));
    if (weekday[1].toLowerCase() !== actual.toLowerCase()) return invalid;
  }

  const timeText = timeLabels[0]?.trim();
  const zone = timeText?.match(/\s+(IST|SGT)$/i)?.[1].toUpperCase();
  const time =
    timeText === undefined
      ? null
      : resolveReminderTime(
          zone ? timeText.slice(0, -zone.length).trim() : timeText,
        );
  if (timeText !== undefined && !time) return invalid;
  const sourceOffset =
    zone === "IST"
      ? IST_OFFSET_MINUTES
      : zone === "SGT"
        ? SINGAPORE_OFFSET_MINUTES
        : offset;
  const instant = time
    ? Date.parse(date + "T" + time + ":00Z") - sourceOffset * 60_000
    : null;
  if (instant !== null && instant <= messageSentAt.valueOf()) return invalid;
  const schedule =
    instant !== null
      ? instantToWallClock(instant, offset)
      : { date, time: null };

  const [, verb, description] = subject;
  const reference = description.match(
    /\s+(registration\s+(?:number|no\.?)\s*:.*)$/i,
  );
  const title = reference
    ? description.slice(0, reference.index).trim()
    : description.trim();
  if (!title) return invalid;
  return parseReminderMessage(
    JSON.stringify({
      title,
      ...schedule,
      people,
      tag: verb.toLowerCase() === "to" ? "action" : "event",
      notes: [reference?.[1], ...lines].filter(Boolean).join("\n"),
    }),
    people[0],
    messageSentAt,
  );
}

function parseExplicitDateReminder(
  message: string,
  senderFirstName: string,
  messageSentAt: Date,
): ParseReminderResult | undefined {
  const [firstLine, ...rest] = message.trim().split(/\r?\n/);
  const request = firstLine
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?]$/, "");
  const command = request.match(
    /^(?:atlas[, ]+)?(?:(?:can|could|would) you |please )?(?:remind|add (?:a|the following) reminder for)\s+([\p{L}]+(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)[\p{L}]+)*)\s*,?\s+(.+)$/iu,
  );
  if (!command) return;
  const [, recipients, instruction] = command;
  const known = knownTravelers();
  const people = recipients
    .split(/\s*(?:,\s*(?:and\s+)?|\band\b|&)\s*/i)
    .map((name) =>
      name.toLowerCase() === "me"
        ? canonicalizePersonName(senderFirstName)
        : known.find((person) => person.toLowerCase() === name.toLowerCase()),
    );
  if (!people.every((person): person is string => Boolean(person))) return;

  const labeled = parseLabeledEvent(instruction, rest, people, messageSentAt);
  if (labeled) return labeled;

  const delay = instruction.match(
    /^in (a|an|one|\d{1,4}) (minutes?|mins?|hours?|hrs?) (?:to|about|for) (.+)$/i,
  );
  if (delay) {
    const [, amount, unit, title] = delay;
    const inMinutes =
      (/^\d+$/.test(amount) ? Number(amount) : 1) * (/^h/i.test(unit) ? 60 : 1);
    if (inMinutes < 1 || inMinutes > MAX_DELAY_MINUTES)
      return { ok: false, reason: "invalid-schedule" };
    return parseReminderMessage(
      JSON.stringify({ title, inMinutes, people, tag: "action" }),
      senderFirstName,
      messageSentAt,
    );
  }

  const dateFirst = instruction.match(DATE_FIRST);
  const fields = dateFirst?.groups ?? instruction.match(SUBJECT_FIRST)?.groups;
  if (!fields) return;
  const title = fields.title
    .trim()
    .replace(/^["“]|["”]$/g, "")
    .trim();

  // Avoid treating extra schedule instructions as part of the title.
  if (!title || title.length > 200) return;
  if (
    /\b(?:and remind|before|in advance|today|tomorrow|next week|\d{1,2}:\d{2}|\d\s*(?:am|pm))\b/i.test(
      title,
    )
  )
    return;

  if (new RegExp(String.raw`\b${DATE}\b`, "i").test(title))
    return { ok: false, reason: "invalid-schedule" };

  const timezoneOffset = offsetMinutesFor(people);
  const today = instantToWallClock(
    messageSentAt.valueOf(),
    timezoneOffset,
  ).date;
  const date = resolveReminderDate(fields.date, today);
  const time = fields.time ? resolveReminderTime(fields.time) : null;
  if (!date || date < today || (fields.time && !time))
    return { ok: false, reason: "invalid-schedule" };
  if (
    time &&
    Date.parse(date + "T" + time + ":00Z") - timezoneOffset * 60_000 <=
      messageSentAt.valueOf()
  )
    return { ok: false, reason: "invalid-schedule" };

  const isAction = fields.verb.toLowerCase() === "to";
  const direct =
    Boolean(dateFirst) ||
    (isAction && fields.relation?.toLowerCase() !== "due on");
  const lead = fields.lead
    ? /^\d+$/.test(fields.lead)
      ? Number(fields.lead)
      : 1
    : null;
  const byHours = /^hour/i.test(fields.unit ?? "");
  if (lead !== null && (byHours ? !time || lead > 23 : lead > 365))
    return { ok: false, reason: "invalid-schedule" };

  return parseReminderMessage(
    JSON.stringify({
      title,
      date,
      time,
      people,
      notes: rest.join("\n").trim() || null,
      leadDays: byHours ? null : (lead ?? (time ? null : direct ? 0 : 1)),
      leadHours: byHours ? lead : time && lead === null && direct ? 0 : null,
      tag: isAction ? "action" : "event",
    }),
    senderFirstName,
    messageSentAt,
  );
}

/** Read a pasted confirmation with one explicit appointment date and time. */
function parseAppointmentConfirmation(
  message: string,
  senderFirstName: string,
  messageSentAt: Date,
): ParseReminderResult | undefined {
  const [header, ...lines] = message.trim().split(/\r?\n/);
  const recipient = header.match(
    /^(?:atlas[,\s]+)?remind\s+([\p{L}]+)\s*,?\s*(?:👋\uFE0F?)?$/iu,
  )?.[1];
  if (!recipient) return;

  const person =
    recipient.toLowerCase() === "me"
      ? canonicalizePersonName(senderFirstName)
      : knownTravelers().find(
          (name) => name.toLowerCase() === recipient.toLowerCase(),
        );
  if (!person) return;

  const fields = lines.map((line) => line.trim());
  const appointment = fields.flatMap((line) => {
    const match = line.match(
      /^your appointment (?:with|at) (.{1,150}?) (?:is|has been) confirmed\b/i,
    );
    return match ? [match[1].trim()] : [];
  });
  if (!appointment.length) return;
  const dates = fields.flatMap((line) => {
    const match = line.match(
      /^(?:(?:📅|📆|🗓)\uFE0F?\s*|date:\s*)?(\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{4}-\d{2}-\d{2})$/iu,
    );
    return match ? [match[1]] : [];
  });
  const times = fields.flatMap((line) => {
    const match = line.match(
      /^(?:[🕐-🕧⏰]\uFE0F?\s*|time:\s*)?(\d{1,2}:\d{2}\s*(?:am|pm)?)$/iu,
    );
    return match ? [match[1]] : [];
  });
  if (appointment.length !== 1 || dates.length !== 1 || times.length !== 1)
    return { ok: false, reason: "invalid-schedule" };

  const date = resolveReminderDate(dates[0], "");
  const time = resolveReminderTime(times[0]);
  if (!date || !time) return { ok: false, reason: "invalid-schedule" };
  const start =
    Date.parse(date + "T" + time + ":00Z") -
    offsetMinutesFor([person]) * 60_000;
  if (start <= messageSentAt.valueOf())
    return { ok: false, reason: "invalid-schedule" };

  const location = fields.find((line) =>
    /^(?:📍\s*)?location:\s*\S/i.test(line),
  );
  return parseReminderMessage(
    JSON.stringify({
      title: "Appointment with " + appointment[0],
      date,
      time,
      people: [person],
      notes: location?.replace(/^📍\s*/u, ""),
    }),
    senderFirstName,
    messageSentAt,
  );
}

/**
 * Orchestrator — builds the prompt (today's date via todayISODate() so
 * the model can resolve relative phrases), calls the configured AI
 * provider, and delegates to parseReminderMessage. Never throws: a
 * thrown/failed provider call or an unconfigured provider both come
 * back as `provider-error`, distinct from a genuine parsing failure.
 */
export async function extractReminderFromMessage(
  messageText: string,
  senderFirstName: string,
  messageSentAt: Date,
): Promise<ParseReminderResult> {
  const explicit =
    parseAppointmentConfirmation(messageText, senderFirstName, messageSentAt) ??
    parseExplicitDateReminder(messageText, senderFirstName, messageSentAt);
  if (explicit) return explicit;

  const prompt = buildPrompt(
    messageText,
    senderFirstName,
    todayISODate(messageSentAt),
  );

  let responseText: string | null;
  try {
    responseText = await callConfiguredProvider(
      prompt,
      2048,
      AbortSignal.timeout(15_000),
      {
        type: "object",
        properties: {
          title: { type: ["string", "null"] },
          date: { type: ["string", "null"] },
          time: { type: ["string", "null"] },
          people: { type: "array", items: { type: "string" } },
          tag: { type: "string", enum: EVENT_TAGS },
          notes: { type: ["string", "null"] },
          leadHours: { type: ["integer", "null"] },
          leadDays: { type: ["integer", "null"] },
          inMinutes: { type: ["integer", "null"] },
        },
      },
      256,
    );
  } catch {
    return { ok: false, reason: "provider-error" };
  }
  if (responseText === null) {
    return { ok: false, reason: "provider-error" };
  }

  const parsed = parseReminderMessage(
    responseText,
    senderFirstName,
    messageSentAt,
  );
  if (parsed.ok) {
    const offset = offsetMinutesFor(parsed.event.people);
    const today = instantToWallClock(messageSentAt.valueOf(), offset).date;
    const { startDate, startTime } = parsed.event;
    if (
      startDate < today ||
      (startTime &&
        Date.parse(startDate + "T" + startTime + ":00Z") - offset * 60_000 <=
          messageSentAt.valueOf())
    )
      return { ok: false, reason: "invalid-schedule" };
  }
  return parsed;
}
