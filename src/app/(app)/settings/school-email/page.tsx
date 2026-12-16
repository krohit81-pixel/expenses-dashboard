import { recentSchoolReports } from "@/services/SchoolMailReportService";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { schoolMailSettings } from "@/lib/school-mail/server";
import { SchoolMailConnection } from "@/features/school-mail/components/SchoolMailConnection";

export const metadata: Metadata = { title: "School mails" };
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export default async function SchoolEmailPage() {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value))
    redirect("/login?next=/settings/school-email");
  const settings = schoolMailSettings();
  const reports = settings.reportEnabled ? await recentSchoolReports() : [];
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">School mails</h1>
      <p>
        School and ManageBac emails from Gmail and Yahoo, combined into one
        daily report.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {settings.accounts.map((account) => (
          <div
            key={account.provider}
            className="rounded-xl border border-line p-4"
          >
            <h2 className="font-semibold">
              {account.provider === "gmail" ? "Gmail" : "Yahoo"}
            </h2>
            <p className="break-words text-sm">
              {account.email || "Email address not configured"}
            </p>
            <p className="text-sm text-ink-faint">
              {account.configured
                ? "Credentials configured; test below."
                : "App password required."}{" "}
              Folder: {account.folder}
            </p>
          </div>
        ))}
      </div>
      <p className="text-sm">
        Scheduled report inboxes: {settings.reportProviders.join(" + ")}. Uses
        the existing Atlas bot and verified Telegram group after successful
        generation.
      </p>
      <p className="text-sm">
        Daily run scheduled for 5:30 a.m. India time. The report covers mail
        received through 4:00 a.m. Telegram delivery is{" "}
        {settings.reportEnabled
          ? "enabled in configuration"
          : "disabled until SCHOOL_MAIL_REPORT_ENABLED=true"}
        . Uses the verified Telegram destination already in Settings.
      </p>
      <p className="text-sm">
        Set SCHOOL_EMAIL_SENDERS to a semicolon-separated list of sender
        addresses or @domains. The same filter applies to both inboxes. Manual
        reads show up to 20 messages per inbox from the last 30 days; the daily
        report covers emails received since the previous successful report.
      </p>
      <p className="text-sm text-ink-faint">
        Reports group school updates, actions for parents, general notifications
        and upcoming events. Email read status is preserved. Inline PNG/JPEG
        images are read when accessible; blocked or unreadable images are
        flagged. Document attachments are not read; calendar events are not
        created.
      </p>
      <p className="text-sm text-ink-faint">
        PNG/JPEG images: up to 4 MiB each, 10 per email and 32 distinct images
        per report. Content that exceeds the size or processing-time budget is
        flagged for review in the original email.
      </p>
      <SchoolMailConnection
        configured={settings.accounts.some((a) => a.configured)}
        reportConfigured={settings.accounts
          .filter((a) => settings.reportProviders.includes(a.provider))
          .every((a) => a.configured)}
        sendersConfigured={settings.sendersConfigured}
      />
      {reports === null && (
        <p className="text-sm text-negative">
          Report history is unavailable. Apply the School mails migration before
          enabling the daily job.
        </p>
      )}
      {reports && reports.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Recent daily reports</h2>
          {reports.map((report) => (
            <details
              key={report.window_end}
              className="rounded-xl border border-line p-3"
            >
              <summary className="cursor-pointer">
                {new Date(report.window_end).toLocaleDateString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                · {report.status} · {report.sent_parts} confirmed Telegram parts
              </summary>
              {report.error && (
                <p className="mt-2 text-sm text-negative">{report.error}</p>
              )}
              {report.report && (
                <pre className="mt-2 whitespace-pre-wrap break-words text-sm">
                  {report.report}
                </pre>
              )}
            </details>
          ))}
        </section>
      )}
      <a
        href="https://mail.yahoo.com"
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm font-semibold underline"
      >
        Open Yahoo Mail
      </a>
      <a
        href="https://mail.google.com"
        target="_blank"
        rel="noopener noreferrer"
        className="ml-4 text-sm font-semibold underline"
      >
        Open Gmail
      </a>
    </main>
  );
}
