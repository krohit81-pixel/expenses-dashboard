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

const categories = [
  ["Urgent", "Urgent"],
  ["Action required", "Action required"],
  ["Upcoming", "Upcoming"],
  ["Information", "Important information"],
] as const;
type Category = (typeof categories)[number][0];
type Entry = { title: string; description?: string; source?: string };

export function priorityBrief(report: string) {
  const groups: Record<Category, Entry[]> = {
    Urgent: [],
    "Action required": [],
    Upcoming: [],
    Information: [],
  };
  const coverage: { source: string; text: string }[] = [];
  const lines = withoutCashFlow(report)
    .split(/\r?\n/)
    .map((line) => line.trim());
  const item = /^(?:\d+\.\s+|•\s+)(.+)$/;
  const note =
    /^(?:\d+ (?:more Atlas records|retrieved |matching email notices)|(?:Yahoo|Gmail) (?:checked|unavailable)|Classified \d+|Routine:|Mailbox search )/i;
  let category: Category | undefined;
  let source = "Atlas records";

  function heading(line: string): Category | undefined {
    if (line === "Important information") return "Information";
    return categories.find(([key]) => line === key)?.[0];
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line) continue;
    if (line === "Atlas records" || line === "Inbox review") {
      source = line;
      category = undefined;
      continue;
    }
    const nextCategory = heading(line);
    if (nextCategory) {
      category = nextCategory;
      continue;
    }
    const match = item.exec(line);
    if (!match || !category) {
      coverage.push({ source, text: line });
      continue;
    }
    let description = lines[index + 1];
    if (
      description &&
      !item.test(description) &&
      !heading(description) &&
      description !== "Inbox review" &&
      description !== "Atlas records" &&
      !note.test(description)
    )
      index++;
    else description = "";

    const mail = /^(.*?) — ((?:Yahoo|Gmail) · .+)$/i.exec(match[1]);
    const atlas =
      /^(?:(.*?) · )?((?:Atlas (?:calendar|trips|recurring calendar|school calendar|card statements)|School Mails digest).*)$/i.exec(
        description,
      );
    groups[category].push({
      title: mail?.[1] || match[1],
      description: atlas ? atlas[1] : description,
      source: mail?.[2] || atlas?.[2],
    });
  }

  return {
    groups: categories.flatMap(([key, title]) =>
      groups[key].length ? [{ key, title, entries: groups[key] }] : [],
    ),
    coverage,
  };
}
