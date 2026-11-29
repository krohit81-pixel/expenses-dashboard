import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { OWNER_USER_ID } from "@/lib/owner";

export type PriorityReport = {
  generated_at: string;
  day_from: string;
  day_through: string;
  report: string;
};
export type RefreshState = { error?: string; report?: PriorityReport };

export async function savedPriorities() {
  return createServiceClient()
    .from("atlas_home_priorities")
    .select("generated_at,day_from,day_through,report")
    .eq("user_id", OWNER_USER_ID)
    .maybeSingle();
}
