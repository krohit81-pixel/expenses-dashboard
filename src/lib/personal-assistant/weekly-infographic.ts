import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env/public";
import { serverEnv } from "@/lib/env/server";
import { OWNER_USER_ID } from "@/lib/owner";

// Delivery only within the evening window or a short overnight grace period.
// The generation automation supplies a private JPEG and Monday's date.
function deliveryWeek(now: Date): string | null {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  const hour = ist.getUTCHours();
  if (day === 0 && hour >= 17) ist.setUTCDate(ist.getUTCDate() + 1);
  else if (!(day === 1 && hour < 3)) return null;
  return ist.toISOString().slice(0, 10);
}

export async function deliverWeeklyInfographic(now = new Date()) {
  const week = deliveryWeek(now);
  const token = serverEnv.TELEGRAM_BOT_TOKEN;
  if (!week || !token) return { status: "not_due" };
  const db = createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, serverEnv.SUPABASE_SERVICE_ROLE_KEY, {
    db: { schema: "finance" },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  // Use the verified Atlas Reminder group, not an externally supplied target.
  const channel = await db.from("notification_channels").select("config")
    .eq("user_id", OWNER_USER_ID).eq("channel_type", "telegram")
    .eq("is_enabled", true).not("verified_at", "is", null).maybeSingle();
  if (channel.error) throw channel.error;
  const chatId = String(channel.data?.config?.chat_id ?? "");
  if (!/^-\d+$/.test(chatId)) return { status: "unavailable" };

  // Atomic claim, so concurrent minute-level cron invocations cannot send twice.
  const claim = await db.from("weekly_infographic_deliveries")
    .update({ status: "sending", claimed_at: now.toISOString() })
    .eq("user_id", OWNER_USER_ID).eq("week_start", week).eq("status", "pending")
    .select("image_base64,caption").maybeSingle();
  if (claim.error) throw claim.error;
  if (!claim.data) return { status: "no_pending" };

  let status: "sent" | "failed" | "uncertain" = "uncertain";
  let providerMessageId: string | null = null;
  try {
    const jpeg = Buffer.from(claim.data.image_base64, "base64");
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) {
      status = "failed";
    } else {
      const form = new FormData();
      form.set("chat_id", chatId);
      form.set("photo", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "atlas-week-ahead.jpg");
      form.set("caption", claim.data.caption);
      const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST", body: form, signal: AbortSignal.timeout(12_000),
      });
      if (response.ok) {
        const result = await response.json() as { ok?: boolean; result?: { message_id?: number } };
        if (result.ok && result.result?.message_id) {
          status = "sent";
          providerMessageId = String(result.result.message_id);
        }
      } else if (response.status >= 400 && response.status < 500) {
        status = "failed";
      }
    }
  } catch {
    // A timeout may occur after Telegram accepted the photo. Do not resend.
  }
  const saved = await db.from("weekly_infographic_deliveries")
    .update({ status, finished_at: new Date().toISOString(), provider_message_id: providerMessageId })
    .eq("user_id", OWNER_USER_ID).eq("week_start", week).eq("status", "sending");
  if (saved.error) throw saved.error;
  return { status };
}
