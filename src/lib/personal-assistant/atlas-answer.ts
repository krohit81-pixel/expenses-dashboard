import { readAtlas, type AtlasItem } from "./atlas-data";
import type { AtlasQuery, AtlasRef, atlasPage } from "./atlas-intent";
import type { z } from "zod";

const byPriority = { urgent: 0, action: 1, upcoming: 2, info: 3 };
const groups = ["Urgent", "Action required", "Upcoming", "Information"];
const order = (item: AtlasItem) => byPriority[item.attention ?? "info"];
const itemId = ({ query, item }: { query: AtlasQuery; item: AtlasItem }) =>
  `${query.tool}:${item.key}`;
const heading: Record<AtlasQuery["tool"], string> = {
  cards: "Card statements",
  spending: "Ledger spending",
  "card-spending": "Card spending",
  obligations: "Ledger obligations",
  assets: "Assets",
  liabilities: "Liabilities",
  calendar: "Calendar",
  school: "School Mails",
  activities: "Ahaana activities",
  "net-worth": "Net worth",
  accounts: "Accounts",
  rewards: "Card rewards",
  merchants: "Merchants",
  categories: "Categories",
};

export function mergeAtlasItems<
  T extends { query: AtlasQuery; item: AtlasItem },
>(items: T[]) {
  const merged: T[] = [];
  const notes = new Set<string>();
  for (const current of items) {
    const { item } = current;
    const related =
      item.identity && item.date
        ? merged.find(
            (other) =>
              other.item.identity === item.identity &&
              other.item.date === item.date &&
              other.item.attention === item.attention,
          )
        : undefined;
    if (!related) {
      merged.push(current);
      continue;
    }
    if (item.time && related.item.time && item.time !== related.item.time) {
      notes.add(
        `Different times are recorded for ${item.label} on ${item.date}.`,
      );
      merged.push(current);
    } else if (item.detail === related.item.detail) {
      const source = [...new Set([related.item.source, item.source])].join(
        " and ",
      );
      const part = merged.indexOf(related);
      merged[part] = { ...related, item: { ...related.item, source } };
    } else {
      merged.push(current);
    }
  }
  for (const { item } of merged) {
    if (!item.identity || !item.date || !item.source.startsWith("School Mails"))
      continue;
    const candidates = merged.filter(
      (entry) =>
        entry.item.identity === item.identity &&
        entry.item.date &&
        entry.item.source === "Atlas calendar",
    );
    if (candidates.length === 1 && candidates[0].item.date !== item.date)
      notes.add(
        `School Mails and your calendar show different dates for ${candidates[0].item.label}. Check the notice before acting.`,
      );
  }
  return { merged, notes: [...notes] };
}

export async function answerAtlas(
  queries: AtlasQuery[],
  now: Date,
  limit = 6,
  after?: string,
  web = false,
): Promise<{
  text: string;
  context: AtlasRef[];
  page?: z.infer<typeof atlasPage>;
  evidence: AtlasItem[];
}> {
  const responses = await Promise.allSettled(
    queries.map((query) => readAtlas(query, now)),
  );
  const notes: string[] = [];
  const all = responses.flatMap((response, index) => {
    const query = queries[index];
    if (response.status === "rejected") {
      notes.push(
        `${heading[query.tool]} unavailable or could not be retrieved in full.`,
      );
      return [];
    }
    if (!response.value.items.length)
      notes.push(`${heading[query.tool]} returned no matching records.`);
    notes.push(...response.value.notes);
    return response.value.items.map((item) => ({ query, item }));
  });
  const joined = mergeAtlasItems(all);
  notes.push(...joined.notes);
  const sorted = joined.merged.sort(
    (a, b) =>
      order(a.item) - order(b.item) ||
      (a.item.date ?? "").localeCompare(b.item.date ?? "") ||
      itemId(a).localeCompare(itemId(b)),
  );
  const anchor = after
    ? sorted.findIndex((item) => itemId(item) === after)
    : -1;
  if (after && anchor < 0)
    return {
      text: "Atlas results changed. Please run the review again from the beginning.",
      context: [],
      evidence: [],
    };
  const pageItems = sorted.slice(anchor + 1, anchor + 1 + limit);
  const left = sorted.length - anchor - 1 - pageItems.length;
  const page =
    left && pageItems.length
      ? {
          kind: "atlas-page" as const,
          queries,
          after: itemId(pageItems[pageItems.length - 1]),
        }
      : undefined;
  const lines: string[] = [];
  let last = -1;
  const context: AtlasRef[] = [];
  for (const { item, query } of pageItems) {
    const priority = order(item);
    if (priority !== last) lines.push(groups[priority]);
    last = priority;
    lines.push(
      `${context.length + 1}. ${item.label}\n${item.detail === item.label ? "" : item.detail + " · "}${item.source}`,
    );
    context.push({
      kind: "atlas",
      query,
      key: item.key,
      label: item.label.slice(0, 160),
    });
  }
  if (left > 0)
    lines.push(
      `${left} more Atlas records.${web ? "" : " Say “Continue Atlas” to see the next set."}`,
    );
  return {
    text: [...lines, ...new Set(notes)].join("\n"),
    context,
    page,
    evidence: pageItems.map(({ item }) => item),
  };
}
