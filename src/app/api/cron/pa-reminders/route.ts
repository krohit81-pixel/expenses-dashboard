import { NextResponse, type NextRequest } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { serverEnv } from "@/lib/env/server";
import { deliverWeeklyInfographic } from "@/lib/personal-assistant/weekly-infographic";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const secret = serverEnv.PA_REMINDER_DISPATCH_SECRET;
  if (!secret)
    return NextResponse.json(
      { error: "Weekly infographic delivery is unavailable." },
      { status: 503 },
    );
  const auth = checkCronAuth(request, secret);
  if (!auth.ok)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    // The weekly household infographic still uses this endpoint.
    return NextResponse.json(await deliverWeeklyInfographic());
  } catch {
    return NextResponse.json(
      { error: "Weekly infographic delivery failed." },
      { status: 500 },
    );
  }
}
