import { describe, it, expect } from "vitest";
import { schoolDateWindow } from "./date-window";
describe("date-specific school preview", () => {
  it("covers the entire calendar date in India rather than the 4am reporting period", () => {
    const window = schoolDateWindow(
      "2026-11-27",
      new Date("2026-11-28T06:00Z"),
    );
    expect(window.start.toISOString()).toBe("2026-11-26T18:30:00.000Z");
    expect(window.end.toISOString()).toBe("2026-11-27T18:30:00.000Z");
  });
  it("rejects malformed, impossible, future and overly old dates", () => {
    for (const day of ["2026-11-31", "tomorrow", "2026-12-01", "2020-01-01"])
      expect(() =>
        schoolDateWindow(day, new Date("2026-11-28T06:00Z")),
      ).toThrow();
  });
});
