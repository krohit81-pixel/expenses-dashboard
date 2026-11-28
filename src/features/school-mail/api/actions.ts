"use server";

import {
  previewSchoolReport,
  previewSchoolReportDate,
} from "@/services/SchoolMailReportService";
import { cookies } from "next/headers";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { checkSchoolMail } from "@/lib/school-mail/server";
import {
  SchoolMailError,
  type SchoolMailResult,
} from "@/lib/school-mail/reader";

export interface SchoolMailActionState {
  result?: SchoolMailResult;
  report?: string;
  mode?: "test" | "read" | "report" | "latest" | "date-preview";
  error?: string;
}
export async function schoolMailAction(
  _previous: SchoolMailActionState,
  form: FormData,
): Promise<SchoolMailActionState> {
  const jar = await cookies();
  if (!verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value))
    return { error: "Sign in to Atlas before accessing school email." };
  const mode = form.get("mode");
  if (
    mode !== "test" &&
    mode !== "read" &&
    mode !== "report" &&
    mode !== "latest" &&
    mode !== "date-preview"
  )
    return { error: "Choose a mailbox action." };
  try {
    if (mode === "date-preview") {
      const day = String(form.get("reportDate") ?? "");
      return { ...(await previewSchoolReportDate(day)), mode };
    }
    if (mode === "report") return { report: await previewSchoolReport(), mode };
    if (mode === "latest")
      return { result: await checkSchoolMail("read", 1), mode };
    return { result: await checkSchoolMail(mode), mode };
  } catch (error) {
    return {
      error:
        error instanceof SchoolMailError
          ? error.message
          : "Could not check school email. Please retry.",
    };
  }
}
