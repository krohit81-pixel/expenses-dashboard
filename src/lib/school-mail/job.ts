import { SchoolMailError } from "./reader";
import type { ReportWindow } from "./report";
import { dailyWindow, reportChunks } from "./report";
import {
  splitTelegramSchoolDigest,
  isTelegramSchoolReminderCommand,
} from "./telegram-digest";
export type ReportStatus =
  "preparing" | "ready" | "sending" | "sent" | "failed" | "uncertain";
export interface ReportRecord {
  window_start: string;
  window_end: string;
  status: ReportStatus;
  report: string | null;
  chunks: string[];
  sent_parts: number;
  delivery_ids: string[];
  target: string | null;
  error: string | null;
}
export interface ReportStore {
  pending(): Promise<ReportRecord | null>;
  lastSent(): Promise<string | undefined>;
  reserve(window: ReportWindow): Promise<boolean>;
  update(
    end: string,
    expected: ReportStatus,
    patch: Partial<Omit<ReportRecord, "window_start" | "window_end">>,
    expectedPart?: number,
  ): Promise<boolean>;
}
export interface ReportJobDependencies {
  store: ReportStore;
  prepare(window: ReportWindow): Promise<string>;
  getTarget(): Promise<string>;
  send(target: string, title: string, body: string): Promise<string>;
  /** Stop only BETWEEN confirmed sends; a later invocation resumes safely. */
  shouldPause?(): boolean;
}
/** Durable claim before each external side effect. Telegram has no idempotency
 * key, so an uncertain send is deliberately held for manual review, not retried.
 */
export async function runReportJob(
  deps: ReportJobDependencies,
  now = new Date(),
) {
  let record = await deps.store.pending();
  if (record && ["preparing", "sending", "uncertain"].includes(record.status))
    return {
      status: "blocked" as const,
      reason: "An earlier run needs review before delivery can continue.",
    };
  if (!record) {
    const last = await deps.store.lastSent();
    const boundary = dailyWindow(now).end.toISOString();
    if (last === boundary) return { status: "already_sent" as const };
    const window = dailyWindow(now, last);
    if (!(await deps.store.reserve(window))) return { status: "busy" as const };
    record = {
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
  } else if (record.status === "failed") {
    if (
      !(await deps.store.update(record.window_end, "failed", {
        status: "preparing",
        error: null,
      }))
    )
      return { status: "busy" as const };
    record = { ...record, status: "preparing", error: null };
  }
  const end = record.window_end;
  if (record.status === "preparing") {
    let stageError =
      "Could not verify the Telegram destination. Check Telegram settings in Atlas.";
    try {
      const target = await deps.getTarget();
      stageError =
        "Could not prepare the school report. Check the inbox connections and try a report preview in Email settings.";
      const report = await deps.prepare({
        start: new Date(record.window_start),
        end: new Date(end),
      });
      const { digest, commands } = splitTelegramSchoolDigest(report, now);
      const chunks = [...reportChunks(digest), ...commands];
      if (!chunks.length) {
        throw new SchoolMailError(
          "The prepared school report had no content to send.",
        );
      }
      stageError = "Could not save the prepared school report.";
      if (
        !(await deps.store.update(end, "preparing", {
          status: "ready",
          report,
          chunks,
          target,
        }))
      )
        return { status: "busy" as const };
      record = { ...record, status: "ready", report, chunks, target };
    } catch (error) {
      await deps.store.update(end, "preparing", {
        status: "failed",
        error: error instanceof SchoolMailError ? error.message : stageError,
      });
      return { status: "failed" as const };
    }
  }
  if (!record.target || record.target !== (await deps.getTarget()))
    return {
      status: "blocked" as const,
      reason:
        "Telegram destination changed; review this report before sending.",
    };
  if (!(await deps.store.update(end, "ready", { status: "sending" })))
    return { status: "busy" as const };
  const digestParts = record.chunks.filter(
    (chunk) => !isTelegramSchoolReminderCommand(chunk),
  ).length;
  try {
    for (let part = record.sent_parts; part < record.chunks.length; part++) {
      if (deps.shouldPause?.()) {
        if (
          !(await deps.store.update(
            end,
            "sending",
            {
              status: "ready",
              error:
                "Delivery paused at the runtime limit; a later run will resume confirmed progress.",
            },
            part,
          ))
        )
          throw new Error("Delivery pause not saved");
        return { status: "paused" as const, parts: part };
      }
      const chunk = record.chunks[part];
      const id = await deps.send(
        record.target,
        isTelegramSchoolReminderCommand(chunk)
          ? ""
          : digestParts === 1
            ? "School mails"
            : `School mails (${part + 1}/${digestParts})`,
        chunk,
      );
      record.delivery_ids.push(id);
      if (
        !(await deps.store.update(
          end,
          "sending",
          { sent_parts: part + 1, delivery_ids: [...record.delivery_ids] },
          part,
        ))
      )
        throw new Error("Delivery progress not saved");
    }
    if (
      !(await deps.store.update(end, "sending", {
        status: "sent",
        error: null,
      }))
    )
      throw new Error("Delivery confirmation not saved");
    return { status: "sent" as const, parts: record.chunks.length };
  } catch {
    await deps.store.update(end, "sending", {
      status: "uncertain",
      error: "Delivery outcome uncertain. Check Telegram before any resend.",
    });
    return { status: "uncertain" as const };
  }
}
