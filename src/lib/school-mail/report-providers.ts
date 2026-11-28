/** Explicit selection prevents an unconfigured mailbox from being silently
 * omitted. The original two-mailbox behavior remains the default. */
export function reportProviders(value?: string): ("gmail" | "yahoo")[] {
  const selected = [
    ...new Set(
      (value ?? "gmail;yahoo")
        .split(/[;,]/)
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (!selected.length || selected.some((x) => x !== "gmail" && x !== "yahoo"))
    throw new Error(
      "SCHOOL_MAIL_REPORT_PROVIDERS must contain gmail and/or yahoo.",
    );
  return selected as ("gmail" | "yahoo")[];
}
