"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { UploadCloud } from "lucide-react";
import { button, field, secondary, surface } from "./Library";
import { parentApi, requestJson, uploadBlob } from "./client";
import {
  checkpoint,
  classify,
  curriculum,
  kinds,
  metadataSchema,
  paperLabel,
  type Metadata,
} from "./model";
import type { Document, Paper } from "./records";

type QueueFile = {
  path: string;
  blob: Blob;
  metadata?: Metadata;
  original?: Document;
};
const defaults: Metadata = {
  curriculum,
  qualification: checkpoint,
  subject_code: "",
  subject: "",
  year: null,
  session: null,
  paper: null,
  variant: "",
  kind: "QP",
  slot: "",
};
type ReportLine = { path: string; status: string; sha256?: string };
function metadataFromForm(data: FormData) {
  const input = Object.fromEntries(data);
  return metadataSchema.parse({
    ...input,
    year: input.year ? Number(input.year) : null,
    session: input.session || null,
    paper: input.paper || null,
  });
}
function MetadataFields({ initial }: { initial: Metadata }) {
  const labels = {
    curriculum: "Curriculum",
    qualification: "Qualification",
    subject_code: "Subject code",
    subject: "Subject",
    year: "Year",
    session: "Session",
    paper: "Paper number",
    variant: "Variant",
    slot: "Insert or information identifier",
  } as const;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {Object.entries(labels).map(([key, label]) => (
        <label key={key} className="text-sm font-medium">
          {label}
          <input
            className={field + " mt-1"}
            name={key}
            type={key === "year" ? "number" : "text"}
            defaultValue={initial[key as keyof typeof labels] ?? ""}
            required={[
              "curriculum",
              "qualification",
              "subject_code",
              "subject",
            ].includes(key)}
          />
        </label>
      ))}
      <label className="text-sm font-medium">
        Document type
        <select
          className={field + " mt-1"}
          name="kind"
          defaultValue={initial.kind}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {
                {
                  QP: "Question paper",
                  MS: "Mark scheme",
                  INSERT: "Insert",
                  INFO: "Assessment information",
                }[kind]
              }
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function ParentLibrary() {
  const [data, setData] = useState<{
    papers: Paper[];
    documents: Document[];
  }>();
  const [queue, setQueue] = useState<QueueFile[]>([]);
  const [report, setReport] = useState<ReportLine[]>([]);
  const [edit, setEdit] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");

  const reload = useCallback(async () => {
    try {
      setData(await requestJson(parentApi + "/library"));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  async function stage(files: File[]) {
    setBusy(true);
    setError("");
    setEdit(undefined);
    const next: QueueFile[] = [];
    const lines: ReportLine[] = [];
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        try {
          const { archiveFiles } = await import("./archive");
          const fromZip: QueueFile[] = [];
          for await (const item of archiveFiles(file)) {
            if (item.blob)
              fromZip.push({
                path: item.path,
                blob: item.blob,
                metadata: classify(item.path),
              });
            else
              lines.push({
                path: item.path,
                status: "Skipped unsupported file",
              });
          }
          next.push(...fromZip);
          setSource((prior) => prior || file.name);
        } catch (err) {
          lines.push({ path: file.name, status: (err as Error).message });
        }
      } else if (/\.(?:pdf|txt)$/i.test(file.name)) {
        const normalized = new Blob([file], {
          type: /\.pdf$/i.test(file.name) ? "application/pdf" : "text/plain",
        });
        next.push({
          path: file.name,
          blob: normalized,
          metadata: classify(file.name),
        });
      } else
        lines.push({ path: file.name, status: "Skipped unsupported file" });
    }
    setQueue(next);
    setReport(lines);
    setBusy(false);
  }

  async function finish() {
    setBusy(true);
    setError("");
    const left: QueueFile[] = [];
    for (const file of queue) {
      if (!file.metadata) {
        left.push(file);
        continue;
      }
      try {
        const result = file.original
          ? await requestJson<{ duplicate: boolean }>(
              parentApi + "/documents/" + file.original.id,
              "PATCH",
              { metadata: file.metadata, archiveOriginal: true },
            )
          : await uploadBlob<{ duplicate: boolean; sha256: string }>(
              parentApi + "/upload",
              file.blob,
              file.path,
              file.metadata,
              source || undefined,
            );
        setReport((items) => [
          ...items,
          {
            path: file.path,
            status: result.duplicate ? "Duplicate" : "Imported",
            ...("sha256" in result && typeof result.sha256 === "string"
              ? { sha256: result.sha256 }
              : {}),
          },
        ]);
      } catch (err) {
        setReport((items) => [
          ...items,
          { path: file.path, status: (err as Error).message },
        ]);
        left.push(file);
      }
    }
    setQueue(left);
    setEdit(undefined);
    await reload();
    setBusy(false);
  }

  async function savePaper(
    event: FormEvent<HTMLFormElement>,
    id: string,
    archived: boolean,
  ) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(event.currentTarget);
    try {
      await requestJson(parentApi + "/papers/" + id, "PATCH", {
        duration_minutes: values.get("duration")
          ? Number(values.get("duration"))
          : null,
        maximum_marks: values.get("maximum")
          ? Number(values.get("maximum"))
          : null,
        archived,
      });
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="font-display text-3xl font-extrabold">
          Exam library management
        </h1>
        <p className="mt-1 text-ink-soft">
          Upload source files, fill gaps and correct catalogue entries.
        </p>
      </header>
      {error && (
        <p role="alert" className="text-negative">
          {error}
        </p>
      )}
      <section className={surface + " space-y-3"}>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <UploadCloud size={21} /> Add documents
        </h2>
        <label className="block text-sm font-semibold">
          Select PDFs, assessment text or a ZIP
          <input
            className={field + " mt-1"}
            type="file"
            accept=".pdf,.txt,.zip"
            multiple
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void stage(files);
            }}
          />
        </label>
        <label className="block text-sm">
          Source reference (optional)
          <input
            className={field + " mt-1"}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            maxLength={300}
            placeholder="Archive name, shared folder or source URL"
          />
        </label>
        {!!queue.length && (
          <ul className="space-y-2">
            {queue.map((item, index) => (
              <li
                key={`${item.path}:${index}`}
                className="rounded-xl border border-line p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="break-all text-sm">{item.path}</strong>
                    <p className="text-sm text-ink-soft">
                      {item.metadata
                        ? `${paperLabel(item.metadata)} · ${item.metadata.kind}`
                        : "Needs document metadata"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={secondary}
                    disabled={busy}
                    onClick={() => setEdit(edit === index ? undefined : index)}
                  >
                    Edit metadata
                  </button>
                </div>
                {edit === index && (
                  <form
                    className="mt-3 space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setError("");
                      try {
                        const metadata = metadataFromForm(
                          new FormData(event.currentTarget),
                        );
                        setQueue(
                          queue.map((file, i) =>
                            i === index ? { ...file, metadata } : file,
                          ),
                        );
                        setEdit(undefined);
                      } catch {
                        setError(
                          "Check subject code, year, session and paper fields.",
                        );
                      }
                    }}
                  >
                    <MetadataFields initial={item.metadata ?? defaults} />
                    <button className={secondary}>Apply metadata</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        <button
          className={button}
          disabled={busy || !queue.some((file) => file.metadata)}
          onClick={() => void finish()}
        >
          {busy ? "Working…" : "Import classified documents"}
        </button>
        <p className="text-sm text-ink-soft">
          Files up to 25 MB. ZIPs up to 250 MB, 300 entries and 500 MB expanded.
          Originals are kept privately.
        </p>
        {!!report.length && (
          <details open>
            <summary className="font-semibold">
              Import report ·{" "}
              {report.filter((line) => line.status === "Imported").length}{" "}
              imported ·{" "}
              {report.filter((line) => line.status === "Duplicate").length}{" "}
              duplicates
            </summary>
            <ul className="my-2 max-h-72 space-y-1 overflow-auto text-sm">
              {report.map((line, i) => (
                <li key={i}>
                  <strong>{line.path}</strong> · {line.status}
                  {line.sha256 && (
                    <code className="block break-all text-xs text-ink-soft">
                      SHA-256 {line.sha256}
                    </code>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <section className={surface + " space-y-3"}>
        <h2 className="font-display text-xl font-bold">Catalogue</h2>
        <label className="block text-sm font-semibold">
          Find a paper
          <input
            className={field + " mt-1"}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {!data && <p role="status">Waiting for the library.</p>}
        {data?.papers
          .filter((paper) =>
            `${paperLabel(paper)} ${paper.subject_code}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .sort((a, b) => paperLabel(a).localeCompare(paperLabel(b)))
          .map((paper) => {
            const docs = data.documents.filter(
              (doc) => doc.paper_id === paper.id,
            );
            const active = docs.filter((doc) => !doc.archived);
            const missing = paper.paper
              ? ["QP", "MS"].filter(
                  (kind) => !active.some((document) => document.kind === kind),
                )
              : [];
            return (
              <details
                key={paper.id}
                className="rounded-xl border border-line p-3"
              >
                <summary className="cursor-pointer font-semibold">
                  {paperLabel(paper)}
                  {paper.archived ? " · Archived" : ""}
                  {missing.length ? ` · Missing ${missing.join(", ")}` : ""}
                </summary>
                <form
                  className="my-3 flex flex-wrap items-end gap-3"
                  onSubmit={(event) =>
                    void savePaper(
                      event,
                      paper.id,
                      (
                        event.nativeEvent as SubmitEvent
                      ).submitter?.getAttribute("value") === "archive"
                        ? !paper.archived
                        : paper.archived,
                    )
                  }
                >
                  <label className="text-sm">
                    Verified minutes
                    <input
                      name="duration"
                      type="number"
                      min={1}
                      max={600}
                      defaultValue={paper.duration_minutes ?? ""}
                      className={field + " mt-1"}
                    />
                  </label>
                  <label className="text-sm">
                    Verified maximum marks
                    <input
                      name="maximum"
                      type="number"
                      min={1}
                      max={1000}
                      defaultValue={paper.maximum_marks ?? ""}
                      className={field + " mt-1"}
                    />
                  </label>
                  <button className={secondary} disabled={busy}>
                    Save details
                  </button>
                  <button className={secondary} value="archive" disabled={busy}>
                    {paper.archived ? "Restore paper" : "Archive paper"}
                  </button>
                </form>
                <ul className="divide-y divide-line">
                  {docs.map((doc) => (
                    <li
                      key={doc.id}
                      className="flex flex-wrap items-center gap-2 py-2 text-sm"
                    >
                      <a
                        href={parentApi + "/documents/" + doc.id}
                        className="mr-auto break-all underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        {doc.kind} · {doc.filename}
                        {doc.archived ? " (archived)" : ""}
                      </a>
                      <button
                        className={secondary}
                        disabled={busy}
                        onClick={() => {
                          const {
                            id: _id,
                            duration_minutes: _d,
                            maximum_marks: _m,
                            archived: _a,
                            ...values
                          } = paper;
                          void [_id, _d, _m, _a];
                          setQueue([
                            {
                              path: doc.source_path,
                              blob: new Blob(),
                              original: doc,
                              metadata: {
                                ...values,
                                kind: doc.kind,
                                slot: doc.slot,
                              },
                            },
                          ]);
                          setEdit(0);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        Correct association
                      </button>
                      <button
                        className={secondary}
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await requestJson(
                              parentApi + "/documents/" + doc.id,
                              "PATCH",
                              { archived: !doc.archived },
                            );
                            await reload();
                          } catch (err) {
                            setError((err as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {doc.archived ? "Restore version" : "Archive version"}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
      </section>
    </div>
  );
}
