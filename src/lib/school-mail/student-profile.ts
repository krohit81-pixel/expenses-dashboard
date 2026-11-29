/** Household preference shared by OCR and reports in this single-household app. */
export const SCHOOL_STUDENT = {
  name: "Ahaana Kohli",
  grade: "8",
  section: "B",
} as const;

export const STUDENT_READING_POLICY = `Household student: Ahaana Kohli, Grade 8B (also written Grade 8 B, Class VIII-B, Grade 8, Section B or CAIE LS Homeroom (8) B).
For multi-student notices, PTM/parent-teacher meetings, appointments and slot tables, locate her exact full name and confirm Grade 8B using that row or its table heading. Preserve the column headings and her entire contextual row together, including date, time, teacher, venue and parent instructions. Another student in 8B is not Ahaana; a matching first name alone is not enough. A different class, duplicate matching rows, missing class/name or unreadable cells require review. Never choose the nearest row or infer a missing slot.
Keep instructions applying to all parents and classwide 8B notices. Exclude other students' individual slots/details from facts and the report. Do not discard schoolwide updates, achievements or events just because they do not mention her. In an image transcription retain general text, headings and her relevant row; describe other student rows as omitted without transcribing their personal details. If her row continues across image sections, do not guess its identity from a neighbouring section.`;

export const hasStudentName = (text: string) =>
  /\bahaana[\s\u00a0]+kohli\b/i.test(text);
// Match explicit class labels anywhere, and bare section labels at the
// start of a line or in a table cell. Horizontal spacing keeps adjacent
// rows from being read as a single label.
function classEightSections(text: string): string[] {
  const labels = text.matchAll(
    /(?:\b(?:grade|class|homeroom)[ \t]*[:\-]?[ \t]*|(?:^|[|\n])[ \t]*)\(?(?:8|viii)[ \t]*[),\-–:]?[ \t]*(?:section[ \t]+)?([a-z])\b/gi,
  );
  const compact = text.matchAll(/\b(?:8|viii-)([a-z])\b/gi);
  return [...labels, ...compact].map((label) => label[1].toUpperCase());
}

export const hasStudentClass = (text: string) =>
  classEightSections(text).includes("B");

export const hasCompetingSection = (text: string) =>
  classEightSections(text).some((section) => section !== "B");

export function verifiedSectionLines(text: string, roster: boolean) {
  const shared: string[] = [];
  const applicable: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (hasCompetingSection(line)) continue;
    // A bare section heading does not establish which later lines belong to it.
    if (
      /^(?:(?:grade|class|homeroom)[ \t]+)?\(?(?:8|viii)[ \t]*[),\-–:]?[ \t]*(?:section[ \t]+)?[a-z][ \t:|.]*$/i.test(
        line,
      )
    )
      continue;
    if (
      /\b(?:all[ \t]+(?:grade|class)[ \t]+(?:8|viii)|(?:grade|class)[ \t]+(?:8|viii)[ \t]*[,:-]?[ \t]+all[ \t]+sections)\b/i.test(
        line,
      )
    )
      shared.push(line);
    else if (
      hasStudentClass(line) &&
      !hasConflictingClass(line) &&
      (!roster || hasStudentName(line))
    )
      applicable.push(line);
  }
  return { shared, applicable };
}

export const hasConflictingClass = (text: string) =>
  hasCompetingSection(text) ||
  [
    ...text.matchAll(
      /\b(?:grade|class|homeroom)[ \t]*[:\-]?[ \t]*\(?(\d{1,2}|[ivx]{1,5})(?:[a-z])?\b/gi,
    ),
  ].some((match) => !/^(8|viii)$/i.test(match[1]));

export function needsStudentSelection(text: string) {
  return /\bPTM\b|parent[\s-]*teacher|\b(?:appointment|time[\s-]*slot|slots)\b|\b(?:students?|pupils?)\b.{0,40}\b(?:names?|roll|schedule|marks|details)\b|\b(?:names?|roll)\b.{0,40}\b(?:students?|pupils?)\b|\bname\b.{0,60}\b(?:class|grade)\b.{0,60}\b(?:time|slot|roll|date)\b/i.test(
    text,
  );
}

/** Literal grounding cannot prove that the visual transcription was correct. */
export function validStudentEvidence(
  evidence: string | string[],
  source: string,
) {
  const quotes = Array.isArray(evidence) ? evidence : [evidence];
  const joined = quotes.join("\n");
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const timedRows = new Set(
    source
      .split(/\r?\n/)
      .filter(
        (row) =>
          hasStudentName(row) && /\b\d{1,2}(?::\d{2}|\s*[ap]m\b)/i.test(row),
      )
      .map(normalize),
  );
  return (
    quotes.length > 0 &&
    quotes.every(
      (quote) =>
        Boolean(quote.trim()) && normalize(source).includes(normalize(quote)),
    ) &&
    hasStudentName(joined) &&
    hasStudentClass(joined) &&
    !hasConflictingClass(joined) &&
    timedRows.size <= 1
  );
}
