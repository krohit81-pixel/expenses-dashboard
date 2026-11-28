import { describe, expect, it } from "vitest";
import { selectReportImageFacts } from "./report-image-facts";
import { buildReport, dailyWindow } from "./report";
import type { ImageFact } from "./image-extraction";
import type { SchoolEmail } from "./reader";
const first: ImageFact[] = Array.from({ length: 15 }, (_, i) => ({
  image: 1,
  kind: "event",
  text: `First-page background detail ${i}.`,
}));
const later: ImageFact[] = [
  { image: 2, kind: "action", text: "Recharge via the school portal." },
  {
    image: 3,
    kind: "materials",
    text: "Students must use their ID cards to access cafeteria services.",
  },
  {
    image: 3,
    kind: "action",
    text: "No refunds will be issued if a student discontinues the service at any time.",
  },
  {
    image: 3,
    kind: "action",
    text: "Recharge the cafeteria wallet in advance; insufficient balance means no food service.",
  },
  {
    image: 3,
    kind: "date",
    text: "The final date for enrollment is 28 November 2026.",
  },
];
describe("parent-action image detail selection", () => {
  it("does not let first-page facts starve later-page requirements", () => {
    const chosen = selectReportImageFacts([...first, ...later]);
    expect(chosen).toHaveLength(12);
    for (const fact of later) expect(chosen).toContain(fact);
    expect(chosen[0].kind).toBe("materials");
  });
  it("shares the cap across ten images even when one contains many facts", () => {
    const facts: ImageFact[] = [
      ...first,
      ...Array.from({ length: 9 }, (_, i) => ({
        image: i + 2,
        kind: "date" as const,
        text: `Exam date ${i}.`,
      })),
    ];
    expect(
      new Set(selectReportImageFacts(facts).map((f) => f.image)).size,
    ).toBe(10);
    expect(selectReportImageFacts(facts)).toHaveLength(12);
    expect(selectReportImageFacts([])).toEqual([]);
  });
  it("includes later-page ID/refund/deadline details when the short AI summary omits them", async () => {
    const facts = [...first, ...later];
    const mail: SchoolEmail = {
      id: "cafeteria",
      address: "school@example.test",
      sender: "School",
      subject: "Cafeteria reminder",
      receivedAt: null,
      unread: true,
      bodyStatus: "complete",
      body: "Subscription instructions.",
      imageText: facts.map((f) => f.text).join("\n"),
      imageFacts: facts,
    };
    const report = await buildReport(
      [mail],
      dailyWindow(new Date("2026-11-28T00:00:00Z")),
      async () =>
        JSON.stringify({
          items: [
            {
              emailId: 1,
              category: "Actions for parents",
              summary: "Pay the cafeteria fee.",
            },
          ],
        }),
    );
    expect(report).toContain("ID cards");
    expect(report).toContain("No refunds");
    expect(report).toContain("insufficient balance");
    expect(report).toContain("28 November 2026");
    expect(report).toContain("image 3");
  });
});
