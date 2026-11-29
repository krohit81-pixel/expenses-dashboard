"use client";

import { useState, useTransition } from "react";
import { RotateCw } from "lucide-react";
import { refreshPriorities } from "./actions";
import type { PriorityReport } from "./priorities";

const headings = new Set([
  "Atlas records",
  "Inbox review",
  "Urgent",
  "Action required",
  "Upcoming",
  "Information",
  "Important information",
]);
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
}: {
  initial: PriorityReport | null;
  unavailable: boolean;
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={refresh}
          disabled={pending || unavailable}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          <RotateCw
            size={16}
            className={pending ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          {pending ? "Reviewing…" : "Refresh priorities"}
        </button>
        {pending && (
          <span role="status" className="text-sm text-ink-soft">
            Checking Atlas and inboxes.
          </span>
        )}
      </div>
      {(error || unavailable) && (
        <p role="alert" className="text-sm text-negative">
          {error || "Saved priorities are temporarily unavailable."}
        </p>
      )}
      {report && (
        <article className="space-y-4 rounded-[20px] bg-surface p-5 shadow-sm sm:p-6">
          <header className="border-b border-line pb-4">
            <h3 className="font-display text-lg font-bold text-ink">
              {indiaDate.format(new Date(report.day_from))} –{" "}
              {indiaDate.format(new Date(report.day_through))}
            </h3>
            <p className="text-sm text-ink-faint">
              Last refreshed {indiaTime.format(new Date(report.generated_at))}{" "}
              IST
            </p>
          </header>
          <div className="space-y-2 break-words text-sm leading-relaxed text-ink">
            {report.report
              .split("\n")
              .filter(Boolean)
              .map((line, index) =>
                headings.has(line) ? (
                  <h4 key={index} className="pt-2 font-display font-bold">
                    {line}
                  </h4>
                ) : (
                  <p
                    key={index}
                    className={
                      /^\d+\./.test(line) ? "font-semibold" : undefined
                    }
                  >
                    {line}
                  </p>
                ),
              )}
          </div>
        </article>
      )}
    </div>
  );
}
