import { describe, expect, it } from "vitest";
import { splitTelegramSchoolDigest, schoolDigestHtml } from "./telegram-digest";
import { reportChunks } from "./report";

describe("Telegram school digest layout", () => {
  it("leads with the report date and puts notice dates before the details", () => {
    const report = [
      "School mails · 15 Dec, 04:00 IST",
      "Period: 13 Dec, 04:00 – 15 Dec, 04:00 IST",
      "7 unique emails from Gmail and Yahoo.",
      "",
      "Actions for parents",
      "• Return the student information form to the class teacher by 17 December 2026. [Yahoo #1]",
      "",
      "Student action required",
      "• Mathematics CA syllabus for the upcoming assessment on 5th Jan includes Unit 12 Probability and Unit 10 Graphs.",
      "",
      "Upcoming events",
      "• Class photographs for Secondary grades (6 to 11) are scheduled from 05th to 07th January 2027. Wear formal school uniform and bring an ID card.",
      "• Computing CA is scheduled for Wednesday, 27th Jan '27. Topic: Unit 9.3 Coding and Testing.",
    ].join("\n");
    const { digest } = splitTelegramSchoolDigest(
      report,
      new Date("2026-12-15"),
    );
    const html = schoolDigestHtml("School mails (1/1)", digest);
    expect(html).toContain("<b>15 Dec, 04:00 IST · School mails</b>");
    expect(html).not.toMatch(/\(1\/1\)|Yahoo #1/);
    expect(html).toContain(
      "<b>Actions for parents</b>\n• <b>Due 17 December 2026</b> · Return the student information form to the class teacher.",
    );
    expect(html).toContain(
      "• <b>5th Jan</b> · Mathematics CA syllabus for the upcoming assessment includes Unit 12 Probability and Unit 10 Graphs.",
    );
    expect(html).toContain(
      "• <b>05th to 07th January 2027</b> · Class photographs for Secondary grades (6 to 11). Wear formal school uniform and bring an ID card.\n\n•",
    );
    expect(html).toContain("<b>Wednesday, 27th Jan '27</b> ·");
  });

  it("keeps different dates and times in context and escapes source text", () => {
    const report = [
      "Upcoming events",
      "• Submit <Form A> by 3 February & attend the event on 6 February at 10:00.",
      "• Meet in Hall A on 5 February at 09:15.",
      "• Bring a pencil & ruler.",
    ].join("\n");
    const html = schoolDigestHtml("School mails (2/2)", report);
    expect(html).toContain(
      "Submit &lt;Form A&gt; by <b>3 February</b> &amp; attend the event on <b>6 February</b> at 10:00.",
    );
    expect(html).toContain("Meet in Hall A on <b>5 February</b> at 09:15.");
    expect(html).toContain("• Bring a pencil &amp; ruler.");
    expect(html).toContain("<b>School mails (2/2)</b>");
  });

  it("starts a continuation on a complete notice when possible", () => {
    const notice = "• " + "A".repeat(350) + "\n";
    const report =
      notice.repeat(4) + "• Bring a compass on 16 January. ".repeat(8).trim();
    const [first, second] = reportChunks(report);
    expect(first).toBe(notice.repeat(4));
    expect(second).toMatch(/^• Bring a compass/);
  });
});
