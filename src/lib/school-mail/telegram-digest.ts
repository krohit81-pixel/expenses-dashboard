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

const month = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
const weekday = String.raw`(?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?),?\s+)?`;
const day = String.raw`(?:0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?`;
const year = String.raw`(?:[ ,]+(?:20\d{2}|['’]\d{2}))?`;
const span = String.raw`(?:\s*(?:[–—-]|\bto\b)\s*)`;
const dayMonth = String.raw`${day}\s+${month}\b${year}`;
const noticeDate = new RegExp(
  String.raw`\b${weekday}(?:(?:${dayMonth}${span}${dayMonth})|(?:${day}${span}${dayMonth})|${dayMonth}|(?:${month}\s+${day}\b${year}))`,
  "giu",
);

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function noticeHtml(notice: string) {
  const dates = [...notice.matchAll(noticeDate)];
  const date = dates[0];
  if (!date) return `• ${escapeHtml(notice)}`;

  const before = notice.slice(0, date.index);
  const after = notice.slice(date.index + date[0].length);
  const qualifier = before.match(
    /\b((?:is|are) (?:due|scheduled (?:for|from|on))|by|on|from)\s*$/i,
  );
  // Keep dates in context when a notice gives multiple dates or the
  // date is part of a time, condition, or other sentence that needs it.
  if (
    dates.length !== 1 ||
    !qualifier ||
    /^(?:\s*(?:,?\s+at\b|and\b|or\b|onwards\b|until\b)|\s*\/)/i.test(after)
  ) {
    let cursor = 0;
    const highlighted = dates.map((match) => {
      const part = escapeHtml(notice.slice(cursor, match.index));
      cursor = match.index + match[0].length;
      return `${part}<b>${escapeHtml(match[0])}</b>`;
    });
    return `• ${highlighted.join("")}${escapeHtml(notice.slice(cursor))}`;
  }

  const details =
    `${before.slice(0, qualifier.index).trimEnd()}${after}`.trim();
  if (!details || /^[.!?,:;]+$/.test(details))
    return `• <b>${escapeHtml(date[0])}</b>`;
  const label = /by|due/i.test(qualifier[1]) ? "Due " : "";
  return `• <b>${label}${escapeHtml(date[0])}</b> · ${escapeHtml(details)}`;
}

export function schoolDigestHtml(title: string, body: string) {
  const lines = body.trim().split("\n");
  const stamp = lines[0]?.match(/^School mails · (.+)$/u)?.[1];
  const part = title.match(/\((\d+\/\d+)\)$/)?.[1];
  const header = stamp
    ? `${stamp} · School mails${part && part !== "1/1" ? ` (${part})` : ""}`
    : title;

  const formatted = (stamp ? lines.slice(1) : lines).map(
    (line, index, list) => {
      if (boldHeadings.has(line)) return `<b>${escapeHtml(line)}</b>`;
      if (/^(?:Period: |\d+ unique emails?\b)/u.test(line)) {
        return `<i>${escapeHtml(line)}</i>`;
      }
      if (!line.startsWith("• ")) return escapeHtml(line);
      return (
        (list[index - 1]?.startsWith("• ") ? "\n" : "") +
        noticeHtml(line.slice(2))
      );
    },
  );
  return [`<b>${escapeHtml(header)}</b>`, ...formatted].join("\n");
}
