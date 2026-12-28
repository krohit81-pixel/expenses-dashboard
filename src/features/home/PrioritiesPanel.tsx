"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Info,
  RotateCw,
} from "lucide-react";
import { ReportEmphasis } from "./ReportBody";
import { refreshPriorities } from "./actions";
import { priorityBrief } from "./priority-report-text";
import type { PriorityReport } from "./priorities";

const indiaDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const indiaTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

export function PrioritiesPanel({
  initial,
  unavailable,
  weekly,
}: {
  initial: PriorityReport | null;
  unavailable: boolean;
  weekly?: ReactNode;
}) {
  const [report, setReport] = useState(initial);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function refresh() {
    setError("");
    start(async () => {
      try {
        const next = await refreshPriorities();
        if (next.report) setReport(next.report);
        if (next.error) setError(next.error);
      } catch {
        setError("The refresh was interrupted. Try again later.");
      }
    });
  }

  const brief = report ? priorityBrief(report.report) : null;
  const icons = {
    Urgent: AlertCircle,
    "Action required": CheckCircle2,
    Upcoming: CalendarDays,
    Information: Info,
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-2">
        <div>
          <h2 className="font-display text-[1.65rem] font-extrabold leading-tight tracking-tight text-ink sm:text-3xl">
            My Priorities
          </h2>
          <p className="mt-1 text-sm font-medium text-ink-soft">
            {report
              ? indiaDate.formatRange(
                  new Date(report.day_from),
                  new Date(report.day_through),
                )
              : "Next 5 days"}
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={pending || unavailable}
          aria-label={pending ? "Reviewing priorities" : "Refresh priorities"}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-ink shadow-sm hover:bg-accent-soft disabled:opacity-60"
        >
          <RotateCw
            size={15}
            className={
              pending ? "animate-spin motion-reduce:animate-none" : undefined
            }
            aria-hidden="true"
          />
          {pending ? "Reviewing…" : "Refresh"}
        </button>
      </header>
      {weekly}
      {pending && (
        <p role="status" className="sr-only">
          Checking Atlas and inboxes.
        </p>
      )}
      {(error || unavailable) && (
        <p
          role="alert"
          className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-negative"
        >
          {error || "Saved priorities are temporarily unavailable."}
        </p>
      )}
      {brief && report && (
        <>
          {!brief.groups.length && (
            <p className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft">
              The review found no items to highlight.
            </p>
          )}
          {brief.groups.map(({ key, title, entries }) => {
            const Icon = icons[key];
            return (
              <section
                key={key}
                aria-label={title}
                className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm"
              >
                <h3 className="flex items-center gap-2 border-b border-line px-4 py-3 font-display text-[0.95rem] font-bold text-ink sm:px-5">
                  <Icon
                    size={17}
                    aria-hidden="true"
                    className={
                      key === "Urgent" ? "text-negative" : "text-accent"
                    }
                  />
                  {title}
                </h3>
                <ul className="divide-y divide-line">
                  {entries.map((entry, index) => (
                    <li
                      key={index}
                      className="space-y-1 break-words px-4 py-3.5 sm:px-5"
                    >
                      <h4 className="font-semibold leading-snug text-ink">
                        {entry.title}
                      </h4>
                      {entry.description && (
                        <p className="text-sm leading-relaxed text-ink-soft">
                          <ReportEmphasis text={entry.description} />
                        </p>
                      )}
                      {entry.source && (
                        <p className="text-xs text-ink-faint">
                          {entry.source.split(" · ")[0]}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <details className="group rounded-2xl border border-line bg-surface">
            <summary className="flex min-h-11 cursor-pointer select-none list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-ink-soft [&::-webkit-details-marker]:hidden">
              Review details
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 group-open:rotate-180"
              />
            </summary>
            <div className="space-y-3 border-t border-line px-4 py-3 text-sm leading-relaxed text-ink-soft">
              <p>
                Last refreshed {indiaTime.format(new Date(report.generated_at))}{" "}
                IST
              </p>
              {(["Atlas records", "Inbox review"] as const).map((source) => {
                const notes = brief.coverage.filter(
                  (note) => note.source === source,
                );
                if (!notes.length) return null;
                return (
                  <div key={source}>
                    <h3 className="mb-1 font-semibold text-ink">{source}</h3>
                    <ul className="list-disc space-y-1 pl-5">
                      {notes.map((note, index) => (
                        <li key={index}>{note.text}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
