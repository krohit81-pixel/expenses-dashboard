import "server-only";
import { browserSchoolMailResult } from "./browser-result";
import { reportProviders } from "./report-providers";
import { enrichImageText } from "./vision";
import { callConfiguredImageProvider } from "@/lib/ai/providers";
import { serverEnv } from "@/lib/env/server";
import {
  SchoolMailError,
  readSchoolMailbox,
  type SchoolMailConfig,
} from "./reader";

export function schoolMailAccounts(): SchoolMailConfig[] {
  return [
    {
      provider: "gmail",
      email: serverEnv.GMAIL_EMAIL,
      password: serverEnv.GMAIL_APP_PASSWORD,
      folder: serverEnv.GMAIL_SCHOOL_FOLDER,
      senders: serverEnv.SCHOOL_EMAIL_SENDERS,
      imageHosts: serverEnv.SCHOOL_MAIL_IMAGE_HOSTS,
    },
    {
      provider: "yahoo",
      email: serverEnv.YAHOO_EMAIL,
      password: serverEnv.YAHOO_APP_PASSWORD,
      folder: serverEnv.YAHOO_SCHOOL_FOLDER,
      senders: serverEnv.SCHOOL_EMAIL_SENDERS,
      imageHosts: serverEnv.SCHOOL_MAIL_IMAGE_HOSTS,
    },
  ];
}
export function schoolMailSettings() {
  return {
    reportProviders: reportProviders(serverEnv.SCHOOL_MAIL_REPORT_PROVIDERS),
    accounts: schoolMailAccounts().map((account) => ({
      provider: account.provider!,
      email: account.email ?? null,
      configured: Boolean(account.email && account.password),
      folder: account.folder || "INBOX",
    })),
    sendersConfigured: Boolean(serverEnv.SCHOOL_EMAIL_SENDERS),
    reportEnabled: serverEnv.SCHOOL_MAIL_REPORT_ENABLED === "true",
  };
}
export async function checkSchoolMail(
  mode: "test" | "read",
  readLimit?: number,
) {
  const accounts = schoolMailAccounts().filter((a) => a.email && a.password);
  if (!accounts.length)
    throw new SchoolMailError(
      "Configure at least one mailbox email and app password first.",
    );
  const results = await Promise.all(
    accounts.map(async (account) => ({
      provider: account.provider!,
      result: await readSchoolMailbox(
        { ...account, ...(readLimit ? { readLimit } : {}) },
        mode,
      ),
    })),
  );
  return browserSchoolMailResult({
    checkedAt: new Date().toISOString(),
    messages: await enrichImageText(
      results.flatMap((r) => r.result.messages),
      callConfiguredImageProvider,
    ),
    moreCandidates: results.some((r) => r.result.moreCandidates),
  });
}
