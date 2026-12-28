import { Maximize2 } from "lucide-react";
import { latestWeeklyPriorities } from "./weekly-priorities";

const weekLabel = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

export async function WeeklyPriorities() {
  const week = await latestWeeklyPriorities().catch(() => null);
  if (!week) return null;
  const date = weekLabel.format(new Date(week));
  const imageUrl = `/api/home/weekly-priorities?week=${encodeURIComponent(week)}`;

  return (
    <section
      aria-labelledby="weekly-priorities-heading"
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div>
          <h3
            id="weekly-priorities-heading"
            className="font-display text-lg font-bold text-ink"
          >
            The week ahead
          </h3>
          <p className="mt-0.5 text-sm text-ink-soft">Week of {date}</p>
        </div>
        <a
          href={imageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-accent hover:bg-accent-soft"
        >
          <Maximize2 size={15} aria-hidden="true" />
          Full size
        </a>
      </div>
      {/* The private endpoint requires the viewer’s browser session. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={`Weekly priorities infographic for the week of ${date}`}
        loading="lazy"
        decoding="async"
        className="block h-auto w-full border-t border-line"
      />
    </section>
  );
}
