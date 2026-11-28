import { describe, expect, it } from "vitest";
import { bodyText, matchesSender, parseSenders, selectBody } from "./content";

describe("school email filters", () => {
  it("normalizes and deduplicates configured senders", () => {
    expect(
      parseSenders(
        " Notices@School.test, @managebac.test, notices@school.test ",
      ),
    ).toEqual(["notices@school.test", "@managebac.test"]);
    expect(parseSenders(undefined)).toEqual([]);
  });
  it("rejects broad, malformed and oversized filters", () => {
    for (const value of [
      "school",
      "*",
      "school.test",
      "@school.test\r\nBAD",
      Array.from({ length: 21 }, (_, i) => `user${i}@school.test`).join(","),
    ])
      expect(() => parseSenders(value)).toThrow();
  });
  it("matches actual sender addresses, not suffix lookalikes or display names", () => {
    const filters = parseSenders("notices@school.test,@managebac.test");
    expect(matchesSender("NOTICES@SCHOOL.TEST", filters)).toBe(true);
    expect(matchesSender("a@managebac.test", filters)).toBe(true);
    for (const address of [
      "other@school.test",
      "a@evilmanagebac.test",
      "a@managebac.test.evil.test",
      "a@sub.managebac.test",
    ])
      expect(matchesSender(address, filters)).toBe(false);
  });
});
describe("email content", () => {
  it("selects plain text from nested alternatives and skips attachments/forwarded emails", () => {
    const plain = { type: "text/plain", part: "1.2" };
    expect(
      selectBody({
        type: "multipart/mixed",
        childNodes: [
          { type: "text/plain", disposition: "attachment", part: "2" },
          {
            type: "message/rfc822",
            childNodes: [{ type: "text/plain", part: "3.1" }],
          },
          {
            type: "multipart/alternative",
            childNodes: [{ type: "text/html", part: "1.1" }, plain],
          },
        ],
      }),
    ).toEqual(plain);
    expect(
      selectBody({
        type: "text/html",
        parameters: { name: "attachment.html" },
      }),
    ).toBeUndefined();
  });
  it("decodes charsets and HTML entities without returning raw HTML", () => {
    const input =
      "<style>hide</style><script>run()</script><p>Exam &amp; trip</p><div>Fees &#8377;500<br>Bring lunch</div>";
    expect(bodyText(new TextEncoder().encode(input), "utf-8", true)).toBe(
      "Exam & trip\n Fees ₹500\nBring lunch",
    );
    expect(
      bodyText(new Uint8Array([99, 97, 102, 233]), "windows-1252", false),
    ).toBe("café");
    expect(() =>
      bodyText(new TextEncoder().encode("&#99999999999;"), undefined, true),
    ).not.toThrow();
  });
});
