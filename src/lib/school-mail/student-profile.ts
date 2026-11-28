/** Household preference shared by OCR and reports in this single-household app. */
export const SCHOOL_STUDENT = {
  name: "Ahaana Kohli",
  grade: "8",
  section: "B",
} as const;

export const STUDENT_READING_POLICY = `Household student: Ahaana Kohli, Grade 8B (also written Grade 8 B, Class VIII-B or CAIE LS Homeroom (8) B).
For multi-student notices, PTM/parent-teacher meetings, appointments and slot tables, locate her exact full name and confirm Grade 8B using that row or its table heading. Preserve the column headings and her entire contextual row together, including date, time, teacher, venue and parent instructions. Another student in 8B is not Ahaana; a matching first name alone is not enough. A different class, duplicate matching rows, missing class/name or unreadable cells require review. Never choose the nearest row or infer a missing slot.
Keep instructions applying to all parents and classwide 8B notices. Exclude other students' individual slots/details from facts and the report. Do not discard schoolwide updates, achievements or events just because they do not mention her. In an image transcription retain general text, headings and her relevant row; describe other student rows as omitted without transcribing their personal details. If her row continues across image sections, do not guess its identity from a neighbouring section.`;

export const hasStudentName = (text: string) =>
  /\bahaana[\s\u00a0]+kohli\b/i.test(text);
export const hasStudentClass = (text: string) =>
  /\b(?:8|viii)\s*[)\-–:]?\s*b\b/i.test(text);
export const hasConflictingClass = (text: string) => {
  const explicit = [
    ...text.matchAll(
      /\b(?:grade|class|homeroom)\s*[:\-]?\s*\(?(\d{1,2}|[ivx]{1,5})\s*[)\-–:]?\s*([a-z])?\b/gi,
    ),
  ];
  return explicit.some(
    (m) => !/^(8|viii)$/i.test(m[1]) || (m[2] && m[2].toUpperCase() !== "B"),
  );
};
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
