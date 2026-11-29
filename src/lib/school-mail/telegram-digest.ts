import { explicitDates } from "./reminder-suggestions";

/** Keep the Telegram digest separate from the detailed report saved in Atlas. */
export function formatTelegramSchoolDigest(report: string): string {
  const appendix =
    /^(?:Details quoted from images|Needs manual review|Sources:)\s*$/m;
  const end = report.search(appendix);
  const summary = end < 0 ? report : report.slice(0, end);
  const caveat =
    /^(?:image (?:text|reading|content)(?: is)? (?:incomplete|partial|unreadable|unclear)|(?:the )?(?:image|lesson table|email body)(?: is| was)? (?:unavailable|unreadable|partly unreadable|incomplete)|check (?:the )?(?:image notes|original (?:email|notice|lesson table)|lesson table)|(?:the )?(?:date|time|date\/time) (?:is ambiguous|needs (?:checking|review))|(?:some )?(?:image|extracted) details (?:could not be read|were not fully supported))\b/i;
  return summary
    .trim()
    .split(/\n\s*\n/)
    .map((section) => {
      const lines = section.split("\n");
      const kept = lines.flatMap((line) => {
        if (
          /^• (?:Check original emails:|Reminder suggestions need date\/time review|More image details were extracted)/i.test(
            line,
          )
        )
          return [];
        if (/^To create one, send Atlas\b/.test(line)) return [];
        if (!line.startsWith("• "))
          return [
            line.replace(
              /^Suggested reminders — not created$/,
              "Suggested reminders",
            ),
          ];
        const bullet = line
          .slice(2)
          .replace(
            /\s*\[(?:Gmail|Yahoo)(?: \+ (?:Gmail|Yahoo))* #\d+(?: image \d+)?\]\s*$/i,
            "",
          )
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) => !caveat.test(sentence.trim()))
          .join(" ")
          .trim();
        return bullet ? [`• ${bullet}`] : [];
      });
      // A section whose only bullets were caveats has nothing to display.
      if (
        lines.some((line) => line.startsWith("• ")) &&
        !kept.some((line) => line.startsWith("• "))
      )
        return "";
      return kept.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

const FAMILY = "Rohit, Ahaana, and Aradhana";
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function isTelegramSchoolReminderCommand(text: string) {
  return (
    !text.includes("\n") &&
    (text.startsWith("Remind me about ") ||
      text.startsWith(`Remind ${FAMILY} `))
  );
}

/** Convert only validated suggestions from the reminder section of the report.
 * The PTM date is a deadline to check an unknown slot, not an appointment time. */
export function splitTelegramSchoolDigest(report: string, now: Date) {
  const formatted = formatTelegramSchoolDigest(report);
  const heading = "\n\nSuggested reminders\n";
  const start = formatted.indexOf(heading);
  if (start < 0) return { digest: formatted, commands: [] };
  const body = formatted.slice(start + heading.length);
  const end = body.indexOf("\n\n");
  const reminders = end < 0 ? body : body.slice(0, end);
  const remainder = end < 0 ? "" : body.slice(end);
  const localNow = new Date(now.valueOf() + 19_800_000).toISOString();
  const today = localNow.slice(0, 10);
  const commands = reminders.split("\n").flatMap((line) => {
    const slot = line.match(
      /^• Create reminder: Check Ahaana’s PTM slot before (.+) — choose a reminder time$/,
    );
    if (slot) {
      const day = singleDate(slot[1]);
      if (!day) return [];
      const check = new Date(
        new Date(`${day}T00:00:00Z`).valueOf() - 86_400_000,
      );
      if (check.toISOString().slice(0, 10) < today) return [];
      return [
        `Remind ${FAMILY} to check Ahaana’s PTM slot on ${dateLabel.format(check)}, with a same-day alert.`,
      ];
    }
    const item = line.match(
      /^• Create reminder: (.+) — (\d{1,2} [A-Za-z]{3,4} \d{4})(?:, (\d{2}:\d{2}) IST| — choose a reminder time)$/,
    );
    if (!item) return [];
    const [, title, date, time] = item;
    const day = singleDate(date);
    if (
      !day ||
      day < today ||
      (day === today && time && time < localNow.slice(11, 16))
    )
      return [];
    const people = /\b(?:PTM|parent[\s-]+teacher[\s-]+meeting)\b/i.test(title)
      ? FAMILY
      : "me";
    return [
      `Remind ${people} about ${title} on ${date}${time ? ` at ${time} IST` : ""}.`,
    ];
  });
  return {
    digest: (formatted.slice(0, start) + remainder).trim(),
    commands: [...new Set(commands)],
  };
}

function singleDate(text: string) {
  const dates = [...explicitDates(text.replace(/\bSept\b/i, "Sep"))];
  return dates.length === 1 ? dates[0] : undefined;
}

const boldHeadings = new Set([
  "Actions for parents",
  "Student action required",
  "Upcoming events",
  "School updates",
  "General notifications",
]);

export function schoolDigestHtml(title: string, body: string) {
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  const lines = body
    .split("\n")
    .map((line) =>
      boldHeadings.has(line) || /^School mails · /u.test(line)
        ? `<b>${escape(line)}</b>`
        : escape(line),
    );
  return [`<b>${escape(title)}</b>`, ...lines].join("\n");
}
