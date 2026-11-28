import type { ReportWindow } from "./report";
/** Calendar date in India, independent of the daily 4am report boundary. */
export function schoolDateWindow(day: string, now = new Date()): ReportWindow {
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.valueOf() + 86400000);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(start.valueOf()) ||
    new Date(start.valueOf() + 19800000).toISOString().slice(0, 10) !== day ||
    start.valueOf() < now.valueOf() - 31 * 86400000 ||
    start > now
  )
    throw new Error("Choose a valid date within the last 30 days.");
  return { start, end };
}
