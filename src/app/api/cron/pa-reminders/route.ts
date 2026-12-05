import { NextResponse, type NextRequest } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { serverEnv } from "@/lib/env/server";
import { deliverAssistantReminders } from "@/lib/personal-assistant/reminders";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const secret = serverEnv.PA_REMINDER_DISPATCH_SECRET;
  if (!secret)
    return NextResponse.json(
      { error: "Reminder delivery is unavailable." },
      { status: 503 },
    );
  const auth = checkCronAuth(request, secret);
  if (!auth.ok)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const result = await deliverAssistantReminders();
    return result
      ? NextResponse.json(result)
      : NextResponse.json(
          { error: "Reminder delivery is unavailable." },
          { status: 503 },
        );
  } catch {
    return NextResponse.json(
      { error: "Reminder delivery failed." },
      { status: 500 },
    );
  }
}
