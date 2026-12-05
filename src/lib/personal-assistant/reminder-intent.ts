import { shiftDay } from "./atlas-intent";
import { indiaDay } from "./intent";

const date = String.raw`(today|tomorrow|\d{4}-\d{2}-\d{2})`;
const time = String.raw`(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?`;
const dayPart = String.raw`(?:\s+(morning|afternoon|evening|night))?`;
const task = String.raw`\s+to\s+(.+)$`;
const timeFirst = new RegExp(
  String.raw`^at\s+${time}\s+(?:on\s+)?${date}${dayPart}${task}`,
  "i",
);
const dateFirst = new RegExp(
  String.raw`^(?:on\s+)?${date}${dayPart}\s+at\s+${time}${task}`,
  "i",
);

type ReminderIntent = { dueAt: Date; message: string } | { error: string };

export function parseAssistantReminder(
  text: string,
  sentAt: Date,
  now: Date,
): ReminderIntent | null {
  const command =
    /^(?:(?:please|can you|could you)\s+)?(?:send me (?:a )?(?:telegram )?message|remind me|ping me)\b\s*/i.exec(
      text,
    );
  if (!command) return null;
  const rest = text.slice(command[0].length);
  const first = timeFirst.exec(rest);
  const second = dateFirst.exec(rest);
  const invalid = {
    error:
      "Use a date and time, for example “Remind me tomorrow at 4:40 a.m. to collect the glasses.”",
  };
  if (!first && !second) return invalid;
  const [day, part, hourText, minutes, meridiem, message] = first
    ? [first[4], first[5], first[1], first[2], first[3], first[6]]
    : second!.slice(1);
  const partName = part?.toLowerCase();
  const period = meridiem?.[0].toLowerCase();
  let hour = Number(hourText);
  if (period) {
    if (hour < 1 || hour > 12) return invalid;
    hour = (hour % 12) + (period === "p" ? 12 : 0);
  } else if (hourText.length !== 2 || !minutes || hour > 23) {
    return invalid;
  }
  if (
    (partName === "morning" && hour >= 12) ||
    ((partName === "afternoon" || partName === "evening") && hour < 12)
  )
    return invalid;
  const today = indiaDay(sentAt);
  const requestedDay = day.toLowerCase();
  const localDate =
    requestedDay === "today"
      ? today
      : requestedDay === "tomorrow"
        ? shiftDay(today, 1)
        : day;
  const dueAt = new Date(
    `${localDate}T${String(hour).padStart(2, "0")}:${minutes ?? "00"}:00+05:30`,
  );
  if (!Number.isFinite(+dueAt) || indiaDay(dueAt) !== localDate) return invalid;
  if (+dueAt <= +now)
    return {
      error:
        "That time has already passed in India. Please give a future date and time.",
    };
  if (message.trim().length > 400)
    return { error: "Please keep the reminder text within 400 characters." };
  return { dueAt, message: message.trim() };
}
