import { describe, expect, it } from "vitest";
import {
  selectReportImageFacts,
  literalPolicyFacts,
} from "./report-image-facts";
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
  it("keeps wrapped eligibility conditions with a policy quote", () => {
    const policy =
      "No refunds will be issued\nif a student discontinues after the deadline.";
    expect(literalPolicyFacts(`[Image 3]\n${policy}`)).toContainEqual({
      kind: "action",
      image: 3,
      text: policy,
    });
  });
  it("preserves literal policy clauses missing from the optional AI fact list", async () => {
    const policy =
      "No refunds will be issued if a student discontinues the service at any time.";
    const source = `[Image 1]\n${first.map((f) => f.text).join("\n")}\n[Image 3]\no ${policy}\nStudents must use their ID cards to access cafeteria services.`;
    expect(literalPolicyFacts(source)).toContainEqual({
      kind: "action",
      image: 3,
      text: policy,
    });
    const mail: SchoolEmail = {
      id: "cafeteria",
      address: "school@example.test",
      sender: "School",
      subject: "Cafeteria reminder",
      receivedAt: null,
      unread: true,
      bodyStatus: "complete",
      body: "Enrol for cafeteria.",
      imageText: source,
      imageFacts: first,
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
              summary: "Pay cafeteria fees.",
            },
          ],
        }),
    );
    expect(report).toContain(policy);
    expect(report).toContain("ID cards");
    expect(report).toContain("image 3");
    expect(
      literalPolicyFacts("General school news. Decorative school logo."),
    ).toEqual([]);
  });
  it("does not let repeated wallet instructions displace a refund restriction", () => {
    const wallet = Array.from({ length: 15 }, (_, i): ImageFact => ({
      kind: "action",
      image: 3,
      text: `Recharge the wallet using method ${i}.`,
    }));
    const refund: ImageFact = {
      kind: "action",
      image: 3,
      text: "No refunds will be issued for discontinued service.",
    };
    expect(selectReportImageFacts([...first, ...wallet, refund])).toContain(
      refund,
    );
  });
  it("does not let first-page facts starve later-page requirements", () => {
    const chosen = selectReportImageFacts([...first, ...later]);
    expect(chosen).toHaveLength(12);
    for (const fact of later) expect(chosen).toContain(fact);
    expect(chosen[0].text).toContain("No refunds");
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
