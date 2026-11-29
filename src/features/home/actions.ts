"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { createServiceClient } from "@/lib/supabase/service";
import { serverEnv } from "@/lib/env/server";
import { OWNER_USER_ID } from "@/lib/owner";
import {
  generateFiveDayPriorities,
  isGeminiQuotaError,
} from "@/lib/personal-assistant/assistant";
import type { RefreshState } from "./priorities";

export async function refreshPriorities(): Promise<RefreshState> {
  if (!verifyAccessToken((await cookies()).get(ACCESS_COOKIE_NAME)?.value))
    return { error: "Sign in to refresh priorities." };
  const {
    PERSONAL_ASSISTANT_CHAT_ID: chat,
    PERSONAL_ASSISTANT_USER_ID: user,
    GEMINI_API_KEY: key,
  } = serverEnv;
  if (
    !chat ||
    !/^-\d+$/.test(chat) ||
    !user ||
    !/^[1-9]\d*$/.test(user) ||
    !key
  )
    return { error: "Atlas PA is unavailable." };
  const db = createServiceClient();
  const claim = await db.rpc("claim_atlas_home_priorities", {
    p_chat_id: chat,
    p_telegram_user_id: user,
  });
  const parsed = z
    .object({
      status: z.string(),
      lease: z.string().optional(),
      preferences: z.array(z.string().max(200)).max(6).optional(),
    })
    .safeParse(claim.data);
  if (claim.error || !parsed.success)
    return { error: "The priorities refresh is unavailable." };
  const { status, lease, preferences } = parsed.data;
  if (status !== "claimed" || !lease) {
    const messages: Record<string, string> = {
      school_window:
        "School Mails has priority between 3:30 and 4:30 a.m. IST.",
      quota_cooldown:
        "Atlas PA is cooling down after reaching its Gemini quota. Try again later.",
      busy: "Atlas PA is already working on another request.",
      limit: "Atlas PA has reached its daily request limit.",
    };
    return {
      error: messages[status] ?? "The priorities refresh is unavailable.",
    };
  }
  let quotaUntil: string | undefined;
  try {
    const generated = await generateFiveDayPriorities(
      key,
      preferences ?? [],
      new Date(),
    );
    const report = { ...generated, generated_at: new Date().toISOString() };
    const { error } = await db
      .from("atlas_home_priorities")
      .upsert({ user_id: OWNER_USER_ID, ...report });
    if (error) throw error;
    revalidatePath("/home");
    return { report };
  } catch (error) {
    if (isGeminiQuotaError(error))
      quotaUntil = new Date(Date.now() + 3600000).toISOString();
    return {
      error: quotaUntil
        ? "Atlas PA reached its Gemini quota. Try again in an hour."
        : "Atlas couldn’t finish the review. Try refreshing again later.",
    };
  } finally {
    await db
      .from("personal_assistant_state")
      .update({
        lease_until: new Date().toISOString(),
        ...(quotaUntil ? { quota_until: quotaUntil } : {}),
      })
      .eq("chat_id", chat)
      .eq("telegram_user_id", user)
      .eq("lease_until", lease);
  }
}
