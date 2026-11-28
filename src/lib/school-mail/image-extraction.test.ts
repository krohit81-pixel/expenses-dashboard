import { describe, expect, it } from "vitest";
import { conflictingImageFacts, groundedImageFacts } from "./image-extraction";
describe("literal image evidence", () => {
  it("requires a quote to occur in the transcription and deduplicates whitespace", () => {
    expect(
      groundedImageFacts("Bring school ID.", [
        { kind: "action", text: "Bring school ID." },
        { kind: "action", text: "Bring   school ID." },
        { kind: "amount", text: "Pay Rs 500" },
      ]),
    ).toEqual([{ kind: "action", text: "Bring school ID." }]);
  });
  it("flags conflicting dates and Indian-script digits without mixing unrelated actions", () => {
    expect(
      conflictingImageFacts([
        { kind: "date", text: "Enrol by 28 November" },
        { kind: "date", text: "Enrol by 29 November" },
      ]),
    ).toBe(true);
    expect(
      conflictingImageFacts([
        { kind: "amount", text: "Fee ५००" },
        { kind: "amount", text: "Fee ६००" },
      ]),
    ).toBe(true);
    expect(
      conflictingImageFacts([
        { kind: "date", text: "Enrol by 28 November" },
        { kind: "date", text: "Concert on 29 November" },
      ]),
    ).toBe(false);
  });
});
