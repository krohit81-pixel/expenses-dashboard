import { z } from "zod";
import { CARD_STATEMENT_LABELS } from "@/features/imports/cards";
import { indiaDay } from "./intent";

export const atlasTools = [
  "cards",
  "spending",
  "card-spending",
  "obligations",
  "assets",
  "liabilities",
  "calendar",
  "school",
  "activities",
  "net-worth",
  "accounts",
  "rewards",
  "categories",
  "merchants",
] as const;

export const atlasQuery = z
  .object({
    tool: z.enum(atlasTools),
    from: z.iso.date(),
    through: z.iso.date(),
    keyword: z.string().trim().min(2).max(70).nullish(),
    person: z.string().trim().min(2).max(40).nullish(),
    mode: z
      .enum(["total", "status", "upcoming", "list", "reminders"])
      .nullish(),
  })
  .refine(
    ({ from, through }) =>
      through >= from &&
      Date.parse(through) - Date.parse(from) < 366 * 86400000,
  );

export type AtlasQuery = z.infer<typeof atlasQuery>;
export const atlasRef = z.object({
  kind: z.literal("atlas"),
  query: atlasQuery,
  key: z.string().max(160),
  label: z.string().max(160),
});
export type AtlasRef = z.infer<typeof atlasRef>;

export const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);

const cardProducts = Object.values(CARD_STATEMENT_LABELS).flatMap((label) => {
  const [, ...names] = label.toLowerCase().split(" ");
  return names.join(" ").split(" / ");
});

function latestCardDueKeyword(text: string) {
  // A named card and a direct due question are enough to query the latest
  // Atlas statement. Date windows, email requests and payment commands
  // still need their normal intent handling.
  if (
    !/^(?:how much|what(?:'s| is)|when(?:'s| is)|show(?: me)?)\b/.test(text) ||
    !/\b(?:due|(?:have|need) to pay)\b/.test(text) ||
    /\b(?:email|inbox|gmail|yahoo|calendar|school|reminders?|spend(?:ing)?|paid|last month|next|within|before|after|between|historical|and also)\b/.test(
      text,
    )
  )
    return;
  const words = " " + text.replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const matches = cardProducts.filter((name) => words.includes(` ${name} `));
  if (matches.length === 1) return matches[0];
}

// Only take the fast path for complete, unambiguous requests.
export function simpleAtlasQuery(
  request: string,
  now: Date,
): AtlasQuery | undefined {
  const today = indiaDay(now);
  const text = request
    .trim()
    .toLowerCase()
    .replace(/[?.!]$/, "")
    .trim();
  const card = latestCardDueKeyword(text);
  if (card)
    return {
      tool: "cards",
      keyword: card,
      from: today,
      through: today,
      mode: "status",
    };
  const calendar =
    /^(?:(?:what(?:'s| is) on|show(?: me)?) my )?calendar (today|tomorrow)$/.exec(
      text,
    );
  if (calendar) {
    const day = calendar[1] === "tomorrow" ? shiftDay(today, 1) : today;
    return { tool: "calendar", from: day, through: day };
  }
  if (/^(?:how much did i spend|(?:show )?my spending) this month$/.test(text))
    return {
      tool: "spending",
      from: today.slice(0, 7) + "-01",
      through: today,
      mode: "total",
    };
}

export const atlasPlan = z.object({
  kind: z.literal("atlas"),
  queries: z.array(atlasQuery).min(1).max(5),
  mail: z
    .object({
      from: z.iso.date(),
      through: z.iso.date(),
      sender: z.string().trim().min(2).max(80).nullish(),
    })
    .nullish(),
});

export const atlasPage = z.object({
  kind: z.literal("atlas-page"),
  queries: atlasPlan.shape.queries,
  after: z.string().max(190),
});

export const inboxPage = z.object({
  kind: z.literal("inbox-page"),
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  sender: z.string().trim().min(2).max(80).optional(),
  after: z.string().max(160),
  request: z.string().max(1000),
});
export type InboxPage = z.infer<typeof inboxPage>;
