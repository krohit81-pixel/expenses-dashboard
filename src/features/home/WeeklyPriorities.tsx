import { latestWeeklyPriorities } from "./weekly-priorities";

const weekLabel = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});

export async function WeeklyPriorities() {
  const week = await latestWeeklyPriorities().catch(() => null);
  if (!week) {
    return (
      <p className="p-3 text-sm text-ink-soft">
        Weekly priorities image unavailable.
      </p>
    );
  }

  const date = weekLabel.format(new Date(week));
  const imageUrl = `/api/home/weekly-priorities?week=${encodeURIComponent(week)}`;

  return (
    <a
      href={imageUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open full-size weekly priorities for the week of ${date}`}
      className="block overflow-hidden rounded-2xl border border-line bg-surface shadow-sm"
    >
      {/* The private endpoint requires the viewer’s browser session. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl}
        alt={`Weekly priorities infographic for the week of ${date}`}
        fetchPriority="high"
        decoding="async"
        className="block h-auto w-full"
      />
    </a>
  );
}
