import { createHmac } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { checkCronAuth } from "@/lib/cron-auth";
import { todayISODate } from "@/lib/dates/calendar-grid";
import { serverEnv } from "@/lib/env/server";
import { runHourlyReminders, runReminders } from "@/services/ReminderService";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const rootSecret = serverEnv.PA_REMINDER_DISPATCH_SECRET;
  if (!rootSecret) {
    return NextResponse.json(
      { error: "Calendar dispatch unavailable" },
      { status: 503 },
    );
  }
  const secret = createHmac("sha256", rootSecret)
    .update("atlas-calendar-reminders")
    .digest("hex");
  const auth = checkCronAuth(request, secret);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const cadence = request.nextUrl.searchParams.get("cadence");
  if (cadence !== "hourly" && cadence !== "daily") {
    return NextResponse.json(
      { error: "Invalid reminder cadence" },
      { status: 400 },
    );
  }

  const result =
    cadence === "hourly"
      ? await runHourlyReminders()
      : await runReminders(todayISODate());
  return NextResponse.json(result, { status: result.failed ? 503 : 200 });
}
