import { z } from "zod";

export const curriculum = "Cambridge";
export const checkpoint = "Lower Secondary Checkpoint";
export const subjects = {
  "0862": "Mathematics",
  "0893": "Science",
  "0861": "English",
  "1129": "Global Perspectives",
} as const;
export const kinds = ["QP", "MS", "INSERT", "INFO"] as const;
export const metadataSchema = z
  .object({
    curriculum: z.string().trim().min(1).max(80),
    qualification: z.string().trim().min(1).max(80),
    subject_code: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{2,16}$/i),
    subject: z.string().trim().min(1).max(80),
    year: z.number().int().min(1990).max(2100).nullable(),
    session: z.string().trim().min(1).max(40).nullable(),
    paper: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{1,20}$/i)
      .nullable(),
    variant: z.string().trim().max(20),
    kind: z.enum(kinds),
    slot: z.string().trim().max(80),
  })
  .refine(
    (value) =>
      value.kind === "INFO" ||
      Boolean(value.year && value.session && value.paper),
    {
      message:
        "Year, session and paper number are required for exam papers, inserts and mark schemes.",
    },
  );
export type Metadata = z.infer<typeof metadataSchema>;
export function paperIdentity(value: Metadata) {
  return JSON.stringify(
    [
      value.curriculum,
      value.qualification,
      value.subject_code,
      value.year,
      value.session,
      value.paper,
      value.variant,
    ].map((part) =>
      typeof part === "string" ? part.toLowerCase().trim() : part,
    ),
  );
}
export const subjectLabel = (code: string) =>
  subjects[code as keyof typeof subjects];
export const paperLabel = (paper: {
  subject: string;
  year: number | null;
  session: string | null;
  paper: string | null;
  variant: string;
}) =>
  [
    paper.subject,
    paper.session,
    paper.year,
    paper.paper ? `Paper ${paper.paper}` : "Assessment information",
    paper.variant,
  ]
    .filter(Boolean)
    .join(" · ");

export function safeArchivePath(path: string) {
  return (
    path.length <= 700 &&
    !/[\u0000-\u001f\\]/.test(path) &&
    !/^(?:\/|[a-z]:)/i.test(path) &&
    !path.split("/").some((part) => part === "." || part === ".." || !part)
  );
}

export function classify(path: string): Metadata | undefined {
  if (!safeArchivePath(path)) return;
  const filename = path.split("/").at(-1)!;
  const match =
    /^(\d{4})[_ -](20\d{2})[_ -]([a-z]+)[_ -]P(?:APER)?0?(\d+)([a-z])?[_ -](QP|MS|INSERT)(?:[_ -]([a-z0-9-]+))?\.pdf$/i.exec(
      filename,
    );
  const qualification = /\bigcse\b/i.test(path) ? "IGCSE" : checkpoint;
  let identity = match?.slice(1);
  if (!identity) {
    const paper =
      /^P(?:APER)?0?(\d+)([a-z])?[_ -](QP|MS|INSERT)(?:[_ -]([a-z0-9-]+))?\.pdf$/i.exec(
        filename,
      );
    const parts = path.split("/").slice(0, -1);
    const year = parts.find((part) => /^20\d{2}$/.test(part));
    const session = parts.find((part) =>
      /^(?:march|april|may|june|october|november)$/i.test(part),
    );
    const code = Object.entries(subjects).find(([code, subject]) =>
      parts.some(
        (part) =>
          part.includes(code) || part.toLowerCase() === subject.toLowerCase(),
      ),
    )?.[0];
    if (paper && year && session && code)
      identity = [code, year, session, ...paper.slice(1)];
  }
  if (identity) {
    const [code, year, session, paper, variant, kind, slot] = identity;
    return {
      curriculum,
      qualification,
      subject_code: code,
      subject: subjectLabel(code) || code,
      year: Number(year),
      session: session[0].toUpperCase() + session.slice(1).toLowerCase(),
      paper: String(Number(paper)),
      variant: variant?.toUpperCase() || "",
      kind: kind.toUpperCase() as Metadata["kind"],
      slot: slot?.toLowerCase() || "",
    };
  }
  if (
    /\.(?:txt|pdf)$/i.test(filename) &&
    /global[ _-]*perspectives|\b1129\b/i.test(path)
  )
    return {
      curriculum,
      qualification,
      subject_code: "1129",
      subject: subjects["1129"],
      year: null,
      session: null,
      paper: null,
      variant: "",
      kind: "INFO",
      slot: filename.toLowerCase().slice(0, 80),
    };
}

const pointSchema = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);
const strokeSchema = z.object({
  color: z.enum(["#18294a", "#175abe", "#bc3041", "#127154"]),
  width: z.number().min(0.0005).max(0.024),
  points: z.array(pointSchema).min(1).max(5000),
});
export const inkSchema = z
  .record(z.string().regex(/^[1-9]\d{0,2}$/), z.array(strokeSchema).max(1800))
  .refine(
    (pages) =>
      Object.values(pages)
        .flat()
        .reduce((sum, stroke) => sum + stroke.points.length, 0) <= 90000,
  );
export type Ink = z.infer<typeof inkSchema>;
export type Stroke = z.infer<typeof strokeSchema>;

export const practiceMethods = ["digital", "paper", "notebook"] as const;
export const startSchema = z.object({
  paperId: z.uuid(),
  mode: z.enum(["practice", "exam"]),
  method: z.enum(practiceMethods),
  minutes: z.number().int().min(1).max(600).nullable(),
  timer: z.boolean(),
});
export const changeSchema = z
  .object({
    revision: z.number().int().min(0),
    action: z.enum(["save", "pause", "resume", "submit", "mark"]),
    ink: inkSchema.optional(),
    score: z.number().int().min(0).max(1000).optional(),
    maximum: z.number().int().min(1).max(1000).optional(),
    notes: z.string().max(3000).optional(),
  })
  .refine(
    (value) =>
      value.action !== "mark" ||
      (value.score !== undefined &&
        value.maximum !== undefined &&
        value.score <= value.maximum),
  );

export const maxFileBytes = 25 * 1024 * 1024;
export function secondsSpent(
  seconds: number,
  since: string | null,
  now: number,
) {
  return (
    seconds +
    (since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) : 0)
  );
}
export const percentage = (score: number, maximum: number) =>
  Math.round((score * 1000) / maximum) / 10;
