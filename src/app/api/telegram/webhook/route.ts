import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { checkTelegramWebhookAuth } from "@/lib/telegram/webhook-auth";
import { extractReminderFromMessage } from "@/lib/telegram/parse-reminder";
import { getSendTarget } from "@/services/NotificationChannelService";
import { createCalendarEvent } from "@/services/CalendarEventService";
import { telegramProvider } from "@/lib/notifications/providers/telegram";
import { telegramMessageKind } from "@/lib/telegram/calendar-query";
import {
  isAssistantChat,
  isAssistantUser,
} from "@/lib/personal-assistant/access";
import { answerTelegramCalendarQuestion } from "@/services/TelegramCalendarService";

/**
 * v3.7.0 — the household's first inbound webhook. Telegram POSTs every
 * message in the linked group chat here; a message containing "remind"
 * (any form, anywhere, case-insensitive — real phrasing includes "can
 * you remind Rohana...", not just "remind me") gets parsed by
 * lib/telegram/parse-reminder.ts and, if a title and date come out of
 * it, turned into a real calendar_events row via the same
 * createCalendarEvent every other event-creation path already uses.
 * Always replies in the same chat, either confirming what got created
 * or asking for whatever's missing — the safety net for any parsing
 * imperfection, since the trigger word alone is broad.
 *
 * v4.3.0 — also accepts read-only calendar questions and /ask. The AI
 * extracts search fields; TelegramCalendarService reads existing calendar
 * services and formats actual dates without an AI-authored answer.
 *
 * Bypasses the access-gate cookie entirely (see middleware.ts's
 * PUBLIC_PATHS) — Telegram has no browser session to carry one. Auth
 * is checkTelegramWebhookAuth (a secret Telegram echoes back on every
 * call once registered via setWebhook), plus a second, independent
 * check below that the message's own chat id matches the household's
 * configured Telegram target — defense in depth so only the linked
 * group can ever trigger a write, even in principle.
 *
 * Every branch returns 200 — Telegram retries a non-2xx response,
 * which would risk double-creating an event or double-sending a reply
 * on any transient failure, so even the "something went wrong" path
 * below stays a 200 with a best-effort apology reply rather than a
 * 500.
 */

export const maxDuration = 90;

const updateSchema = z.object({
  message: z
    .object({
      chat: z.object({ id: z.number().int() }),
      from: z
        .object({
          first_name: z.string().max(100),
          id: z.number().int().positive().optional(),
          is_bot: z.boolean().optional(),
        })
        .optional(),
      message_id: z.number().int().positive().optional(),
      sender_chat: z.object({ id: z.number().int() }).optional(),
      text: z.string().max(4096).optional(),
      date: z.number().int().min(0).max(253402300799).optional(),
    })
    .optional(),
});

/**
 * "⏰ 1h before" / "⏰ 3d before" / "⏰ same day" — and, v3.7.2, "⏰
 * right at that time" for the 0-hour case a "remind me in N hours"
 * delay-from-now request produces (see parse-reminder.ts): the
 * reminder doesn't fire "0 hours before" anything, it fires AT the
 * computed instant, so the confirmation should say that plainly
 * rather than the technically-true-but-confusing "0h before".
 */
function reminderTimingLine(
  remindLeadDays: number,
  remindLeadHours: number | null,
): string {
  if (remindLeadHours === 0) return "⏰ right at that time";
  if (remindLeadHours !== null) return `⏰ ${remindLeadHours}h before`;
  return `⏰ ${remindLeadDays === 0 ? "same day" : `${remindLeadDays}d before`}`;
}

export async function POST(request: NextRequest) {
  const auth = checkTelegramWebhookAuth(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    // Malformed body — ack anyway so Telegram doesn't retry-storm it.
    return NextResponse.json({ ok: true });
  }

  const parsedUpdate = updateSchema.safeParse(body);
  if (!parsedUpdate.success) return NextResponse.json({ ok: true });
  const update = parsedUpdate.data;

  const text = update.message?.text;
  const chatId = update.message?.chat?.id;
  const senderFirstName = update.message?.from?.first_name ?? "Someone";
  // Falls back to "now" only if Telegram somehow omitted its own
  // timestamp — shouldn't happen in practice, per Telegram's Update
  // schema, but processing time is still a reasonable approximation
  // if it ever does.
  const messageSentAt =
    typeof update.message?.date === "number"
      ? new Date(update.message.date * 1000)
      : new Date();

  if (!text || chatId === undefined) {
    return NextResponse.json({ ok: true });
  }
  if (isAssistantChat(chatId)) {
    const from = update.message?.from;
    const messageId = update.message?.message_id;
    if (
      !update.message?.sender_chat &&
      isAssistantUser(from?.id, from?.is_bot) &&
      from?.id &&
      messageId
    ) {
      // Assistant updates always stop here. They never reach the calendar
      // intent parser, even if the message contains “remind me”.
      try {
        const { handlePersonalAssistant } =
          await import("@/lib/personal-assistant/assistant");
        await handlePersonalAssistant({
          chatId: String(chatId),
          userId: String(from.id),
          messageId,
          sentAt: messageSentAt,
          text,
        });
      } catch {
        console.error("Atlas assistant request failed");
      }
    }
    return NextResponse.json({ ok: true });
  }
  const kind = telegramMessageKind(text);
  if (kind === "ignore") return NextResponse.json({ ok: true });

  const configuredChatId = await getSendTarget("telegram");
  if (!configuredChatId || configuredChatId !== chatId.toString()) {
    return NextResponse.json({ ok: true }); // not the household's linked chat
  }

  const target = chatId.toString();

  try {
    if (kind === "query") {
      const answer = await answerTelegramCalendarQuestion(
        text,
        senderFirstName,
        messageSentAt,
      );
      if (answer !== null) {
        const sent = await telegramProvider.send(target, {
          title: "Atlas Calendar",
          body: answer,
        });
        if (!sent.ok)
          console.error("Telegram calendar answer could not be sent");
      }
      return NextResponse.json({ ok: true });
    }

    const result = await extractReminderFromMessage(
      text,
      senderFirstName,
      messageSentAt,
    );

    if (!result.ok) {
      const body =
        result.reason === "provider-error"
          ? "The reminder service is temporarily unavailable. Try again shortly."
          : result.reason === "invalid-schedule"
            ? "I couldn’t use that date or time. Send a valid future date and, if needed, a time such as 5:00 pm."
            : result.reason === "no-date"
              ? 'I caught the reminder but couldn\'t tell what date it\'s for — try something like "remind me tomorrow to..." or "remind me on the 12th to...".'
              : 'I couldn\'t tell what to remind you about from that message — try phrasing like "remind me tomorrow at 6pm to call the plumber".';
      await telegramProvider.send(target, {
        title: "Couldn't create that reminder",
        body,
      });
      return NextResponse.json({ ok: true });
    }

    const event = await createCalendarEvent({
      title: result.event.title,
      tag: result.event.tag,
      people: result.event.people,
      startDate: result.event.startDate,
      endDate: result.event.startDate,
      startTime: result.event.startTime,
      endTime: null,
      notes: result.event.notes,
      remindEnabled: true,
      remindLeadDays: result.event.remindLeadDays,
      remindLeadHours: result.event.remindLeadHours,
    });

    await telegramProvider.send(target, {
      title: "Reminder created",
      body: [
        `📅 ${event.title}`,
        `${event.startDate}${event.startTime ? ` at ${event.startTime}` : ""}`,
        event.people.length > 0 ? `👥 ${event.people.join(", ")}` : null,
        reminderTimingLine(event.remindLeadDays, event.remindLeadHours),
      ]
        .filter((line): line is string => Boolean(line))
        .join("\n"),
    });

    return NextResponse.json({ ok: true, eventId: event.id });
  } catch (error) {
    console.error(`Telegram webhook failed (${kind}):`, error);
    await telegramProvider
      .send(target, {
        title: "Something went wrong",
        body:
          kind === "query"
            ? "I couldn't load the Atlas calendar right now. Please try again shortly."
            : "I couldn't create that reminder — please try again or add it directly in Atlas.",
      })
      .catch(() => {
        // Best-effort — if even the apology fails to send, there's
        // nothing more useful to do than let this request return 200.
      });
    return NextResponse.json({ ok: true });
  }
}
