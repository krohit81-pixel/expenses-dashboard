import "server-only";
import { SCHOOL_MAIL_LIMITS as limits } from "@/lib/school-mail/limits";
import { browserSchoolMailResult } from "@/lib/school-mail/browser-result";
import { schoolReportHistoryStart } from "@/lib/school-mail/history";
import { reportProviders } from "@/lib/school-mail/report-providers";
import { schoolDateWindow } from "@/lib/school-mail/date-window";
import { sendSchoolReportPart } from "@/lib/school-mail/telegram-delivery";
import { serverEnv } from "@/lib/env/server";
import { OWNER_USER_ID } from "@/lib/owner";
import { createServiceClient } from "@/lib/supabase/service";
import {
  callConfiguredProvider,
  callConfiguredImageProvider,
  hasAiProviderConfigured,
} from "@/lib/ai/providers";
import { enrichImageText } from "@/lib/school-mail/vision";
import { schoolMailAccounts } from "@/lib/school-mail/server";
import { readSchoolMailbox, SchoolMailError } from "@/lib/school-mail/reader";
import {
  buildReport,
  SCHOOL_REPORT_JSON_SCHEMA,
  dailyWindow,
  type ReportWindow,
} from "@/lib/school-mail/report";
import {
  runReportJob,
  type ReportRecord,
  type ReportStore,
  type ReportStatus,
} from "@/lib/school-mail/job";
import { getChannel } from "@/services/NotificationChannelService";

export async function previewSchoolReport(window = dailyWindow()) {
  return (await generateSchoolPreview(window, false)).report;
}
export async function previewSchoolReportDate(day: string) {
  let window: ReportWindow;
  try {
    window = schoolDateWindow(day);
  } catch {
    throw new SchoolMailError(
      "Choose a valid preview date within the last 30 days.",
    );
  }
  return generateSchoolPreview(window, true);
}
async function generateSchoolPreview(
  window: ReportWindow,
  configuredOnly: boolean,
) {
  if (!hasAiProviderConfigured())
    throw new SchoolMailError(
      "Configure an Atlas LLM provider before generating the report.",
    );
  const selected = reportProviders(serverEnv.SCHOOL_MAIL_REPORT_PROVIDERS);
  const accounts = schoolMailAccounts().filter((a) =>
    configuredOnly
      ? Boolean(a.email && a.password)
      : selected.includes(a.provider!),
  );
  if (!accounts.length || accounts.some((a) => !a.email || !a.password))
    throw new SchoolMailError(
      "Configure credentials for every selected report mailbox before generating the report.",
    );
  const results = await Promise.allSettled(
    accounts.map((a) => readSchoolMailbox(a, "read", undefined, window)),
  );
  const mailboxErrors = results.flatMap((result, index) => {
    if (result.status === "fulfilled") return [];
    if (result.reason instanceof SchoolMailError)
      return [result.reason.message];
    const mailbox = accounts[index].provider === "gmail" ? "Gmail" : "Yahoo";
    return [
      `Could not read ${mailbox}. Check its connection in Email settings.`,
    ];
  });
  if (mailboxErrors.length) throw new SchoolMailError(mailboxErrors.join(" "));
  const batches = results.map((r) =>
    r.status === "fulfilled" ? r.value : null,
  );
  if (batches.some((r) => !r || r.moreCandidates))
    throw new SchoolMailError(
      "There are more emails than the safe batch limit, or email dates are missing. Review the mailbox before generating a complete report.",
    );
  const messages = await enrichImageText(
    batches.flatMap((r) => r!.messages),
    callConfiguredImageProvider,
  ).catch(() => {
    throw new SchoolMailError("Could not process images in the school emails.");
  });
  let previewError: string | undefined;
  let report = await buildReport(messages, window, (prompt, signal) =>
    callConfiguredProvider(
      prompt,
      8192,
      signal ?? AbortSignal.timeout(30000),
      SCHOOL_REPORT_JSON_SCHEMA,
      1024,
    ),
  ).catch((error: unknown) => {
    const kind = error instanceof Error ? error.name : "unknown";
    const status =
      error instanceof Error
        ? error.message.match(/returned (\d{3})/)?.[1]
        : undefined;
    const message = `AI report generation failed (${status ? `HTTP ${status}` : kind}). No report was delivered; original messages are unchanged.`;
    if (configuredOnly) {
      previewError = message;
      return "";
    }
    throw new SchoolMailError(message);
  });
  const names = accounts.map((a) =>
    a.provider === "gmail" ? "Gmail" : "Yahoo",
  );
  report = report.replace(
    "across Gmail and Yahoo.",
    `from ${names.join(" and ")}${configuredOnly ? " (date preview)" : ""}.`,
  );
  const result = {
    checkedAt: new Date().toISOString(),
    messages,
    moreCandidates: false,
  };
  return {
    ...(previewError ? { error: previewError } : {}),
    report,
    result: configuredOnly ? browserSchoolMailResult(result) : result,
  };
}
export function schoolReportStore(): ReportStore {
  const db = createServiceClient();
  const owned = () => db.from("school_mail_reports");
  const map = (data: unknown) => data as ReportRecord | null;
  return {
    async pending() {
      const { data, error } = await owned()
        .select("*")
        .eq("user_id", OWNER_USER_ID)
        .neq("status", "sent")
        .order("window_end")
        .limit(1)
        .maybeSingle();
      if (error)
        throw new Error(
          "Report storage unavailable; apply the School mails migration.",
        );
      return map(data);
    },
    async lastSent() {
      const { data, error } = await owned()
        .select("window_end")
        .eq("user_id", OWNER_USER_ID)
        .eq("status", "sent")
        .order("window_end", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("Could not read report history");
      return data ? new Date(data.window_end).toISOString() : undefined;
    },
    async reserve(window: ReportWindow) {
      const { error } = await owned().insert({
        user_id: OWNER_USER_ID,
        window_start: window.start.toISOString(),
        window_end: window.end.toISOString(),
        status: "preparing",
      });
      if (error?.code === "23505") return false;
      if (error) throw new Error("Could not reserve report run");
      return true;
    },
    async update(
      end: string,
      expected: ReportStatus,
      patch: Partial<Omit<ReportRecord, "window_start" | "window_end">>,
      expectedPart?: number,
    ) {
      let query = owned()
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("user_id", OWNER_USER_ID)
        .eq("window_end", end)
        .eq("status", expected);
      if (expectedPart !== undefined)
        query = query.eq("sent_parts", expectedPart);
      const { data, error } = await query.select("window_end");
      if (error) throw new Error("Could not save report progress");
      return Boolean(data?.length);
    },
  };
}
export async function runSchoolMailReport() {
  if (serverEnv.SCHOOL_MAIL_REPORT_ENABLED !== "true")
    return { status: "disabled" };
  const deadline = Date.now() + limits.jobMs;
  await cleanupSchoolReportHistory();
  let lastSentAt = 0;
  return runReportJob({
    store: schoolReportStore(),
    prepare: previewSchoolReport,
    shouldPause: () => Date.now() + 15_000 >= deadline,
    async getTarget() {
      const channel = await getChannel("telegram");
      if (
        !serverEnv.TELEGRAM_BOT_TOKEN ||
        !channel?.isEnabled ||
        !channel.isVerified ||
        !channel.target
      )
        throw new Error(
          "Verify the existing Telegram destination in Settings first.",
        );
      return channel.target;
    },
    async send(target, title, body) {
      if (lastSentAt)
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, 1100 - (Date.now() - lastSentAt))),
        );
      // Reuse the existing reminder bot and configured destination. Plain text
      // avoids Markdown expansion and never enables email-authored markup.
      const id = await sendSchoolReportPart(
        serverEnv.TELEGRAM_BOT_TOKEN!,
        target,
        title,
        body,
      );
      lastSentAt = Date.now();
      return id;
    },
  });
}

export async function cleanupSchoolReportHistory() {
  const { error } = await createServiceClient().rpc(
    "expire_school_mail_reports",
    {
      p_user_id: OWNER_USER_ID,
    },
  );
  if (error) throw new Error("School mails history cleanup failed.");
}

export async function recentSchoolReports(now = new Date()) {
  // Also clean up on reads, so the eleventh day disappears even before cron.
  try {
    await cleanupSchoolReportHistory();
  } catch {
    return null;
  }
  const { data, error } = await createServiceClient()
    .from("school_mail_reports")
    .select("window_end,status,report,error,sent_parts")
    .eq("user_id", OWNER_USER_ID)
    .gte("window_end", schoolReportHistoryStart(now))
    .lte("window_end", now.toISOString())
    .order("window_end", { ascending: false })
    .limit(10);
  if (error) return null;
  return data;
}
