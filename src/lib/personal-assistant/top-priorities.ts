import { readWork } from "@/features/work/store";
import { sectionsFor } from "@/features/work/model";
import { readAtlas, type AtlasItem } from "./atlas-data";
import { shiftDay, type AtlasQuery } from "./atlas-intent";
import { indiaDay } from "./intent";

export function topPriorityLimit(text: string) {
  const question = text.trim().replace(/[.!?]+$/, "");
  if (
    /^what (?:should|do) i (?:need to )?(?:prioriti[sz]e|focus on|take care of) today$/i.test(
      question,
    )
  )
    return 3;
  const match =
    /^(?:(?:what(?: is| are|'s)|show me|give me|tell me|list)\s+)?(?:(?:my|the)\s+)?(?:top(?:\s+(\d+|one|two|three|four|five|six))?\s+)?priorities(?:\s+(?:(?:for|on)\s+)?today)?$/i.exec(
      question,
    );
  if (!match) return null;
  const words = ["one", "two", "three", "four", "five", "six"];
  const count = Number(match[1]) || words.indexOf(match[1]?.toLowerCase()) + 1;
  return match[1] ? Math.min(6, Math.max(1, count)) : 3;
}

type Source = "cards" | "school" | "calendar" | "work";
const ownerCalendarNames = new Set(["rohit", "rohit kohli"]);
type Priority = {
  source: Source;
  title: string;
  detail: string;
  date?: string;
  time?: string | null;
  identity?: string;
  rank: number;
};

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(day));

const brief = (text: string, length: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length
    ? `${line.slice(0, length - 1).trimEnd()}…`
    : line;
};

function atlasPriority(
  source: Exclude<Source, "work">,
  item: AtlasItem,
  today: string,
  through: string,
): Priority[] {
  if (!item.date || item.date > through) return [];
  if (source !== "calendar" && item.date < today) return [];
  if (
    source === "calendar" &&
    !item.calendarPeople?.some((name) =>
      ownerCalendarNames.has(name.trim().toLowerCase().replace(/\s+/g, " ")),
    )
  )
    return [];
  if (
    source === "school" &&
    !["action", "upcoming"].includes(item.attention ?? "")
  )
    return [];
  const urgent =
    item.date === today &&
    (source === "cards" || item.attention === "action" || Boolean(item.time));
  return [
    {
      source,
      title:
        source === "school" ? brief(item.detail, 190) : brief(item.label, 120),
      detail:
        source === "cards"
          ? [
              `Statement due ${dayLabel(item.date)}`,
              item.statementAmount,
              "Atlas Cards",
            ]
              .filter(Boolean)
              .join(" · ")
          : source === "school"
            ? item.source
            : `${brief(item.detail, 95)} · ${item.source}`,
      date: item.date < today ? today : item.date,
      time: item.time,
      identity: item.identity,
      rank: urgent
        ? 0
        : source === "cards" ||
            (source === "school" && item.attention === "action")
          ? 1
          : 2,
    },
  ];
}

export async function answerTopPriorities(limit: number, now: Date) {
  const today = indiaDay(now);
  const through = shiftDay(today, 4);
  const sources = ["cards", "school", "calendar"] as const;
  const queries: AtlasQuery[] = sources.map((tool) => ({
    tool,
    from: today,
    through: tool === "calendar" ? today : through,
    mode: tool === "calendar" ? "list" : "upcoming",
  }));
  const [cards, school, calendar, work] = await Promise.allSettled([
    readAtlas(queries[0], now),
    readAtlas(queries[1], now),
    readAtlas(queries[2], now),
    readWork("actions", { limit: 60 }),
  ]);
  const unavailable: string[] = [];
  const priorities = [cards, school, calendar].flatMap((result, index) => {
    const source = sources[index];
    if (result.status === "rejected") {
      unavailable.push(["Atlas Cards", "School Mails", "Calendar"][index]);
      return [];
    }
    if (
      source === "calendar" &&
      result.value.notes.some((note) => note.endsWith(" unavailable."))
    )
      unavailable.push("part of Calendar");
    return result.value.items.flatMap((item) =>
      atlasPriority(source, item, today, queries[index].through),
    );
  });

  if (work.status === "rejected") {
    unavailable.push("Mizuho");
  } else {
    if (work.value.total > work.value.records.length)
      unavailable.push("older Mizuho actions");
    const sections = sectionsFor(now, work.value.records);
    const confirmed = [
      ...sections.Today,
      ...sections["This week"],
      ...sections.Outstanding,
    ].filter((record) => !record.due_date || record.due_date <= through);
    const review = sections["Needs confirmation"].filter(
      (record) =>
        record.as_of >= shiftDay(today, -7) &&
        record.as_of <= today &&
        ((record.priority ?? 6) <= 2 ||
          Boolean(
            record.due_date &&
            record.due_date <= through &&
            record.due_date >= today,
          )),
    );
    const workActions = confirmed.length ? confirmed : review.slice(0, 1);
    for (const record of workActions) {
      const isReview = !confirmed.length;
      const date = record.due_date ?? undefined;
      priorities.push({
        source: "work",
        title: brief(record.title, 125),
        detail: isReview
          ? `Mizuho · Needs confirmation · ${dayLabel(record.as_of)} update`
          : ["Mizuho", date && `Due ${dayLabel(date)}`]
              .filter(Boolean)
              .join(" · "),
        date: isReview ? undefined : date,
        rank: isReview ? 2 : date && date <= today ? 0 : 1,
      });
    }
  }

  priorities.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
      (a.time ?? "").localeCompare(b.time ?? ""),
  );
  const distinct: Priority[] = [];
  for (const item of priorities) {
    if (
      item.identity &&
      distinct.some(
        (other) =>
          other.identity === item.identity &&
          other.date === item.date &&
          (!other.time || !item.time || other.time === item.time),
      )
    )
      continue;
    distinct.push(item);
  }
  const selected = new Set<Priority>();
  for (const item of distinct) {
    if (
      item.rank === 0 &&
      ![...selected].some((prior) => prior.source === item.source)
    )
      selected.add(item);
    if (selected.size === limit) break;
  }
  // Leave room for a card bill and a work action when today's deadlines allow.
  for (const source of ["cards", "work", "school", "calendar"] as const) {
    if (selected.size === limit) break;
    if ([...selected].some((item) => item.source === source)) continue;
    const best = distinct.find((item) => item.source === source);
    if (best) selected.add(best);
  }
  for (const item of distinct) {
    if (selected.size === limit) break;
    selected.add(item);
  }
  const lines = distinct
    .filter((item) => selected.has(item))
    .map((item, index) => `${index + 1}. ${item.title}\n${item.detail}`);
  if (!lines.length)
    lines.push("Nothing to prioritise from the sources I could check.");
  if (unavailable.length)
    lines.push(`Couldn’t check ${unavailable.join(", ")}.`);
  return [`Today’s priorities · ${dayLabel(today)}`, ...lines].join("\n\n");
}
