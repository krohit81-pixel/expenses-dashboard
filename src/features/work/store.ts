import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";
import {
  actionPatch,
  workResult,
  workTerms,
  type ActionPatch,
  type WorkKind,
} from "./model";

export async function readWork(
  kind: WorkKind,
  options: {
    terms?: string[];
    limit?: number;
    offset?: number;
    status?: string;
    priority?: number;
  } = {},
) {
  const { data, error } = await createServiceClient().rpc("atlas_work_read", {
    p_user_id: OWNER_USER_ID,
    p_kind: kind,
    p_terms: options.terms ?? [],
    p_limit: options.limit ?? 20,
    p_offset: options.offset ?? 0,
    ...(options.status ? { p_status: options.status } : {}),
    ...(options.priority ? { p_priority: options.priority } : {}),
  });
  if (error) throw new Error("Work knowledge is unavailable");
  return workResult.parse(data);
}

export async function updateWorkAction(input: {
  key?: string;
  expected?: string;
  patch: ActionPatch;
  source: "atlas" | "telegram";
}) {
  const { data, error } = await createServiceClient().rpc(
    "atlas_work_edit_action",
    {
      p_user_id: OWNER_USER_ID,
      p_record_key: input.key ?? "atlas-" + randomUUID(),
      p_expected: input.expected ?? null,
      p_patch: actionPatch.parse(input.patch),
      p_source: input.source,
    },
  );
  if (error) throw new Error("Action update unavailable");
  return z
    .discriminatedUnion("status", [
      z.object({ status: z.literal("conflict") }),
      z.object({
        status: z.literal("saved"),
        record_key: z.string(),
        title: z.string(),
      }),
    ])
    .parse(data);
}

export async function matchingActions(target: string) {
  const terms = workTerms(target);
  if (!terms.length) return { records: [], total: 0 };
  return readWork("actions", { terms, limit: 6 });
}
