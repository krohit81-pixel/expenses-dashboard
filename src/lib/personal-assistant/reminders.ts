import "server-only";

import { serverEnv } from "@/lib/env/server";
import { telegramProvider } from "@/lib/notifications/providers/telegram";
import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";
import { isAssistantChat, isAssistantUser } from "./access";
import { redactMailText } from "./privacy";

const indiaTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "full",
  timeStyle: "short",
});

export async function scheduleAssistantReminder(
  input: {
    chatId: string;
    userId: string;
    messageId: number;
  },
  reminder: { dueAt: Date; message: string },
) {
  const unavailable = "Telegram reminder scheduling is unavailable right now.";
  if (
    !serverEnv.PA_REMINDER_DISPATCH_SECRET ||
    !telegramProvider.isConfigured()
  )
    return unavailable;
  const message = redactMailText(reminder.message).trim();
  if (!message || /\[[^\]\n]*withheld\]/i.test(message))
    return "Please leave passwords, codes and other sensitive details out of reminder messages.";
  const { data, error } = await createServiceClient().rpc(
    "enqueue_pa_reminder",
    {
      p_user_id: OWNER_USER_ID,
      p_chat_id: input.chatId,
      p_telegram_user_id: input.userId,
      p_message_id: input.messageId,
      p_message: message,
      p_due_at: reminder.dueAt.toISOString(),
    },
  );
  if (error) return unavailable;
  if (data === "duplicate") return null;
  if (data === "past")
    return "That time has already passed in India. Please give a future date and time.";
  if (data === "limit")
    return "There are already 30 reminders waiting to be sent. Please try again after one is delivered.";
  if (data !== "scheduled") return unavailable;
  return `I’ll remind you here on ${indiaTime.format(reminder.dueAt)} IST.\n${message}`;
}

export async function deliverAssistantReminders() {
  const chatId = serverEnv.PERSONAL_ASSISTANT_CHAT_ID;
  const userId = serverEnv.PERSONAL_ASSISTANT_USER_ID;
  if (
    !chatId ||
    !userId ||
    !isAssistantChat(Number(chatId)) ||
    !isAssistantUser(Number(userId), false) ||
    !telegramProvider.isConfigured()
  )
    return null;

  const db = createServiceClient();
  const counts = { sent: 0, failed: 0, uncertain: 0 };
  const cutoff = Date.now() + 25_000;
  for (let processed = 0; processed < 10 && Date.now() < cutoff; processed++) {
    const { data, error } = await db.rpc("claim_pa_reminder", {
      p_user_id: OWNER_USER_ID,
      p_chat_id: chatId,
      p_telegram_user_id: userId,
    });
    if (error) throw error;
    const reminder = data?.[0];
    if (!reminder) break;

    let status: keyof typeof counts = "uncertain";
    let providerId: string | null = null;
    try {
      const sent = await telegramProvider.send(chatId, {
        title: "Atlas Reminder",
        body: reminder.message,
      });
      if (sent.ok && sent.providerMessageId) {
        status = "sent";
        providerId = sent.providerMessageId;
      } else if (
        !sent.ok &&
        /^Telegram API returned 4\d\d:/.test(sent.error ?? "")
      ) {
        status = "failed";
      }
    } catch {
      // If Telegram accepted the message before the connection dropped, retrying would duplicate it.
    }
    const { error: saveError } = await db
      .from("personal_assistant_reminders")
      .update({
        status,
        finished_at: new Date().toISOString(),
        provider_message_id: providerId,
      })
      .eq("id", reminder.id)
      .eq("user_id", OWNER_USER_ID)
      .eq("chat_id", chatId)
      .eq("telegram_user_id", userId)
      .eq("status", "sending");
    if (saveError) throw saveError;
    counts[status]++;
  }
  return counts;
}
