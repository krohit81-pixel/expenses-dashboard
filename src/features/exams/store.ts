import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/service";
import { OWNER_USER_ID } from "@/lib/owner";
import { paperIdentity, type Metadata } from "./model";
import {
  attemptColumns,
  type Document,
  type FullAttempt,
  type Paper,
} from "./records";

type Tables = {
  exam_papers: Paper & { user_id: string; identity: string };
  exam_documents: Document & { user_id: string; object_key: string };
  exam_attempts: FullAttempt & { user_id: string; work_key: string | null };
};
type ExamDB = {
  finance: {
    Tables: {
      [K in keyof Tables]: {
        Row: Tables[K];
        Insert: Partial<Tables[K]>;
        Update: Partial<Tables[K]>;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};
export const examDb = () =>
  createServiceClient() as unknown as SupabaseClient<ExamDB, "finance">;
export const examBucket = "atlas-exams";
export const stagingBucket = "atlas-exam-staging";
export const owner = OWNER_USER_ID;
export const documentColumns =
  "id,paper_id,kind,slot,filename,source_path,source_collection,content_type,sha256,size_bytes,created_at,archived";
export const paperColumns =
  "id,curriculum,qualification,subject_code,subject,year,session,paper,variant,duration_minutes,maximum_marks,archived";
export const studentAttemptColumns =
  `${attemptColumns},ink,question_id,mark_scheme_id,insert_ids,work_type` as const;
export async function storeObject(bytes: Uint8Array, type: string) {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const objectKey = `${owner}/${sha256}`;
  const { error } = await examDb()
    .storage.from(examBucket)
    .upload(objectKey, bytes, {
      contentType: type,
      cacheControl: "0",
      upsert: false,
    });
  if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  return { sha256, objectKey };
}

export async function associateDocument(
  metadata: Metadata,
  doc: {
    sha256: string;
    objectKey: string;
    size: number;
    type: string;
    path: string;
    sourceCollection: string | null;
  },
) {
  const db = examDb();
  const { kind, slot, ...fields } = metadata;
  const identity = paperIdentity(metadata);
  const entry = await db.from("exam_papers").upsert(
    {
      ...fields,
      identity,
      user_id: owner,
    },
    { onConflict: "user_id,identity", ignoreDuplicates: true },
  );
  if (entry.error) throw entry.error;
  const { data: paper, error } = await db
    .from("exam_papers")
    .select("id")
    .eq("user_id", owner)
    .eq("identity", identity)
    .single();
  if (error) throw error;
  const existing = await db
    .from("exam_documents")
    .select("id,archived")
    .eq("user_id", owner)
    .eq("paper_id", paper.id)
    .eq("kind", kind)
    .eq("slot", slot)
    .eq("sha256", doc.sha256)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data)
    return { paperId: paper.id, id: existing.data.id, duplicate: true };
  const added = await db
    .from("exam_documents")
    .upsert(
      {
        user_id: owner,
        paper_id: paper.id,
        kind,
        slot,
        sha256: doc.sha256,
        object_key: doc.objectKey,
        content_type: doc.type,
        size_bytes: doc.size,
        source_path: doc.path,
        filename: doc.path.split("/").at(-1),
        source_collection: doc.sourceCollection,
      },
      {
        onConflict: "user_id,paper_id,kind,slot,sha256",
        ignoreDuplicates: true,
      },
    )
    .select("id")
    .maybeSingle();
  if (added.error) throw added.error;
  return {
    paperId: paper.id,
    id: added.data?.id ?? null,
    duplicate: !added.data,
  };
}

export function currentDocuments<
  T extends Pick<Document, "kind" | "slot" | "archived">,
>(newestFirst: T[]) {
  const slots = new Set<string>();
  return newestFirst.filter((doc) => {
    if (doc.archived) return false;
    const key =
      doc.kind === "QP" || doc.kind === "MS"
        ? doc.kind
        : `${doc.kind}:${doc.slot}`;
    if (slots.has(key)) return false;
    slots.add(key);
    return true;
  });
}

export async function rows<T>(
  read: (
    lo: number,
    hi: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const items: T[] = [];
  for (let lo = 0; lo < 10000; lo += 200) {
    const { data, error } = await read(lo, lo + 199);
    if (error || !data) throw error || new Error("Catalogue unavailable");
    items.push(...data);
    if (data.length < 200) return items;
  }
  throw new Error("Catalogue retrieval limit exceeded.");
}
