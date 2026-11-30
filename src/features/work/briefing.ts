import "server-only";
import { indiaDay } from "@/lib/personal-assistant/intent";
import { shiftDay } from "@/lib/personal-assistant/atlas-intent";
import { readWork } from "./store";
import {
  sectionsFor,
  stageLabel,
  weekBounds,
  workTerms,
  type WorkKind,
  type WorkRecord,
} from "./model";

type BriefingMode =
  | "today"
  | "week"
  | "friday"
  | "meeting"
  | "history"
  | "search"
  | "actions"
  | "milestones"
  | "decisions"
  | "briefing";

export function describeWork(record: WorkRecord, kind?: WorkKind) {
  const date =
    kind === "meetings" && record.details.meeting_date
      ? `meeting ${record.details.meeting_date} · recorded ${record.as_of}`
      : `recorded ${record.as_of}`;
  return `• ${record.title} — ${stageLabel(record.status)} · ${date}${record.due_date ? ` · due ${record.due_date}` : ""}${record.priority ? ` · P${record.priority}` : ""}
  ${record.summary.slice(0, 270)}`;
}

function workSummary(groups: [string, WorkRecord[]][]) {
  return groups.flatMap(([title, rows]) =>
    rows.length
      ? [
          title,
          ...rows.slice(0, 5).map((record) => describeWork(record, "actions")),
        ]
      : [],
  );
}

const dateWarning = (rows: WorkRecord[]) =>
  rows.length && rows.every((record) => record.status === "needs_review")
    ? "The available entries are historical context and need confirmation before you rely on them as current commitments."
    : "";

export async function buildWorkBriefing(
  mode: BriefingMode,
  now: Date,
  subject = "",
) {
  const terms = workTerms(subject);
  if (["today", "week", "friday", "actions"].includes(mode)) {
    const { records, total } = await readWork("actions", { terms, limit: 60 });
    const groups = sectionsFor(now, records);
    const { today, monday, sunday } = weekBounds(now);
    const completedThisWeek = groups["Recently completed"].filter((record) => {
      const completed = record.details.completed_at
        ? indiaDay(new Date(record.details.completed_at))
        : record.as_of;
      return completed >= monday && completed <= today;
    });
    const picks: [string, WorkRecord[]][] =
      mode === "today"
        ? [
            ["Due today or overdue", groups.Today],
            ["Needs confirmation", groups["Needs confirmation"]],
          ]
        : mode === "friday"
          ? [
              ["Completed this week", completedThisWeek],
              [
                "Still outstanding",
                [
                  ...groups.Today,
                  ...groups["This week"],
                  ...groups.Outstanding,
                ],
              ],
              ["Needs confirmation", groups["Needs confirmation"]],
            ]
          : [
              ["Due today or overdue", groups.Today],
              ["Due later this week", groups["This week"]],
              ["Outstanding", groups.Outstanding],
              ["Needs confirmation", groups["Needs confirmation"]],
            ];
    picks.push(["Import conflicts", groups["Import conflicts"]]);
    const lines = workSummary(picks);
    return [
      mode === "today"
        ? `Work priorities · ${today}`
        : mode === "week"
          ? `Work priorities · ${monday} to ${sunday}`
          : mode === "friday"
            ? `Friday work review · ${today}`
            : "Work actions",
      ...(lines.length
        ? lines
        : ["No relevant actions are recorded for this view."]),
      ...(picks.some(([, rows]) => rows.length > 5) || total > records.length
        ? [
            "Showing a limited list. Narrow by initiative or use the Work view for more.",
          ]
        : []),
      ...(dateWarning(records) ? [dateWarning(records)] : []),
    ].join("\n");
  }
  const kinds: WorkKind[] =
    mode === "meeting"
      ? ["stakeholders", "meetings", "actions", "decisions"]
      : mode === "history"
        ? ["meetings"]
        : mode === "decisions"
          ? ["decisions"]
          : mode === "milestones"
            ? ["initiatives", "actions"]
            : mode === "briefing"
              ? ["briefings"]
              : ["initiatives", "actions", "decisions", "meetings"];
  const today = weekBounds(now).today;
  const batches = await Promise.all(
    kinds.map(async (kind) => {
      const { records, total } = await readWork(kind, {
        terms,
        limit:
          mode === "milestones" || mode === "decisions"
            ? 20
            : mode === "briefing"
              ? 1
              : 4,
      });
      let rows =
        mode === "milestones"
          ? records
              .filter(
                (record) =>
                  record.due_date &&
                  record.due_date >= today &&
                  record.status !== "completed",
              )
              .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
          : mode === "decisions"
            ? records.filter(
                (record) =>
                  !["completed", "decided", "closed", "approved"].includes(
                    record.status,
                  ),
              )
            : records;
      if (kind === "meetings")
        rows = rows
          .slice()
          .sort((a, b) =>
            (b.details.meeting_date ?? b.as_of).localeCompare(
              a.details.meeting_date ?? a.as_of,
            ),
          );
      return {
        kind,
        rows: rows.slice(0, 4),
        limited: rows.length > 4 || total > records.length,
      };
    }),
  );
  const all = batches.flatMap((batch) => batch.rows);
  return [
    subject ? `Work knowledge · ${subject}` : "Work knowledge",
    ...(all.length
      ? batches.flatMap(({ kind, rows }) =>
          rows.length
            ? [
                kind[0].toUpperCase() + kind.slice(1),
                ...rows.map((r) => describeWork(r, kind)),
              ]
            : [],
        )
      : [
          mode === "milestones"
            ? "No dated upcoming milestones were found in the current knowledge base."
            : "No matching records were found in the current knowledge base.",
        ]),
    ...(dateWarning(all) ? [dateWarning(all)] : []),
    ...(all.length && all.every((record) => record.as_of < shiftDay(today, -30))
      ? [
          "The matching records are more than 30 days old. Check the latest position before acting.",
        ]
      : []),
    ...(mode === "history" && all.some((row) => !row.details.meeting_date)
      ? [
          "Some meeting dates are missing. Recorded dates show when the notes were captured.",
        ]
      : []),
    ...(batches.some((batch) => batch.limited)
      ? ["Showing a limited set of matching records."]
      : []),
  ].join("\n");
}
