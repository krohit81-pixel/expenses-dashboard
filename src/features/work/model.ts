import { z } from "zod";
import { indiaDay } from "@/lib/personal-assistant/intent";
import { shiftDay } from "@/lib/personal-assistant/atlas-intent";

export const workKinds = [
  "actions",
  "initiatives",
  "stakeholders",
  "meetings",
  "decisions",
  "briefings",
] as const;
export type WorkKind = (typeof workKinds)[number];

export const statuses = [
  "needs_review",
  "outstanding",
  "deferred",
  "completed",
] as const;
export const stageLabel = (value: string) =>
  ({
    needs_review: "Needs confirmation",
    outstanding: "Outstanding",
    deferred: "Deferred",
    completed: "Completed",
  })[value] ?? value.replaceAll("_", " ");

export const workRecord = z.object({
  record_key: z.string(),
  title: z.string(),
  summary: z.string(),
  status: z.string(),
  source_ref: z.string(),
  as_of: z.iso.date(),
  due_date: z.iso.date().nullable(),
  priority: z.number().int().min(1).max(5).nullable(),
  updated_at: z.iso.datetime({ offset: true }),
  details: z.object({
    initiative_key: z.string().nullish(),
    stakeholders: z.array(z.string()).nullish(),
    meeting_date: z.iso.date().nullish(),
    completed_at: z.iso.datetime({ offset: true }).nullish(),
    action_notes: z
      .array(z.object({ text: z.string(), at: z.string(), source: z.string() }))
      .nullish(),
    import_conflict: z.record(z.string(), z.unknown()).nullish(),
  }),
});
export type WorkRecord = z.infer<typeof workRecord>;
export const workResult = z.object({
  records: z.array(workRecord),
  total: z.number().int(),
  last_updated: z.string().nullable(),
});

export const actionPatch = z
  .object({
    title: z.string().trim().min(3).max(180).optional(),
    status: z.enum(statuses).optional(),
    priority: z.number().int().min(1).max(5).nullable().optional(),
    due_date: z.iso.date().nullable().optional(),
    initiative_key: z.string().max(200).nullable().optional(),
    note: z.string().trim().min(1).max(1500).optional(),
    resolve_conflict: z.boolean().optional(),
  })
  .strict()
  .refine(
    (patch) =>
      Object.keys(patch).length > 0 &&
      (patch.status !== "deferred" || Boolean(patch.due_date)),
  );
export type ActionPatch = z.infer<typeof actionPatch>;

export const normalizeWork = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function workTerms(text: string) {
  const filler = new Set([
    "the",
    "a",
    "an",
    "with",
    "for",
    "of",
    "about",
    "and",
    "my",
    "work",
    "discuss",
    "discussion",
    "to",
    "on",
    "last",
    "latest",
  ]);
  return [
    ...new Set(
      normalizeWork(text)
        .split(" ")
        .filter((word) => word.length >= 2 && !filler.has(word)),
    ),
  ].slice(0, 8);
}

export function weekBounds(now: Date) {
  const today = indiaDay(now);
  const offset = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7;
  const monday = shiftDay(today, -offset);
  return { today, monday, sunday: shiftDay(monday, 6) };
}

export function resolveWorkDate(text: string, now: Date) {
  const date = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "");
  const today = indiaDay(now);
  if (z.iso.date().safeParse(date).success) return date;
  if (date === "today") return today;
  if (date === "tomorrow") return shiftDay(today, 1);
  const names = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  const weekday = names.indexOf(date);
  if (weekday === -1) return null;
  const current = new Date(today + "T00:00:00Z").getUTCDay();
  const distance = (weekday - current + 7) % 7;
  return distance ? shiftDay(today, distance) : null;
}

export function initiativeMatches(record: WorkRecord, initiative: WorkRecord) {
  if (record.details.initiative_key)
    return record.details.initiative_key === initiative.record_key;
  const text = " " + normalizeWork(record.title + " " + record.summary) + " ";
  const terms = workTerms(initiative.record_key);
  return (
    terms.length > 0 && terms.every((word) => text.includes(" " + word + " "))
  );
}

export function sectionsFor(now: Date, actions: WorkRecord[]) {
  const { today, monday, sunday } = weekBounds(now);
  const buckets: Record<string, WorkRecord[]> = {
    Today: [],
    "This week": [],
    Outstanding: [],
    "Needs confirmation": [],
    "Import conflicts": [],
    Deferred: [],
    "Recently completed": [],
  };
  for (const action of actions) {
    if (action.details.import_conflict) {
      buckets["Import conflicts"].push(action);
    } else if (action.status === "completed") {
      const completed = action.details.completed_at
        ? indiaDay(new Date(action.details.completed_at))
        : action.as_of;
      if (completed >= shiftDay(today, -14))
        buckets["Recently completed"].push(action);
    } else if (
      action.status === "needs_review" ||
      !["outstanding", "deferred"].includes(action.status)
    )
      buckets["Needs confirmation"].push(action);
    else if (
      action.status === "deferred" &&
      (!action.due_date || action.due_date > today)
    )
      buckets.Deferred.push(action);
    else if (action.due_date && action.due_date <= today)
      buckets.Today.push(action);
    else if (
      action.due_date &&
      action.due_date >= monday &&
      action.due_date <= sunday
    )
      buckets["This week"].push(action);
    else buckets.Outstanding.push(action);
  }
  for (const rows of Object.values(buckets))
    rows.sort(
      (a, b) =>
        (a.priority ?? 6) - (b.priority ?? 6) ||
        (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"),
    );
  return buckets;
}
