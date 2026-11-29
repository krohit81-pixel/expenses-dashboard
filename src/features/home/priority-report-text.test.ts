import { expect, it } from "vitest";
import { withoutCashFlow } from "./priority-report-text";

it("hides old cash-flow entries while preserving card dues and inbox findings", () => {
  const report =
    "Atlas records\nAction required\n1. Rent transfer\nINR 100 · Pending · Atlas cash-flow ledger\nUpcoming\n2. HDFC\nINR 90 · Statement due · Atlas card statements\nLedger dates are planned dates. Imported card statement due dates are tracked separately.\n\nInbox review\nAction required\n3. Reply to school";
  const filtered = withoutCashFlow(report);
  expect(filtered).toBe(
    "Atlas records\nUpcoming\n2. HDFC\nINR 90 · Statement due · Atlas card statements\n\nInbox review\nAction required\n3. Reply to school",
  );
});
