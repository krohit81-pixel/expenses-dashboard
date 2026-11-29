import { z } from "zod";

const localDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const intentSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("search"),
    from: localDay,
    through: localDay,
    sender: z.string().trim().min(2).max(80).nullish(),
  }),
  z.object({
    kind: z.enum(["detail", "attachment", "draft"]),
    email: z.number().int().min(1).max(6).nullish(),
    attachment: z.number().int().min(1).max(8).nullish(),
  }),
  z.object({ kind: z.literal("clarify") }),
]);
const DAY = 86_400_000;
const INDIA_OFFSET = 19_800_000;
export const indiaDay = (now: Date) =>
  new Date(+now + INDIA_OFFSET).toISOString().slice(0, 10);

export function schoolPriorityWindow(now: Date) {
  const time = new Date(+now + INDIA_OFFSET).toISOString().slice(11, 16);
  return time >= "03:30" && time < "04:30";
}

export function inboxRange(from: string, through: string, now: Date) {
  const parse = (d: string) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d
      ? t
      : NaN;
  };
  const a = parse(from);
  const b = parse(through);
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    b < a ||
    b - a >= 31 * DAY ||
    through > indiaDay(now)
  )
    return;
  return {
    start: new Date(a - INDIA_OFFSET),
    end: new Date(Math.min(+now, b + DAY - INDIA_OFFSET)),
  };
}
