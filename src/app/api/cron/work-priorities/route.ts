import { NextResponse, type NextRequest } from "next/server";
import { runDailyWorkDigest } from "@/features/work/daily-digest";
import { checkCronAuth } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = checkCronAuth(request);
  if (!auth.ok)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const result = await runDailyWorkDigest();
    const ok =
      result.status === "sent" ||
      (result.status === "already_claimed" &&
        (!result.previous ||
          result.previous === "sending" ||
          result.previous === "sent"));
    return NextResponse.json(result, { status: ok ? 200 : 503 });
  } catch {
    return NextResponse.json(
      { error: "Work priorities delivery failed." },
      { status: 500 },
    );
  }
}
