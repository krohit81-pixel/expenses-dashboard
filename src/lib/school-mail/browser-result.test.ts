import { describe, expect, it } from "vitest";
import { browserSchoolMailResult } from "./browser-result";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
import type { SchoolEmail } from "./reader";
const mail: SchoolEmail = {
  id: "1",
  address: "school@example.test",
  sender: "School",
  subject: "Lesson",
  receivedAt: null,
  unread: true,
  body: "Homework",
  bodyStatus: "complete",
};
describe("bounded browser source inspection", () => {
  it("retains later-image parent requirements within the source-preview fact cap", () => {
    const imageFacts = [
      ...Array.from({ length: 15 }, (_, i) => ({
        kind: "event" as const,
        image: 1,
        text: `Heading ${i}`,
      })),
      {
        kind: "materials" as const,
        image: 3,
        text: "Bring the school ID card.",
      },
    ];
    const result = browserSchoolMailResult({
      checkedAt: "now",
      moreCandidates: false,
      messages: [{ ...mail, imageFacts }],
    });
    expect(result.messages[0].imageFacts).toHaveLength(12);
    expect(result.messages[0].imageFacts?.some((f) => f.image === 3)).toBe(
      true,
    );
  });
  it("preserves ordinary source text and removes image bytes", () => {
    const r = browserSchoolMailResult({
      checkedAt: "now",
      moreCandidates: false,
      messages: [
        {
          ...mail,
          images: [{ mediaType: "image/png", data: "private image bytes" }],
          imageText: "Math homework",
        },
      ],
    });
    expect(r.messages[0]).toMatchObject({
      body: "Homework",
      imageText: "Math homework",
    });
    expect(r.messages[0].images).toBeUndefined();
  });
  it("fits large multilingual escaped text below the response ceiling without hiding sources", () => {
    const messages = Array.from({ length: 100 }, (_, i) => ({
      ...mail,
      id: String(i),
      body: '😀 हिन्दी \\"\n'.repeat(12000),
      imageText: "पाठ ".repeat(20000),
      imageStatus: "complete" as const,
    }));
    const r = browserSchoolMailResult({
      checkedAt: "now",
      moreCandidates: false,
      messages,
    });
    expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThanOrEqual(
      limits.browserResultBytes,
    );
    expect(r.messages).toHaveLength(100);
    expect(r.messages[0].bodyStatus).toBe("truncated");
    expect(r.messages[0].imageStatus).toBe("partial");
    expect(r.messages[0].imageNotes?.join(" ")).toContain(
      "Source preview shortened",
    );
    expect(messages[0].bodyStatus).toBe("complete");
    expect(r.messages[0].body).not.toMatch(/[\ud800-\udbff]$/);
  });
});
