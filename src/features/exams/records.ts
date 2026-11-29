import type { Ink, Metadata } from "./model";

export type Paper = Omit<Metadata, "kind" | "slot"> & {
  id: string;
  duration_minutes: number | null;
  maximum_marks: number | null;
  archived: boolean;
};
export type Document = {
  id: string;
  paper_id: string;
  kind: Metadata["kind"];
  slot: string;
  filename: string;
  source_path: string;
  source_collection: string | null;
  content_type: string;
  sha256: string;
  size_bytes: number;
  created_at: string;
  archived: boolean;
};
export type Attempt = {
  id: string;
  paper_id: string;
  number: number;
  status: "in_progress" | "submitted" | "marked";
  mode: "exam" | "practice";
  method: "digital" | "paper" | "notebook";
  started_at: string;
  submitted_at: string | null;
  revised_at: string;
  timer_enabled: boolean;
  running_since: string | null;
  duration_seconds: number | null;
  elapsed_seconds: number;
  revision: number;
  score: number | null;
  maximum_marks: number | null;
  notes: string;
  work_name: string | null;
};
export type FullAttempt = Attempt & {
  ink: Ink;
  question_id: string;
  mark_scheme_id: string | null;
  insert_ids: string[];
  work_type: string | null;
};
export const attemptColumns =
  "id,paper_id,number,status,mode,method,started_at,submitted_at,revised_at,running_since,timer_enabled,duration_seconds,elapsed_seconds,revision,score,maximum_marks,notes,work_name";

export type StudentLibrary = {
  papers: Paper[];
  documents: (Pick<Document, "kind" | "paper_id" | "filename"> & {
    id: string | null;
    locked: boolean;
  })[];
  attempts: Attempt[];
};
export type AttemptView = {
  paper: Paper;
  attempt: FullAttempt & { hasWork: boolean };
};
