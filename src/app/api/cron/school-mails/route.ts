import { NextResponse, type NextRequest } from "next/server";
import { checkCronAuth } from "@/lib/cron-auth";
import { runSchoolMailReport } from "@/services/SchoolMailReportService";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function GET(request: NextRequest) {
  const auth = checkCronAuth(request);
  if (!auth.ok)
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    const result = await runSchoolMailReport();
    const failed = ["failed", "uncertain", "blocked", "paused"].includes(
      result.status,
    );
    return NextResponse.json(result, { status: failed ? 503 : 200 });
  } catch {
    return NextResponse.json(
      {
        error:
          "School mails run failed. Check configuration and report history.",
      },
      { status: 500 },
    );
  }
}
