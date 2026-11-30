import { expect, it } from "vitest";
import { priorityBrief, withoutCashFlow } from "./priority-report-text";

it("hides old cash-flow entries while preserving card dues and inbox findings", () => {
  const report =
    "Atlas records\nAction required\n1. Rent transfer\nINR 100 · Pending · Atlas cash-flow ledger\nUpcoming\n2. HDFC\nINR 90 · Statement due · Atlas card statements\nLedger dates are planned dates. Imported card statement due dates are tracked separately.\n\nInbox review\nAction required\n3. Reply to school";
  const filtered = withoutCashFlow(report);
  expect(filtered).toBe(
    "Atlas records\nUpcoming\n2. HDFC\nINR 90 · Statement due · Atlas card statements\n\nInbox review\nAction required\n3. Reply to school",
  );
});

it("puts inbox actions before Atlas commitments and keeps coverage out of both", () => {
  const brief = priorityBrief(
    [
      "Atlas records",
      "Upcoming",
      "1. Card statement",
      "INR 420 · due 3 December 2026 · Atlas card statements",
      "20 more Atlas records.",
      "Some details are unverified.",
      "",
      "Inbox review",
      "Yahoo checked (39 matching notices, limited sample) · Gmail checked (40 matching notices)",
      "Classified 12 · read text from 10 message bodies.",
      "The remaining messages were assessed from headers.",
      "",
      "Action required",
      "• Payment reminder — Yahoo · billing@example.test · 29 Nov 2026, 10:40 pm IST",
      "Check your payment deadline.",
      "",
      "Routine: 3 notices grouped.",
    ].join("\n"),
  );
  expect(brief.groups.map((group) => group.key)).toEqual([
    "Action required",
    "Upcoming",
  ]);
  expect(brief.groups[0].entries[0]).toEqual({
    title: "Payment reminder",
    description: "Check your payment deadline.",
    source: "Yahoo · billing@example.test · 29 Nov 2026, 10:40 pm IST",
  });
  expect(brief.groups[1].entries[0].description).toBe(
    "INR 420 · due 3 December 2026",
  );
  expect(brief.coverage.map((entry) => entry.text)).toContain(
    "20 more Atlas records.",
  );
  expect(brief.coverage.map((entry) => entry.text)).toContain(
    "The remaining messages were assessed from headers.",
  );
});

it("keeps coverage-only reviews without making the notes look like actions", () => {
  const brief = priorityBrief(
    "Atlas records\n20 more Atlas records.\n\nInbox review\nYahoo unavailable · Gmail checked",
  );
  expect(brief.groups).toEqual([]);
  expect(brief.coverage).toHaveLength(2);
});
