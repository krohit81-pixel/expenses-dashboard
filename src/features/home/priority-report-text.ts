/** Existing reports describe each Atlas item on two lines, ending with its
 * source. Hide old standalone cash-flow items without changing saved data. */
export function withoutCashFlow(report: string) {
  const inboxStart = report.indexOf("\n\nInbox review\n");
  if (inboxStart === -1) return report;
  const atlas = report.slice(0, inboxStart);
  const cleaned = atlas
    .replace(/^\d+\. [^\n]+\n[^\n]* · Atlas cash-flow ledger\r?\n?/gm, "")
    .replace(
      /^Ledger obligations (?:returned no matching records|unavailable or could not be retrieved in full)\.\r?\n?/gm,
      "",
    )
    .replace(
      /^Ledger dates are planned dates\. Imported card statement due dates are tracked separately\.\r?\n?/gm,
      "",
    )
    .replace(/^(?:Urgent|Action required)\n(?!\d+\. )/gm, "");
  return cleaned.trimEnd() + report.slice(inboxStart);
}
