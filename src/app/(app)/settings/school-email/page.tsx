import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { schoolMailSettings } from "@/lib/school-mail/server";
import { SchoolMailConnection } from "@/features/school-mail/components/SchoolMailConnection";

export const metadata: Metadata = { title: "School email" };
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export default async function SchoolEmailPage() {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value))
    redirect("/login?next=/settings/school-email");
  const settings = schoolMailSettings();
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">School email · Yahoo</h1>
      <p>Connect Yahoo to read school and ManageBac messages in Atlas.</p>
      <p className="text-sm text-ink-faint">
        {settings.configured
          ? `Credentials configured for ${settings.email}. Test the connection below.`
          : "Not configured. Set YAHOO_EMAIL and YAHOO_APP_PASSWORD in the server environment."}
      </p>
      <p className="text-sm">
        Folder: {settings.folder}. Reads up to 20 matching emails from the last
        30 days, newest first. Email read status is preserved. Attachments are
        not downloaded.
      </p>
      {!settings.sendersConfigured && (
        <p className="text-sm">
          Set SCHOOL_EMAIL_SENDERS to the school and ManageBac sender addresses
          or @domains. Connection testing works before these filters are set.
        </p>
      )}
      <p className="text-sm text-ink-faint">
        This version reads on demand. Daily reports and calendar event creation
        are not enabled.
      </p>
      <SchoolMailConnection
        configured={settings.configured}
        sendersConfigured={settings.sendersConfigured}
      />
      <a
        href="https://mail.yahoo.com"
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm font-semibold underline"
      >
        Open Yahoo Mail
      </a>
    </main>
  );
}
