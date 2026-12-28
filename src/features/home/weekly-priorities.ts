import "server-only";

import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";

export async function latestWeeklyPriorities() {
  const { data, error } = await createServiceClient()
    .from("weekly_infographic_deliveries")
    .select("week_start")
    .eq("user_id", OWNER_USER_ID)
    .eq("status", "sent")
    .order("week_start", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data?.week_start ?? null;
}

export async function weeklyPrioritiesImage(week: string) {
  const { data, error } = await createServiceClient()
    .from("weekly_infographic_deliveries")
    .select("image_base64")
    .eq("user_id", OWNER_USER_ID)
    .eq("status", "sent")
    .eq("week_start", week)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const jpeg = Buffer.from(data.image_base64, "base64");
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) {
    throw new Error("Invalid weekly priorities image");
  }
  return new Uint8Array(jpeg);
}
