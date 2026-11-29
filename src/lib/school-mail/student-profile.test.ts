import { describe, expect, it } from "vitest";
import {
  hasStudentClass,
  hasStudentName,
  validStudentEvidence,
  needsStudentSelection,
} from "./student-profile";
import {
  buildReport,
  combineEmails,
  dailyWindow,
  parseReportItems,
  SCHOOL_REPORT_JSON_SCHEMA,
} from "./report";
import { IMAGE_READING_PROMPT } from "./vision";
import type { SchoolEmail } from "./reader";
const row = "Ahaana Kohli | Grade 8B | 10:30 am | Room 12";
const other = "Riya Sharma | Grade 8B | 10:00 am | Room 12";
const general = "All parents should bring the school ID.";
const mail: SchoolEmail = {
  id: "ptm",
  address: "school@example.test",
  sender: "School",
  subject: "Parent-teacher meeting slots",
  receivedAt: null,
  unread: true,
  bodyStatus: "complete",
  body: `${general}\nStudent name | Class | Time | Venue\n${other}\n${row}`,
  imageText: other,
  imageFacts: [{ kind: "event", text: other }],
};
const window = dailyWindow(new Date("2026-11-28T00:00:00Z"));
const item = {
  emailId: 1,
  category: "Actions for parents",
  summary: "Ahaana Kohli, Grade 8B: PTM at 10:30 am, Room 12.",
  audience: "student",
  evidence: row,
};
const parse = (value: object, source = mail) =>
  parseReportItems(
    JSON.stringify({ items: [value] }),
    combineEmails([source]),
  )[0];
describe("Ahaana school-mail preference", () => {
  it("ignores unused evidence on ordinary notices but retains strict summary and roster bounds", () => {
    const ordinary = {
      ...mail,
      subject: "School award",
      body: "School won an award.",
      imageText: undefined,
    };
    const longEvidence = Array.from({ length: 4 }, () => "x".repeat(1000));
    expect(
      parse(
        { ...item, summary: "School won an award.", evidence: longEvidence },
        ordinary,
      ).summary,
    ).toBe("School won an award.");
    expect(() =>
      parse({ ...item, summary: "x".repeat(351) }, ordinary),
    ).toThrow();
    expect(() => parse({ ...item, evidence: longEvidence })).toThrow();
  });
  it("grounds separate heading and student-row quotes without requiring intervening classmates", () => {
    const heading = "Grade 8B";
    const studentRow = "Ahaana Kohli | 10:30 am | Room 12";
    const source = `${heading}\n${other}\n${studentRow}`;
    expect(validStudentEvidence([heading, studentRow], source)).toBe(true);
    expect(validStudentEvidence([`${heading}${studentRow}`], source)).toBe(
      false,
    );
    expect(
      validStudentEvidence(
        [heading, studentRow.replace("10:30", "11:30")],
        source,
      ),
    ).toBe(false);
    expect(parse({ ...item, evidence: [row] }).summary).toContain("10:30");
  });
  it("keeps provider array constraints simple while preserving local report bounds", () => {
    expect(SCHOOL_REPORT_JSON_SCHEMA.properties.items).not.toHaveProperty(
      "maxItems",
    );
    expect(() =>
      parseReportItems(
        JSON.stringify({ items: Array.from({ length: 31 }, () => item) }),
        combineEmails([mail]),
      ),
    ).toThrow();
  });
  it.each([
    "Grade 8B",
    "Class 8 B",
    "Class VIII-B",
    "Homeroom (8) B",
    "Grade 8, Section B",
    "8 B",
    "8B",
  ])("recognizes %s", (text) => expect(hasStudentClass(text)).toBe(true));
  it.each(["Grade 8A", "Grade 18B", "Class 7B"])("rejects %s", (text) =>
    expect(hasStudentClass(text)).toBe(false),
  );
  it("requires her full name rather than another Ahaana or a name substring", () => {
    expect(hasStudentName("Ahaana Mehta")).toBe(false);
    expect(hasStudentName("Ahaana Kohlison")).toBe(false);
    expect(hasStudentName("AHAANA  KOHLI")).toBe(true);
  });
  it("keeps her exact matching row and retains general instructions separately", async () => {
    const result = await buildReport([mail], window, async (prompt) => {
      expect(prompt).toContain("Ahaana Kohli, Grade 8B");
      expect(prompt).toContain('"studentSelectionRequired":true');
      return JSON.stringify({
        items: [
          item,
          {
            ...item,
            audience: "schoolwide",
            evidence: general,
            summary: general,
          },
        ],
      });
    });
    expect(result).toContain("10:30 am");
    expect(result).toContain(general);
    expect(result).not.toContain("Riya Sharma");
    expect(result).not.toContain("10:00 am");
  });
  it.each([
    { ...item, evidence: other },
    { ...item, evidence: "Ahaana Kohli | Grade 8A | 10:30 am" },
    { ...item, evidence: "Ahaana Kohli | 10:30 am" },
    { ...item, evidence: "Ahaana Kohli | Grade 8B | 11:30 am" },
    { emailId: 1, category: "Upcoming events", summary: "PTM at 10:00 am" },
    { ...item, audience: "review", evidence: "" },
  ])(
    "flags unsupported or missing identity evidence instead of publishing a slot",
    (value) => {
      expect(parse(value).summary).toContain("need checking");
      expect(parse(value).summary).not.toContain("10:00");
    },
  );
  it("flags a conflicting class even when evidence also contains 8B", () => {
    const evidence = "Grade 8B\nAhaana Kohli | Class 8A | 10:30 am";
    expect(validStudentEvidence(evidence, evidence)).toBe(false);
  });
  it("recognizes roster column headings and rejects conflicting Roman/homeroom classes", () => {
    expect(needsStudentSelection("Name | Grade | Time")).toBe(true);
    for (const className of ["Class IX-A", "Homeroom (8) A"]) {
      const evidence = `Grade 8B\nAhaana Kohli | ${className} | 10:30 am`;
      expect(validStudentEvidence(evidence, evidence)).toBe(false);
    }
  });
  it("flags duplicate matching rows with different slots", () => {
    const source = {
      ...mail,
      body: `${row}\nAhaana Kohli | Grade 8B | 11:30 am | Room 12`,
    };
    expect(parse(item, source).summary).toContain("need checking");
  });
  it("accepts 8B classwide instructions without attributing an individual slot", () => {
    const evidence = "Grade 8B parents should bring notebooks.";
    expect(
      parse(
        { ...item, audience: "class", evidence, summary: evidence },
        { ...mail, body: evidence },
      ).summary,
    ).toBe(evidence);
  });
  it("uses full verified 8B rows, preserves shared Class 8 instructions, and withholds the wrong reminder", async () => {
    const right =
      "Grade 8, Section B | Workshop | 6 December 2026 | 10 am | Lab B";
    const wrong =
      "Grade 8A | Workshop | 5 December 2026 | 9 am | Lab A | Bring a calculator";
    const shared = "All Class 8 students should bring water.";
    const source = {
      ...mail,
      subject: "Workshop sections",
      body: `${wrong}\n${right}\n${shared}`,
      imageText: undefined,
      imageFacts: undefined,
    };
    const build = (reminder: object, evidence: string, summary = wrong) =>
      buildReport([source], window, async () =>
        JSON.stringify({
          items: [
            {
              emailId: 1,
              category: "Upcoming events",
              audience: "class",
              evidence: [evidence],
              summary,
              reminder,
            },
          ],
        }),
      );
    const incorrect = await build(
      {
        title: "Bring a calculator",
        date: "2026-12-05",
        time: "09:00",
        evidence: [wrong],
      },
      right,
    );
    expect(incorrect).toContain(right);
    expect(incorrect).toContain(shared);
    expect(incorrect).toContain("Needs manual review");
    expect(incorrect).not.toMatch(
      /5 December|9 am|Lab A|calculator|Create reminder:/,
    );

    const verified = await build(
      {
        title: "Workshop",
        date: "2026-12-06",
        time: "10:00",
        evidence: [right],
      },
      right,
      right,
    );
    expect(verified).toContain(
      "Create reminder: Workshop — 6 Dec 2026, 10:00 IST",
    );
    expect(verified).not.toContain("Needs manual review");

    const unsupported = await build(
      {
        title: "Workshop",
        date: "2026-12-05",
        time: "09:00",
        evidence: [wrong],
      },
      wrong,
    );
    expect(unsupported).toContain("Needs manual review");
    expect(unsupported).toContain(shared);
    expect(unsupported).not.toMatch(/Lab A|Create reminder:/);
  });
  it("keeps ordinary student enrolment instructions out of roster handling", async () => {
    const text =
      "Any student willing to enroll mid-term will be charged for the full term. Students should use their ID cards.";
    expect(needsStudentSelection(text)).toBe(false);
    const source = {
      ...mail,
      subject: "Cafeteria",
      body: text,
      imageText: text,
      imageFacts: [{ kind: "action" as const, text }],
    };
    const report = await buildReport([source], window, async () =>
      JSON.stringify({
        items: [
          {
            emailId: 1,
            category: "Actions for parents",
            summary: "Enrol for cafeteria services.",
          },
        ],
      }),
    );
    expect(report).toContain(text);
    expect(report).not.toContain("no unambiguous Ahaana");
  });
  it("does not drop general school news", async () => {
    const schoolwide = {
      ...mail,
      subject: "School achievements",
      body: "The school won an award.",
      imageText: undefined,
      imageFacts: undefined,
    };
    expect(needsStudentSelection(schoolwide.body)).toBe(false);
    const result = await buildReport([schoolwide], window, async () =>
      JSON.stringify({
        items: [
          {
            emailId: 1,
            category: "General notifications",
            summary: schoolwide.body,
          },
        ],
      }),
    );
    expect(result).toContain(schoolwide.body);
  });
  it("also applies the preference to primary and recovered image readings", () => {
    expect(IMAGE_READING_PROMPT).toContain("Ahaana Kohli, Grade 8B");
    expect(IMAGE_READING_PROMPT).toContain("do not guess its identity");
  });
});
