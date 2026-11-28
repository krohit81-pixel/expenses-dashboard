import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Hero } from "@/components/ui/hero";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { schoolReportStatus } from "@/lib/school-mail/history";
import { recentSchoolReports } from "@/services/SchoolMailReportService";

export const metadata: Metadata = { title: "School mails" };
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function SchoolMailsPage() {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value))
    redirect("/login?next=/school-mails");
  const reports = await recentSchoolReports();
  return (
    <div>
      <Hero title="School mails" subtitle="Your daily school email reports" />
      <div className="mx-auto max-w-3xl space-y-5 p-5 sm:p-8">
        <div className="space-y-2 text-sm text-ink-faint">
          <p>
            Reports are prepared after the daily 4:00 am India time run and
            shared with the Atlas Telegram group. The same saved report appears
            here, including any image-reading warnings.
          </p>
          <p>
            Today and the previous nine days are available. Older report content
            is automatically removed; Telegram messages are unaffected.
          </p>
          <Link
            href="/settings/school-email"
            className="inline-block font-semibold text-ink underline"
          >
            Email settings and connection tests
          </Link>
        </div>
        {reports === null ? (
          <p
            role="alert"
            className="rounded-[20px] bg-surface p-5 text-sm text-negative"
          >
            Report history is temporarily unavailable. Please try again later.
          </p>
        ) : reports.length === 0 ? (
          <div className="rounded-[20px] bg-surface p-6 shadow-sm">
            <h2 className="font-semibold text-ink">No daily reports yet</h2>
            <p className="mt-2 text-sm text-ink-faint">
              The next scheduled report will appear here once prepared. Manual
              previews in Settings are not saved as daily reports.
            </p>
          </div>
        ) : (
          <section
            aria-label="Reports from the last 10 days"
            className="space-y-3"
          >
            {reports.map((report, index) => (
              <details
                key={report.window_end}
                open={index === 0}
                className="rounded-[20px] bg-surface p-5 shadow-sm"
              >
                <summary className="cursor-pointer text-ink">
                  <span className="font-semibold">
                    {new Date(report.window_end).toLocaleDateString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                  <span className="ml-2 text-xs text-ink-faint">
                    {schoolReportStatus(report.status)}
                  </span>
                </summary>
                {report.error && (
                  <p className="mt-3 text-sm text-negative">{report.error}</p>
                )}
                {report.report ? (
                  <div className="mt-4 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                    {report.report}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-ink-faint">
                    No report content is available for this run.
                  </p>
                )}
              </details>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
