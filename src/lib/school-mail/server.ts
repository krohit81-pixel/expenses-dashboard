import "server-only";
import { serverEnv } from "@/lib/env/server";
import { readSchoolMailbox } from "./reader";

export function schoolMailSettings() {
  return {
    email: serverEnv.YAHOO_EMAIL ?? null,
    configured: Boolean(serverEnv.YAHOO_EMAIL && serverEnv.YAHOO_APP_PASSWORD),
    sendersConfigured: Boolean(serverEnv.SCHOOL_EMAIL_SENDERS),
    folder: serverEnv.YAHOO_SCHOOL_FOLDER || "INBOX",
  };
}
export function checkSchoolMail(mode: "test" | "read") {
  return readSchoolMailbox(
    {
      email: serverEnv.YAHOO_EMAIL,
      password: serverEnv.YAHOO_APP_PASSWORD,
      senders: serverEnv.SCHOOL_EMAIL_SENDERS,
      folder: serverEnv.YAHOO_SCHOOL_FOLDER,
    },
    mode,
  );
}
