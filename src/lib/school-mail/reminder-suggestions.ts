import { z } from "zod";
import {
  needsStudentSelection,
  validStudentEvidence,
  hasStudentName,
} from "./student-profile";
import { literalKey } from "./image-extraction";

/** Proposals only. This module has no calendar, database or messaging client. */
export const REMINDER_SUGGESTION_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description:
        "A concise parent action or event title, at most 120 characters.",
    },
    date: {
      type: "string",
      description:
        "YYYY-MM-DD, only if the year/month/day are explicitly stated in the evidence. Empty if ambiguous; never infer a year.",
    },
    time: {
      type: "string",
      description:
        "HH:mm, 24-hour Asia/Kolkata time exactly supported by evidence; empty if no time is stated.",
    },
    evidence: {
      type: "array",
      items: { type: "string" },
      description:
        "1 to 3 verbatim source quotes, at most 700 characters each, connecting this action/event to its date/time. Never use a publication date or another student's row.",
    },
  },
  required: ["title", "date", "time", "evidence"],
  additionalProperties: false,
};
const proposalSchema = z.object({
  title: z.string().trim().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.union([
    z.literal(""),
    z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  ]),
  evidence: z.array(z.string().trim().min(1).max(700)).min(1).max(3),
});
export type ReminderProposal = z.infer<typeof proposalSchema>;
export type SuggestedReminder = ReminderProposal & { emailId: number };

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const monthPattern =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
function isoDate(year: number, month: number, day: number): string | null {
  const value = new Date(Date.UTC(year, month - 1, day));
  return year >= 2000 &&
    year <= 2200 &&
    value.getUTCFullYear() === year &&
    value.getUTCMonth() === month - 1 &&
    value.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
}
/** Deliberately reject missing years and ambiguous numeric day/month order. */
export function explicitDates(text: string): Set<string> {
  text = text.replace(/\s+/g, " ");
  const dates = new Set<string>();
  const add = (year: number, month: number, day: number) => {
    const date = isoDate(year, month, day);
    if (date) dates.add(date);
  };
  for (const m of text.matchAll(/\b(20\d{2}|21\d{2}|2200)-(\d{2})-(\d{2})\b/g))
    add(+m[1], +m[2], +m[3]);
  for (const m of text.matchAll(
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?[ \\t-]+(${monthPattern})[ \\t,/-]+(20\\d{2}|21\\d{2}|2200)\\b`,
      "gi",
    ),
  ))
    add(+m[3], months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]);
  for (const m of text.matchAll(
    new RegExp(
      `\\b(${monthPattern})[ \\t]+(\\d{1,2})(?:st|nd|rd|th)?[ \\t,]+(20\\d{2}|21\\d{2}|2200)\\b`,
      "gi",
    ),
  ))
    add(+m[3], months.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
  for (const m of text.matchAll(
    /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d{2}|21\d{2}|2200)\b/g,
  ))
    if (+m[1] > 12) add(+m[3], +m[2], +m[1]);
  return dates;
}
export function explicitTimes(text: string): Set<string> {
  const times = new Set<string>();
  for (const m of text.matchAll(
    /\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/gi,
  )) {
    if (+m[1] < 1 || +m[1] > 12) continue;
    const hour = (+m[1] % 12) + (/p/i.test(m[3]) ? 12 : 0);
    times.add(`${String(hour).padStart(2, "0")}:${m[2] ?? "00"}`);
  }
  for (const m of text.matchAll(
    /\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi,
  ))
    times.add(`${m[1].padStart(2, "0")}:${m[2]}`);
  return times;
}
export interface ReminderSourceItem {
  emailId: number;
  category: string;
  audience?: unknown;
  reminder?: unknown;
  evidence?: string | string[];
}
/** Validate against the same bounded source text seen by the report model.
 * Literal grounding cannot establish that OCR or the model's semantic match
 * was correct. Uncertain proposals remain review notes, never calendar writes. */
export function collectReminderSuggestions(
  items: ReminderSourceItem[],
  source: (emailId: number) => string,
  asOf: Date,
) {
  const reminders: SuggestedReminder[] = [];
  const review = new Set<number>();
  const seen = new Set<string>();
  const local = new Date(asOf.valueOf() + 19_800_000).toISOString();
  const today = local.slice(0, 10),
    nowTime = local.slice(11, 16);
  for (const item of items) {
    if (item.reminder == null || item.audience === "review") continue;
    if (
      ![
        "Actions for parents",
        "Student action required",
        "Upcoming events",
      ].includes(item.category)
    )
      continue;
    const parsed = proposalSchema.safeParse(item.reminder);
    if (!parsed.success) {
      review.add(item.emailId);
      continue;
    }
    const proposal = parsed.data;
    const originalText = source(item.emailId);
    const original = literalKey(originalText);
    const dates = new Set(
      proposal.evidence.flatMap((q) => [...explicitDates(q)]),
    );
    const times = new Set(
      proposal.evidence.flatMap((q) => [...explicitTimes(q)]),
    );
    if (needsStudentSelection(originalText)) {
      const scope = Array.isArray(item.evidence)
        ? item.evidence
        : [item.evidence ?? ""];
      if (
        !scope.length ||
        !proposal.evidence.every((q) =>
          scope.some((s) => literalKey(s).includes(literalKey(q))),
        )
      ) {
        review.add(item.emailId);
        continue;
      }
      if (item.audience === "student") {
        const namedQuotes = proposal.evidence.filter(hasStudentName);
        if (
          !validStudentEvidence(proposal.evidence, originalText) ||
          (proposal.time &&
            !namedQuotes.some((q) => explicitTimes(q).has(proposal.time)))
        ) {
          review.add(item.emailId);
          continue;
        }
      }
    }
    // One date and at most one time per proposal prevents cross-wiring two
    // dates/slots in a table or combining a header date with an unrelated row.
    const supported =
      proposal.evidence.every((q) => original.includes(literalKey(q))) &&
      dates.size === 1 &&
      dates.has(proposal.date) &&
      (proposal.time
        ? times.size === 1 && times.has(proposal.time)
        : times.size === 0);
    if (!supported) {
      review.add(item.emailId);
      continue;
    }
    if (
      proposal.date < today ||
      (proposal.date === today && proposal.time && proposal.time < nowTime)
    )
      continue;
    const key = `${literalKey(proposal.title)}|${proposal.date}|${proposal.time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reminders.push({ ...proposal, emailId: item.emailId });
  }
  reminders.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { reminders, review: [...review] };
}
export function reminderWhen(reminder: SuggestedReminder) {
  const date = new Date(`${reminder.date}T00:00:00Z`).toLocaleDateString(
    "en-GB",
    { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" },
  );
  return `${date}${reminder.time ? `, ${reminder.time} IST` : " — choose a reminder time"}`;
}
