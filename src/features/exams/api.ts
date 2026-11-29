import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { cookies } from "next/headers";
import {
  AHAANA_ACCESS_COOKIE_NAME,
  verifyAhaanaAccessToken,
} from "@/lib/ahaana-gate";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { attemptColumns } from "./records";
import {
  changeSchema,
  maxFileBytes,
  metadataSchema,
  safeArchivePath,
  secondsSpent,
  startSchema,
} from "./model";
import {
  associateDocument,
  currentDocuments,
  documentColumns,
  examBucket,
  examDb,
  owner,
  paperColumns,
  rows,
  stagingBucket,
  storeObject,
  studentAttemptColumns,
} from "./store";
import { validateBytes } from "./validate";

type Audience = "parent" | "student";
const json = (value: unknown, status = 200) =>
  NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (message: string, status = 400) =>
  json({ error: message }, status);
const idSchema = z.uuid();
const typeSchema = z.enum([
  "application/pdf",
  "text/plain",
  "image/png",
  "image/jpeg",
]);
const fileInput = z.object({
  type: typeSchema,
  size: z.number().int().min(1).max(maxFileBytes),
  path: z.string().refine(safeArchivePath),
});
const finalInput = fileInput.extend({
  ticket: z.uuid(),
  metadata: metadataSchema.optional(),
  sourceCollection: z.string().trim().max(300).nullish(),
});
const editPaper = z.object({
  duration_minutes: z.number().int().min(1).max(600).nullable(),
  maximum_marks: z.number().int().min(1).max(1000).nullable(),
  archived: z.boolean(),
});
const correction = z.object({
  metadata: metadataSchema,
  archiveOriginal: z.boolean().default(true),
});

async function body(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 3800000) throw new Error("Too large");
  return JSON.parse(raw) as unknown;
}

async function authorized(audience: Audience) {
  const jar = await cookies();
  return audience === "student"
    ? verifyAhaanaAccessToken(jar.get(AHAANA_ACCESS_COOKIE_NAME)?.value)
    : verifyAccessToken(jar.get(ACCESS_COOKIE_NAME)?.value);
}

async function library(audience: Audience) {
  const db = examDb();
  const [papers, documents, attempts] = await Promise.all([
    rows((lo, hi) => {
      const query = db
        .from("exam_papers")
        .select(paperColumns)
        .eq("user_id", owner);
      return query.order("id").range(lo, hi);
    }),
    rows((lo, hi) =>
      db
        .from("exam_documents")
        .select(documentColumns)
        .eq("user_id", owner)
        .order("created_at", { ascending: false })
        .order("id")
        .range(lo, hi),
    ),
    audience === "student"
      ? rows((lo, hi) =>
          db
            .from("exam_attempts")
            .select(attemptColumns)
            .eq("user_id", owner)
            .order("revised_at", { ascending: false })
            .order("id")
            .range(lo, hi),
        )
      : [],
  ]);
  const activeExamPapers = new Set(
    attempts
      .filter(
        (attempt) =>
          attempt.status === "in_progress" && attempt.mode === "exam",
      )
      .map((attempt) => attempt.paper_id),
  );
  const eligible = new Set(
    papers.filter((paper) => !paper.archived).map((paper) => paper.id),
  );
  const grouped = new Map<string, typeof documents>();
  for (const doc of documents) {
    const group = grouped.get(doc.paper_id) ?? [];
    group.push(doc);
    grouped.set(doc.paper_id, group);
  }
  const visible =
    audience === "parent"
      ? documents
      : [...grouped]
          .filter(([paper]) => eligible.has(paper))
          .flatMap(([, docs]) =>
            currentDocuments(docs).map((doc) => {
              const locked =
                doc.kind === "MS" && activeExamPapers.has(doc.paper_id);
              return {
                id: locked ? null : doc.id,
                paper_id: doc.paper_id,
                kind: doc.kind,
                filename: doc.filename,
                locked,
              };
            }),
          );
  return json({ papers, documents: visible, attempts });
}

async function getAttempt(id: string) {
  const { data, error } = await examDb()
    .from("exam_attempts")
    .select(`${studentAttemptColumns},work_key`)
    .eq("id", id)
    .eq("user_id", owner)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function attemptResponse(id: string) {
  const attempt = await getAttempt(id);
  if (!attempt) return fail("Attempt unavailable.", 404);
  const db = examDb();
  const { data: paper, error } = await db
    .from("exam_papers")
    .select(paperColumns)
    .eq("id", attempt.paper_id)
    .eq("user_id", owner)
    .single();
  if (error) throw error;
  const { work_key, ...visible } = attempt;
  return json({
    paper,
    attempt: {
      ...visible,
      hasWork: Boolean(work_key),
      mark_scheme_id:
        attempt.mode === "exam" && attempt.status === "in_progress"
          ? null
          : attempt.mark_scheme_id,
    },
  });
}

async function start(request: NextRequest) {
  const input = startSchema.parse(await body(request));
  const db = examDb();
  const { data: paper, error } = await db
    .from("exam_papers")
    .select(paperColumns)
    .eq("id", input.paperId)
    .eq("user_id", owner)
    .eq("archived", false)
    .maybeSingle();
  if (error) throw error;
  if (!paper) return fail("Paper unavailable.", 404);
  const docs = currentDocuments(
    await rows((lo, hi) =>
      db
        .from("exam_documents")
        .select(documentColumns)
        .eq("user_id", owner)
        .eq("paper_id", paper.id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(lo, hi),
    ),
  );
  const question = docs.find((doc) => doc.kind === "QP");
  if (!question)
    return fail("Add the question paper before starting an attempt.", 409);
  const minutes =
    input.minutes ??
    (input.mode === "exam" || input.timer ? paper.duration_minutes : null);
  if (input.mode === "exam" && !minutes)
    return fail("Choose an exam duration.");
  const now = new Date().toISOString();
  for (let retry = 0; retry < 3; retry++) {
    const last = await db
      .from("exam_attempts")
      .select("number")
      .eq("user_id", owner)
      .eq("paper_id", paper.id)
      .order("number", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last.error) throw last.error;
    const added = await db
      .from("exam_attempts")
      .insert({
        user_id: owner,
        paper_id: paper.id,
        question_id: question.id,
        mark_scheme_id: docs.find((doc) => doc.kind === "MS")?.id,
        insert_ids: docs
          .filter((doc) => doc.kind === "INSERT")
          .map((doc) => doc.id),
        number: (last.data?.number ?? 0) + 1,
        mode: input.mode,
        method: input.method,
        maximum_marks: paper.maximum_marks,
        duration_seconds: minutes ? minutes * 60 : null,
        timer_enabled: input.mode === "exam" || input.timer,
        running_since: now,
      })
      .select("id")
      .single();
    if (!added.error) return json(added.data, 201);
    if (added.error.code !== "23505") throw added.error;
  }
  return fail("Another attempt was just started. Try again.", 409);
}

async function change(request: NextRequest, id: string) {
  const input = changeSchema.parse(await body(request));
  const existing = await getAttempt(id);
  if (!existing) return fail("Attempt unavailable.", 404);
  if (input.revision !== existing.revision)
    return fail(
      "This attempt changed in another session. Reload before continuing.",
      409,
    );
  const active = existing.status === "in_progress";
  if (
    (input.action === "mark" && active) ||
    (input.action !== "mark" && !active)
  )
    return fail(
      "This action is unavailable at the current attempt stage.",
      409,
    );
  if (
    (input.action === "pause" || input.action === "resume") &&
    (existing.mode !== "practice" || !existing.timer_enabled)
  )
    return fail("The timer is unavailable for this attempt.", 409);
  const now = new Date();
  const elapsed = secondsSpent(
    existing.elapsed_seconds,
    existing.running_since,
    +now,
  );
  const values = {
    revision: existing.revision + 1,
    revised_at: now.toISOString(),
    ...(active && input.ink ? { ink: input.ink } : {}),
    ...(input.action === "pause" && existing.running_since
      ? { elapsed_seconds: elapsed, running_since: null }
      : {}),
    ...(input.action === "resume" && !existing.running_since
      ? { running_since: now.toISOString() }
      : {}),
    ...(input.action === "submit"
      ? {
          status: "submitted" as const,
          submitted_at: now.toISOString(),
          running_since: null,
          elapsed_seconds:
            existing.mode === "exam"
              ? Math.min(elapsed, existing.duration_seconds ?? elapsed)
              : elapsed,
        }
      : {}),
    ...(input.action === "mark"
      ? {
          status: "marked" as const,
          score: input.score,
          maximum_marks: input.maximum,
          notes: input.notes ?? "",
        }
      : {}),
  };
  const updated = await examDb()
    .from("exam_attempts")
    .update(values)
    .eq("id", id)
    .eq("user_id", owner)
    .eq("revision", input.revision)
    .select("id")
    .maybeSingle();
  if (updated.error) throw updated.error;
  if (!updated.data)
    return fail(
      "This attempt changed in another session. Reload before continuing.",
      409,
    );
  return attemptResponse(id);
}

async function serveFile(
  request: NextRequest,
  audience: Audience,
  id: string,
  attemptId?: string,
) {
  const db = examDb();
  const attempt = attemptId ? await getAttempt(attemptId) : null;
  if (attemptId && !attempt) return fail("Attempt unavailable.", 404);
  let key: string;
  let filename: string;
  if (attempt && id === "work") {
    if (!attempt.work_key || !attempt.work_name)
      return fail("No uploaded work.", 404);
    key = attempt.work_key;
    filename = attempt.work_name;
  } else {
    if (!idSchema.safeParse(id).success)
      return fail("Document unavailable.", 404);
    const { data: doc, error } = await db
      .from("exam_documents")
      .select("id,paper_id,kind,slot,archived,filename,object_key")
      .eq("id", id)
      .eq("user_id", owner)
      .maybeSingle();
    if (error) throw error;
    if (!doc) return fail("Document unavailable.", 404);
    if (audience === "student") {
      if (attempt) {
        const permissible =
          id === attempt.question_id ||
          attempt.insert_ids.includes(id) ||
          (id === attempt.mark_scheme_id &&
            (attempt.mode === "practice" || attempt.status !== "in_progress"));
        if (!permissible || doc.paper_id !== attempt.paper_id)
          return fail("Document unavailable.", 404);
      } else {
        const { data: paper, error: lookupError } = await db
          .from("exam_papers")
          .select("id")
          .eq("id", doc.paper_id)
          .eq("user_id", owner)
          .eq("archived", false)
          .maybeSingle();
        if (lookupError) throw lookupError;
        if (!paper || doc.archived) return fail("Document unavailable.", 404);
        const docs = currentDocuments(
          await rows((lo, hi) =>
            db
              .from("exam_documents")
              .select("id,kind,slot,archived")
              .eq("paper_id", doc.paper_id)
              .eq("user_id", owner)
              .order("created_at", { ascending: false })
              .order("id")
              .range(lo, hi),
          ),
        );
        if (!docs.some((current) => current.id === id))
          return fail("Document unavailable.", 404);
        if (doc.kind === "MS") {
          const { data: active, error: activeError } = await db
            .from("exam_attempts")
            .select("id")
            .eq("paper_id", doc.paper_id)
            .eq("user_id", owner)
            .eq("mode", "exam")
            .eq("status", "in_progress")
            .limit(1);
          if (activeError) throw activeError;
          if (active.length)
            return fail("Submit the exam to open its mark scheme.", 403);
        }
      }
    }
    key = doc.object_key;
    filename = doc.filename;
  }
  const signed = await db.storage
    .from(examBucket)
    .createSignedUrl(
      key,
      120,
      request.nextUrl.searchParams.has("download")
        ? { download: filename }
        : {},
    );
  if (signed.error) throw signed.error;
  return NextResponse.redirect(signed.data.signedUrl, {
    status: 303,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

async function upload(
  request: NextRequest,
  audience: Audience,
  action: string,
  target?: string,
) {
  if (audience === "student") {
    const attempt = target ? await getAttempt(target) : null;
    if (!attempt) return fail("Attempt unavailable.", 404);
    if (attempt.status === "in_progress")
      return fail("Submit the attempt before attaching completed work.", 409);
  }
  const input = (action === "ticket" ? fileInput : finalInput).parse(
    await body(request),
  );
  const allowed =
    audience === "parent"
      ? ["application/pdf", "text/plain"]
      : ["application/pdf", "image/png", "image/jpeg"];
  if (!allowed.includes(input.type)) return fail("Unsupported file type.");
  const store = examDb().storage.from(stagingBucket);
  const prefix = `${owner}/${audience}/${target ?? "library"}`;
  if (action === "ticket") {
    const ticket = randomUUID();
    const signed = await store.createSignedUploadUrl(`${prefix}/${ticket}`, {
      upsert: false,
    });
    if (signed.error) throw signed.error;
    return json({ ticket, url: signed.data.signedUrl });
  }
  const final = finalInput.parse(input);
  if (
    audience === "parent" &&
    (!final.metadata ||
      (final.type === "text/plain" && final.metadata.kind !== "INFO"))
  )
    return fail("Provide metadata for the uploaded document.");
  const stage = `${prefix}/${final.ticket}`;
  const file = await store.download(stage);
  if (file.error)
    return fail("Upload unavailable. Select your file again.", 404);
  {
    if (file.data.size !== final.size) {
      await store.remove([stage]);
      return fail("Uploaded file size does not match.");
    }
    const bytes = new Uint8Array(await file.data.arrayBuffer());
    try {
      await validateBytes(bytes, final.type);
    } catch (error) {
      await store.remove([stage]);
      return fail(error instanceof Error ? error.message : "Invalid file.");
    }
    const stored = await storeObject(bytes, final.type);
    const workName = final.path.split("/").at(-1)!;
    if (audience === "parent" && final.metadata) {
      const association = await associateDocument(final.metadata, {
        ...stored,
        size: bytes.length,
        type: final.type,
        path: final.path,
        sourceCollection: final.sourceCollection ?? null,
      });
      await store.remove([stage]);
      return json({ ...association, sha256: stored.sha256 });
    }
    const update = await examDb()
      .from("exam_attempts")
      .update({
        work_key: stored.objectKey,
        work_name: workName,
        work_type: final.type,
        revised_at: new Date().toISOString(),
      })
      .eq("user_id", owner)
      .eq("id", target!)
      .neq("status", "in_progress");
    if (update.error) throw update.error;
    await store.remove([stage]);
    return attemptResponse(target!);
  }
}

export async function examApi(
  request: NextRequest,
  segments: string[],
  audience: Audience,
) {
  if (!(await authorized(audience)))
    return fail("Sign in to access Exam Prep.", 401);
  const [area, id, operation, key] = segments;
  const db = examDb();
  try {
    if (request.method === "GET") {
      if (area === "library" && segments.length === 1)
        return await library(audience);
      if (
        area === "documents" &&
        idSchema.safeParse(id).success &&
        segments.length === 2
      )
        return await serveFile(request, audience, id);
      if (
        audience === "student" &&
        area === "attempts" &&
        idSchema.safeParse(id).success
      ) {
        if (segments.length === 2) return await attemptResponse(id);
        if (operation === "document" && segments.length === 4)
          return await serveFile(request, audience, key, id);
      }
      return fail("Resource unavailable.", 404);
    }
    if (request.headers.get("origin") !== request.nextUrl.origin)
      return fail("Origin not allowed.", 403);
    if (audience === "student" && area === "attempts") {
      if (request.method === "POST" && segments.length === 1)
        return await start(request);
      if (idSchema.safeParse(id).success) {
        if (request.method === "PATCH" && segments.length === 2)
          return await change(request, id);
        if (
          request.method === "POST" &&
          operation === "upload" &&
          segments.length === 4 &&
          ["ticket", "finish"].includes(key)
        )
          return await upload(request, audience, key, id);
      }
    }
    if (audience === "parent") {
      if (
        request.method === "POST" &&
        area === "upload" &&
        segments.length === 2 &&
        ["ticket", "finish"].includes(id)
      )
        return await upload(request, audience, id);
      if (
        request.method === "PATCH" &&
        segments.length === 2 &&
        idSchema.safeParse(id).success
      ) {
        if (area === "papers") {
          const update = await db
            .from("exam_papers")
            .update(editPaper.parse(await body(request)))
            .eq("id", id)
            .eq("user_id", owner)
            .select("id")
            .maybeSingle();
          if (update.error) throw update.error;
          return update.data
            ? json(update.data)
            : fail("Paper unavailable.", 404);
        }
        if (area === "documents") {
          const input = z
            .union([z.object({ archived: z.boolean() }), correction])
            .parse(await body(request));
          if ("metadata" in input) {
            const doc = await db
              .from("exam_documents")
              .select(
                "sha256,object_key,size_bytes,content_type,source_path,source_collection",
              )
              .eq("id", id)
              .eq("user_id", owner)
              .maybeSingle();
            if (doc.error) throw doc.error;
            if (!doc.data) return fail("Document unavailable.", 404);
            if (
              doc.data.content_type === "text/plain" &&
              input.metadata.kind !== "INFO"
            )
              return fail(
                "A text document can only be assessment information.",
              );
            const associated = await associateDocument(input.metadata, {
              sha256: doc.data.sha256,
              objectKey: doc.data.object_key,
              size: doc.data.size_bytes,
              type: doc.data.content_type,
              path: doc.data.source_path,
              sourceCollection: doc.data.source_collection,
            });
            if (input.archiveOriginal && associated.id !== id) {
              const archived = await db
                .from("exam_documents")
                .update({ archived: true })
                .eq("id", id)
                .eq("user_id", owner);
              if (archived.error) throw archived.error;
            }
            return json(associated);
          }
          const update = await db
            .from("exam_documents")
            .update(input)
            .eq("id", id)
            .eq("user_id", owner)
            .select("id")
            .maybeSingle();
          if (update.error) throw update.error;
          return update.data
            ? json(update.data)
            : fail("Document unavailable.", 404);
        }
      }
    }
    return fail("Resource unavailable.", 404);
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return fail("Check the supplied fields and try again.");
    // Keep content, object keys and credentials out of logs.
    console.error("Exam Prep request failed", area, request.method);
    return fail(
      "Exam Prep data is unavailable. Verify the database migration and try again.",
      503,
    );
  }
}
