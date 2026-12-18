import "server-only";

import { serverEnv } from "@/lib/env/server";
import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";
import { telegramProvider } from "@/lib/notifications/providers/telegram";
import { redactMailText } from "@/lib/personal-assistant/privacy";
import { readWork } from "./store";
import { sectionsFor, weekBounds, type WorkRecord } from "./model";

const dayLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
});
const updateLabel = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
const formatDay = (day: string) => dayLabel.format(new Date(day));
const digestItem = (entry: WorkRecord) => {
  const clean = redactMailText(entry.title.replace(/\s+/g, " ").trim());
  const chars = Array.from(clean);
  const title = chars.length > 78 ? chars.slice(0, 77).join("") + "…" : clean;
  return `• ${entry.priority ? `P${entry.priority} · ` : ""}${title}${entry.due_date ? ` · ${formatDay(entry.due_date)}` : ""}`;
};

export async function buildDailyWorkDigest(now: Date) {
  const { today, sunday } = weekBounds(now);
  const dayStart = Date.parse(today + "T00:00:00+05:30");
  const dateKey = today.replaceAll("-", "");
  const [actions, initiatives, briefings] = await Promise.all([
    readWork("actions", { limit: 60 }),
    readWork("initiatives", { limit: 60 }),
    readWork("briefings", { terms: ["day", dateKey], limit: 6 }).catch(
      () => null,
    ),
  ]);
  // as_of can be the source discussion date. The day key identifies the
  // report date even when the notes came from yesterday's meetings.
  // A same-day save can complete before the nominal 4 a.m. refresh.
  const briefing = briefings?.records.find(
    (row) =>
      row.record_key === `day-${dateKey}` &&
      Date.parse(row.updated_at) >= dayStart &&
      Date.parse(row.updated_at) <= now.valueOf() &&
      row.summary.trim(),
  );
  const focus = briefing
    ? Array.from(
        redactMailText(
          briefing.summary.trim().replace(/^suggested focus\s*:\s*/i, ""),
        ),
      )
    : [];
  const focusText =
    focus.length > 950 ? focus.slice(0, 949).join("") + "…" : focus.join("");
  const groups = sectionsFor(now, actions.records);
  const milestones = initiatives.records
    .filter(
      (row) =>
        row.status === "outstanding" && row.due_date && row.due_date >= today,
    )
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const confirmed = [
    ...groups.Today,
    ...groups["This week"],
    ...groups.Outstanding,
  ];
  const sections = [
    {
      label: "Confirmed deadlines",
      items: confirmed.filter((row) => row.due_date),
      limit: 6,
    },
    {
      label: "Other outstanding",
      items: confirmed.filter((row) => !row.due_date),
      limit: 2,
    },
    { label: "Upcoming milestones", items: milestones, limit: 2 },
    {
      label: "Needs confirmation",
      items: groups["Needs confirmation"],
      limit: 2,
    },
    { label: "Import conflicts", items: groups["Import conflicts"], limit: 1 },
  ];
  const latest = [
    actions.last_updated,
    initiatives.last_updated,
    briefing?.updated_at,
  ]
    .flatMap((value) =>
      value && Number.isFinite(Date.parse(value)) ? [Date.parse(value)] : [],
    )
    .sort((a, b) => b - a)[0];
  const cut =
    actions.total > actions.records.length ||
    initiatives.total > initiatives.records.length ||
    sections.some(({ items, limit }) => items.length > limit) ||
    focus.length > 950;
  const dataUpdate =
    latest === undefined
      ? "No priority data update recorded."
      : `Latest priority data: ${updateLabel.format(latest)} IST.`;
  const stale = latest !== undefined && latest < dayStart;
  const body = [
    `${formatDay(today)} · week ends ${formatDay(sunday)}`,
    ...(focusText
      ? ["", "Suggested focus", focusText]
      : ["", "Today’s saved briefing is unavailable."]),
    ...sections.flatMap(({ label, items, limit }) =>
      items.length
        ? [
            "",
            items.length > limit ? `${label} (${items.length} total)` : label,
            ...items.slice(0, limit).map(digestItem),
          ]
        : [],
    ),
    ...(!focusText && sections.every(({ items }) => items.length === 0)
      ? ["", "No work priorities surfaced in this review."]
      : []),
    "",
    dataUpdate,
    ...(stale ? ["No priority data update recorded today (IST)."] : []),
    ...(cut ? ["See Mizuho Priorities in Atlas for the full list."] : []),
  ].join("\n");
  return { today, title: "Mizuho Priorities", body };
}

export async function runDailyWorkDigest(now = new Date()) {
  const target = serverEnv.PERSONAL_ASSISTANT_CHAT_ID;
  if (!target || !/^-\d+$/.test(target) || !telegramProvider.isConfigured())
    return { status: "unavailable" as const };
  const db = createServiceClient();
  const today = weekBounds(now).today;
  const existing = await db
    .from("work_daily_digest_deliveries")
    .select("status")
    .eq("user_id", OWNER_USER_ID)
    .eq("day_ist", today)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data)
    return {
      status: "already_claimed" as const,
      previous: existing.data.status,
    };
  const report = await buildDailyWorkDigest(now);
  const claim = await db
    .from("work_daily_digest_deliveries")
    .insert({ user_id: OWNER_USER_ID, day_ist: today });
  if (claim.error?.code === "23505")
    return { status: "already_claimed" as const };
  if (claim.error) throw claim.error;

  let status: "sent" | "failed" | "uncertain" = "uncertain";
  let providerMessageId: string | null = null;
  try {
    const result = await telegramProvider.send(target, {
      title: report.title,
      body: report.body,
    });
    if (result.ok && result.providerMessageId) {
      providerMessageId = result.providerMessageId;
      status = "sent";
    } else if (
      !result.ok &&
      /^Telegram API returned 4\d\d:/.test(result.error || "")
    ) {
      status = "failed";
    }
  } catch {
    // A transport error may occur after Telegram accepts a message.
    // Preserve the claim so a second invocation cannot duplicate it.
  }
  const done = await db
    .from("work_daily_digest_deliveries")
    .update({
      status,
      finished_at: new Date().toISOString(),
      provider_message_id: providerMessageId,
    })
    .eq("user_id", OWNER_USER_ID)
    .eq("day_ist", today)
    .eq("status", "sending");
  if (done.error) throw done.error;
  return { status };
}
