import "server-only";
import { z } from "zod";
import {
  actionPatch,
  resolveWorkDate,
  workTerms,
  normalizeWork,
  type ActionPatch,
} from "./model";
import { buildWorkBriefing } from "./briefing";
import { matchingActions, updateWorkAction } from "./store";

export const workConfirmation = z.object({
  kind: z.literal("work-confirmation"),
  choices: z
    .array(
      z.object({
        key: z.string().max(200),
        expected: z.iso.datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(6),
  patch: actionPatch,
});
export type WorkConfirmation = z.infer<typeof workConfirmation>;
type WorkReply = { text: string; confirmation?: WorkConfirmation | null };

const rank = {
  critical: 1,
  urgent: 1,
  high: 2,
  medium: 3,
  normal: 3,
  low: 4,
  lowest: 5,
} as const;
const workMarker = /\b(?:work|mizuho)\b/i;
const title = (value: string) =>
  value
    .trim()
    .replace(/[.!?]+$/, "")
    .trim();

function changeLabel(patch: ActionPatch) {
  if (patch.status === "completed") return "Marked completed";
  if (patch.status === "deferred") return "Deferred until " + patch.due_date;
  return "Priority P" + patch.priority;
}

export function parseWorkRead(
  input: string,
): [Parameters<typeof buildWorkBriefing>[0], string?] | null {
  const text = title(input);
  if (
    /\b(?:email|inbox|gmail|yahoo|credit cards?|card statements?)\b/i.test(text)
  )
    return null;
  let match =
    /^(?:prepare me|brief me|meeting prep) (?:for )?(?:my )?(?:meeting )?with (.+)$/i.exec(
      text,
    );
  if (match) return ["meeting", match[1]];
  match =
    /^(?:what did i discuss|what did we discuss) with (.+?)(?: in (?:my|our) last meeting)?$/i.exec(
      text,
    );
  if (match) return ["history", match[1]];
  match =
    /^(?:what(?: is|'s) the latest position on|give me an update on|update on) (.+)$/i.exec(
      text,
    );
  if (match) return ["search", match[1]];
  match =
    /^(?:what are|show me|list) (?:the )?upcoming (?:(.+?) )?milestones$/i.exec(
      text,
    );
  if (match) return ["milestones", match[1]];
  if (
    /^(?:what|which) (?:work )?decisions are pending$/i.test(text) ||
    /^(?:pending|unresolved) (?:work )?decisions$/i.test(text)
  )
    return ["decisions"];
  if (
    /^(?:what actions are outstanding|which actions require my attention|outstanding (?:work )?actions)$/i.test(
      text,
    )
  )
    return ["actions"];
  if (/^(?:what are )?my priorities today$/i.test(text)) return ["today"];
  if (!workMarker.test(text)) return null;
  if (/\b(?:friday|progress review)\b/i.test(text)) return ["friday"];
  if (/\b(?:weekly briefing|latest briefing)\b/i.test(text))
    return ["briefing"];
  if (/\bmilestones?\b/i.test(text))
    return [
      "milestones",
      text
        .replace(/^(?:show|list|what are)(?: me)? (?:the )?/i, "")
        .replace(/\b(?:upcoming|work|mizuho|milestones?|for)\b/gi, "")
        .trim(),
    ];
  if (/\bdecision/i.test(text)) return ["decisions"];
  if (/\b(?:week|monday)\b/i.test(text)) return ["week"];
  if (/\b(?:today|daily|priorities)\b/i.test(text)) return ["today"];
  if (/\bactions?\b/i.test(text)) return ["actions"];
  match =
    /\b(?:work|mizuho) (?:knowledge |search |update (?:on )?)?(.+)$/i.exec(
      text,
    );
  return ["search", match?.[1]];
}

export async function answerWorkRequest(
  input: string,
  saved: WorkConfirmation | undefined,
  now: Date,
  requestKey: string,
): Promise<WorkReply | null> {
  const text = title(input).replace(/^please\s+/i, "");
  const confirmation = /^confirm work ([1-6])$/i.exec(text);
  if (confirmation && saved) {
    const selected = saved.choices[Number(confirmation[1]) - 1];
    if (!selected)
      return { text: "Choose a listed number, or say “Cancel work update”." };
    const result = await updateWorkAction({
      ...selected,
      patch: saved.patch,
      source: "telegram",
    });
    return result.status === "saved"
      ? {
          text: `${result.title} · ${changeLabel(saved.patch)}.`,
          confirmation: null,
        }
      : {
          text: "The action changed after the options were shown. Send your instruction again.",
          confirmation: null,
        };
  }
  if (/^cancel work update$/i.test(text))
    return { text: "Work update canceled.", confirmation: null };
  if (/^confirm work\b/i.test(text))
    return { text: "There is no matching pending work update." };

  let match = /^add (?:a |an )?(?:work )?action(?:\s+to|\s*:)?\s+(.+)$/i.exec(
    text,
  );
  if (match) {
    const parsed = actionPatch.safeParse({
      title: match[1],
      status: "outstanding",
    });
    if (!parsed.success)
      return { text: "Give the work action a title of 3 to 180 characters." };
    const result = await updateWorkAction({
      key: requestKey,
      patch: parsed.data,
      source: "telegram",
    });
    return {
      text:
        result.status === "saved"
          ? `Added ${result.title}.`
          : "That instruction was already processed.",
      confirmation: null,
    };
  }

  let target: string | undefined;
  let patch: ActionPatch | undefined;
  match = /^mark (.+) as completed$/i.exec(text);
  if (match) {
    target = match[1];
    patch = { status: "completed" };
  }
  match =
    /^change (.+?) priority to (critical|urgent|high|medium|normal|low|lowest|[1-5])$/i.exec(
      text,
    );
  if (match) {
    target = match[1];
    patch = {
      priority:
        rank[match[2].toLowerCase() as keyof typeof rank] ?? Number(match[2]),
    };
  }
  match = /^defer (.+?) until (.+)$/i.exec(text);
  if (match) {
    const date = resolveWorkDate(match[2], now);
    if (!date || date < weekBoundsToday(now))
      return {
        text: "Provide a date today or later, such as “Defer the work action until 2026-12-04”.",
      };
    target = match[1];
    patch = { status: "deferred", due_date: date };
  }
  if (target && patch) {
    const { records, total } = await matchingActions(target);
    if (!records.length)
      return {
        text: "No work action matched that description. Try its exact title.",
      };
    if (total > 6)
      return {
        text: "Several work actions match. Use a more specific title or initiative.",
      };
    const terms = workTerms(target);
    const strong = " " + normalizeWork(records[0].title) + " ";
    const needsConfirmation =
      records.length > 1 ||
      terms.length < 2 ||
      !terms.every((term) => strong.includes(" " + term + " ")) ||
      (records[0].status === "completed" && patch.status === "deferred");
    if (needsConfirmation)
      return {
        text:
          changeLabel(patch) +
          ". Confirm which work action to update:\n" +
          records
            .map((record, i) => `${i + 1}. ${record.title} · ${record.status}`)
            .join("\n") +
          "\nReply “Confirm work 1” with the matching number, or “Cancel work update.”",
        confirmation: {
          kind: "work-confirmation",
          choices: records.map((record) => ({
            key: record.record_key,
            expected: record.updated_at,
          })),
          patch,
        },
      };
    const result = await updateWorkAction({
      key: records[0].record_key,
      expected: records[0].updated_at,
      patch,
      source: "telegram",
    });
    return {
      text:
        result.status === "saved"
          ? `${result.title} · ${changeLabel(patch)}.`
          : "The work action changed. Check the latest record and try again.",
      confirmation: null,
    };
  }
  const read = parseWorkRead(text);
  return read ? { text: await buildWorkBriefing(read[0], now, read[1]) } : null;
}
function weekBoundsToday(now: Date) {
  return resolveWorkDate("today", now)!;
}
