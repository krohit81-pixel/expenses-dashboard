/** Keep the Telegram digest separate from the detailed report saved in Atlas. */
export function formatTelegramSchoolDigest(report: string): string {
  const appendix =
    /^(?:Details quoted from images|Needs manual review|Sources:)\s*$/m;
  const end = report.search(appendix);
  const summary = end < 0 ? report : report.slice(0, end);
  const caveat =
    /^(?:image (?:text|reading|content)(?: is)? (?:incomplete|partial|unreadable|unclear)|(?:the )?(?:image|lesson table|email body)(?: is| was)? (?:unavailable|unreadable|partly unreadable|incomplete)|check (?:the )?(?:image notes|original (?:email|notice|lesson table)|lesson table)|(?:the )?(?:date|time|date\/time) (?:is ambiguous|needs (?:checking|review))|(?:some )?(?:image|extracted) details (?:could not be read|were not fully supported))\b/i;
  return summary
    .trim()
    .split(/\n\s*\n/)
    .map((section) => {
      const lines = section.split("\n");
      const kept = lines.flatMap((line) => {
        if (
          /^• (?:Check original emails:|Reminder suggestions need date\/time review|More image details were extracted)/i.test(
            line,
          )
        )
          return [];
        if (/^To create one, send Atlas\b/.test(line)) return [];
        if (!line.startsWith("• "))
          return [
            line.replace(
              /^Suggested reminders — not created$/,
              "Suggested reminders",
            ),
          ];
        const bullet = line
          .slice(2)
          .replace(
            /\s*\[(?:Gmail|Yahoo)(?: \+ (?:Gmail|Yahoo))* #\d+(?: image \d+)?\]\s*$/i,
            "",
          )
          .split(/(?<=[.!?])\s+/)
          .filter((sentence) => !caveat.test(sentence.trim()))
          .join(" ")
          .trim();
        return bullet ? [`• ${bullet}`] : [];
      });
      // A section whose only bullets were caveats has nothing to display.
      if (
        lines.some((line) => line.startsWith("• ")) &&
        !kept.some((line) => line.startsWith("• "))
      )
        return "";
      return kept.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}
