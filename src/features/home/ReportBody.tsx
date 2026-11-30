const headings = new Set([
  "Atlas records",
  "Inbox review",
  "Urgent",
  "Action required",
  "Upcoming",
  "Information",
  "Important information",
  "Actions for parents",
  "Parent action required",
  "Student action required",
  "Upcoming events",
  "Upcoming events and schedule changes",
  "School updates",
  "General notifications",
  "Suggested reminders",
  "Suggested reminders — not created",
  "Details quoted from images",
  "Needs manual review",
  "Sources",
  "For Ahaana",
]);
const urgentHeadings = new Set([
  "Urgent",
  "Action required",
  "Actions for parents",
  "Parent action required",
  "Student action required",
]);
const metadata =
  /^(?:Period:|\d+ unique emails? across|(?:Yahoo|Gmail) (?:checked|unavailable)|Classified \d+|Routine:)/i;
const explicitBold = /^\*\*(.+)\*\*$/;
const highlights =
  /(\*\*[^*\n]+\*\*|\b(?:Deadline|Action deadline|Event date|Due date):|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\.?\s+\d{4})?\b|\b\d{1,2}:\d{2}(?:\s*(?:a\.?m\.?|p\.?m\.?|IST))?\b|(?:₹|\bINR\b)\s*\d[\d,.]*|\b(?:by|on)\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b|\b(?:Ahaana Kohli|Class 8B|Grade 8B)\b)/gi;

function emphasized(text: string) {
  return text.split(highlights).map((part, index) =>
    index % 2 ? (
      <strong key={index} className="font-semibold">
        {part.match(explicitBold)?.[1] ?? part}
      </strong>
    ) : (
      part
    ),
  );
}

export function ReportEmphasis({ text }: { text: string }) {
  return <>{emphasized(text)}</>;
}

type Block =
  | { kind: "heading" | "text" | "meta"; text: string }
  | {
      kind: "list";
      items: { number?: string; text: string; detail?: string }[];
    };

function blocksFrom(report: string) {
  const lines = report.split(/\r?\n/).map((line) => line.trim());
  const blocks: Block[] = [];
  let list: Extract<Block, { kind: "list" }> | undefined;
  const headingText = (line: string) =>
    line
      .replace(/^#{1,4}\s+/, "")
      .replace(/^\*\*(.+)\*\*:?$/, "$1")
      .replace(/:$/, "");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = headingText(line);
    const item = /^(?:(\d+)\.\s+|[•–-]\s+)(.+)$/.exec(line);
    if (item) {
      if (!list) {
        list = { kind: "list", items: [] };
        blocks.push(list);
      }
      let detail: string | undefined;
      const next = lines[i + 1];
      if (
        item[1] &&
        next &&
        !headings.has(headingText(next)) &&
        !/^(?:\d+\.|[•–-]\s+)/.test(next) &&
        !metadata.test(next)
      ) {
        detail = next;
        i++;
      }
      list.items.push({ number: item[1], text: item[2], detail });
    } else {
      list = undefined;
      if (headings.has(heading))
        blocks.push({ kind: "heading", text: heading });
      else if (line)
        blocks.push({
          kind: metadata.test(line) ? "meta" : "text",
          text: line,
        });
    }
  }
  return blocks;
}

export function ReportBody({
  report,
  school = false,
}: {
  report: string;
  school?: boolean;
}) {
  const CategoryHeading = school ? "h3" : "h5";
  return (
    <div className="space-y-3 break-words text-sm leading-relaxed text-ink">
      {blocksFrom(report).map((block, index) => {
        if (block.kind === "heading") {
          if (block.text === "Atlas records" || block.text === "Inbox review")
            return (
              <h4
                key={index}
                className="border-b border-line pb-2 pt-2 font-display text-base font-bold"
              >
                {block.text}
              </h4>
            );
          return (
            <CategoryHeading
              key={index}
              className={`rounded-lg px-2.5 py-1 font-display font-bold ${urgentHeadings.has(block.text) ? "bg-accent-soft text-accent" : "bg-bg text-ink"}`}
            >
              {block.text}
            </CategoryHeading>
          );
        }
        if (block.kind === "list")
          return (
            <ul key={index} className="space-y-2 pl-1">
              {block.items.map(({ number, text, detail }, itemIndex) => {
                const source = /\s+(\[(?:Gmail|Yahoo)[^\]]*\])$/i.exec(text);
                const main = source ? text.slice(0, source.index) : text;
                return (
                  <li
                    key={itemIndex}
                    className="grid grid-cols-[1.6rem_minmax(0,1fr)] gap-1"
                  >
                    <span
                      aria-hidden="true"
                      className="font-semibold text-accent"
                    >
                      {number ? number + "." : "•"}
                    </span>
                    <div>
                      {number ? (
                        <strong className="font-semibold">{main}</strong>
                      ) : (
                        emphasized(main)
                      )}
                      {source && (
                        <span className="ml-1 text-xs text-ink-faint">
                          {source[1]}
                        </span>
                      )}
                      {detail && (
                        <p className="mt-0.5 text-ink-soft">
                          {emphasized(detail)}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          );
        return (
          <p
            key={index}
            className={
              block.kind === "meta" ? "text-xs text-ink-faint" : "text-ink-soft"
            }
          >
            {emphasized(block.text)}
          </p>
        );
      })}
    </div>
  );
}
