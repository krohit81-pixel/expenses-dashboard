import { ReportBody } from "./ReportBody";
import { schoolReportStatus } from "@/lib/school-mail/history";
import { recentSchoolReports } from "@/services/SchoolMailReportService";

export async function SchoolReportHistory() {
  const reports = await recentSchoolReports();
  return (
    <div className="space-y-3">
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
                <div className="mt-4 border-t border-line pt-4">
                  <ReportBody report={report.report} school />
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
  );
}
