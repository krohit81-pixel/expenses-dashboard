"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { lockWork, unlockWork, workAccess } from "./access";
import { actionPatch, statuses } from "./model";
import { updateWorkAction } from "./store";

export async function enterWork(_state: string, form: FormData) {
  if (!(await unlockWork(String(form.get("password") ?? ""))))
    return "Work access could not be unlocked.";
  redirect("/home/work");
}
export async function leaveWork() {
  await lockWork();
  redirect("/home/work");
}

export async function saveWork(_state: string, form: FormData) {
  if (!(await workAccess()).work) return "Unlock Work to edit this action.";
  const record = z.object({
    key: z.string().min(1).max(200),
    expected: z.iso.datetime({ offset: true }),
  });
  const key = form.get("key");
  const existing = key
    ? record.safeParse({ key, expected: form.get("expected") })
    : null;
  if (existing && !existing.success)
    return "Open the current action and try again.";
  const status = String(form.get("status") ?? "");
  const patch = actionPatch.safeParse({
    ...(!key ? { title: String(form.get("title") ?? "") } : {}),
    ...(statuses.includes(status as (typeof statuses)[number])
      ? { status }
      : {}),
    due_date: String(form.get("due") ?? "") || null,
    priority: form.get("priority") ? Number(form.get("priority")) : null,
    initiative_key: String(form.get("initiative") ?? "") || null,
    ...(String(form.get("note") ?? "").trim()
      ? { note: form.get("note") }
      : {}),
    ...(form.has("resolve") ? { resolve_conflict: true } : {}),
  });
  if (!patch.success)
    return "Check the fields. Deferring an action requires a date.";
  try {
    const result = await updateWorkAction({
      ...existing?.data,
      patch: patch.data,
      source: "atlas",
    });
    if (result.status === "conflict")
      return "This action changed. Reload before applying your edits.";
    revalidatePath("/home/work");
    return "Saved.";
  } catch {
    return "The action could not be saved. Check the due date and try again.";
  }
}
