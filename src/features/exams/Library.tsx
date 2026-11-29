"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, ArrowRight, RotateCcw, FileText } from "lucide-react";
import { libraryPath, requestJson, studentApi } from "./client";
import { paperLabel, percentage, subjects } from "./model";
import { progress } from "./progress";
import type { StudentLibrary } from "./records";

export const surface = "rounded-2xl border border-line bg-surface p-5";
export const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50";
export const secondary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 font-semibold text-ink disabled:opacity-50";
export const field =
  "min-h-11 w-full rounded-xl border border-line bg-surface px-3 py-2 text-ink";
export const displayDate = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
  }).format(new Date(value));

export function useLibrary() {
  const [library, setLibrary] = useState<StudentLibrary>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    requestJson<StudentLibrary>(studentApi + "/library")
      .then((value) => {
        if (active) setLibrary(value);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);
  return { library, error };
}

export function ExamLibrary() {
  const { library, error } = useLibrary();
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  if (!library)
    return <p role="status">{error || "Loading your exam library…"}</p>;
  const stats = progress(library);
  const known = new Map<string, string>(Object.entries(subjects));
  for (const paper of library.papers)
    known.set(paper.subject_code, paper.subject);
  const latest = library.attempts.find(
    (attempt) => attempt.status === "in_progress",
  );
  const list = library.papers
    .filter((paper) => {
      if (paper.archived) return false;
      const status = stats.completed.has(paper.id)
        ? "Completed"
        : stats.inProgress.has(paper.id)
          ? "In progress"
          : "Not started";
      const pairs = {
        Curriculum: paper.curriculum,
        Qualification: paper.qualification,
        Subject: paper.subject_code,
        Year: String(paper.year ?? ""),
        Session: paper.session ?? "",
        Paper: paper.paper ?? "",
        Status: status,
      };
      return (
        Object.entries(pairs).every(
          ([key, value]) => !filters[key] || filters[key] === value,
        ) &&
        `${paperLabel(paper)} ${paper.subject_code} ${paper.qualification}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort(
      (a, b) =>
        b.year! - a.year! ||
        a.subject.localeCompare(b.subject) ||
        (a.paper ?? "").localeCompare(b.paper ?? ""),
    );
  const dimensions = {
    Curriculum: library.papers.map((p) => p.curriculum),
    Qualification: library.papers.map((p) => p.qualification),
    Subject: [...known.keys()],
    Year: library.papers
      .map((p) => String(p.year ?? ""))
      .sort()
      .reverse(),
    Session: library.papers.map((p) => p.session ?? ""),
    Paper: library.papers.map((p) => p.paper ?? ""),
    Status: ["Not started", "In progress", "Completed"],
  };
  const complete = [...stats.available].filter((id) =>
    stats.completed.has(id),
  ).length;
  const remaining = stats.available.size - complete;
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="rounded-3xl bg-accent p-6 text-white sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <BookOpen aria-hidden="true" className="mb-2" />
          <h1 className="font-display text-3xl font-extrabold">Exam Prep</h1>
          <p className="mt-2 text-sm">
            {complete} of {stats.available.size} papers completed · {remaining}{" "}
            remaining · {library.attempts.length} attempts
          </p>
        </div>
        {latest && (
          <Link
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 font-semibold text-slate-900 sm:mt-0"
            href={`${libraryPath}/attempt/${latest.id}`}
          >
            Continue last attempt <ArrowRight size={17} />
          </Link>
        )}
      </div>
      <section
        aria-label="Subjects"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {[...known].map(([code, subject]) => {
          const available = library.papers.filter(
            (p) => p.subject_code === code && stats.available.has(p.id),
          );
          const done = available.filter((p) =>
            stats.completed.has(p.id),
          ).length;
          const active = available.filter((p) =>
            stats.inProgress.has(p.id),
          ).length;
          return (
            <button
              key={code}
              type="button"
              aria-pressed={filters.Subject === code}
              className={surface + " text-left aria-pressed:border-accent"}
              onClick={() =>
                setFilters({
                  ...filters,
                  Subject: filters.Subject === code ? "" : code,
                })
              }
            >
              <span className="font-display font-bold text-ink">{subject}</span>
              <span className="mt-1 block text-xs text-ink-soft">
                {code} · {available.length} papers
              </span>
              <span className="mt-2 block text-xs text-ink-soft">
                {done} completed · {active} in progress ·{" "}
                {available.length - done} remaining
              </span>
            </button>
          );
        })}
      </section>
      <section className={surface}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">Paper library</h2>
          <button
            className={secondary}
            onClick={() => {
              setQuery("");
              setFilters({});
            }}
          >
            <RotateCcw size={16} /> Reset filters
          </button>
        </div>
        <label className="mt-4 block text-sm font-medium">
          Search papers
          <input
            type="search"
            className={field + " mt-1"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Try Mathematics, 0862 or April"
          />
        </label>
        <div className="my-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries(dimensions).map(([label, values]) => (
            <label key={label} className="text-sm font-medium">
              {label}
              <select
                className={field + " mt-1"}
                value={filters[label] || ""}
                onChange={(e) =>
                  setFilters({ ...filters, [label]: e.target.value })
                }
              >
                <option value="">All</option>
                {[...new Set(values.filter(Boolean))].map((value) => (
                  <option key={value} value={value}>
                    {label === "Subject" ? known.get(value) : value}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="divide-y divide-line">
          {!list.length && (
            <p className="py-3 text-ink-soft">
              {library.papers.length
                ? "No papers match these filters."
                : "Papers will appear after they are added to the library."}
            </p>
          )}
          {list.map((paper) => (
            <Link
              className="flex min-h-14 items-center justify-between gap-3 py-3"
              key={paper.id}
              href={`${libraryPath}/${paper.id}`}
            >
              <span className="flex items-center gap-3">
                <FileText className="shrink-0 text-accent" size={18} />
                <span>
                  <strong>{paperLabel(paper)}</strong>
                  <span className="block text-sm text-ink-soft">
                    {paper.qualification} ·{" "}
                    {stats.completed.has(paper.id)
                      ? "Completed"
                      : stats.inProgress.has(paper.id)
                        ? "In progress"
                        : stats.available.has(paper.id)
                          ? "Not started"
                          : "No question paper"}
                  </span>
                </span>
              </span>
              <ArrowRight className="shrink-0 text-ink-soft" size={17} />
            </Link>
          ))}
        </div>
      </section>
      <section className={surface}>
        <h2 className="font-display text-xl font-bold">Performance</h2>
        {stats.scored.length ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {[...known].flatMap(([code, name]) => {
              const scores = stats.scored
                .filter((score) =>
                  library.papers.some(
                    (paper) =>
                      paper.id === score.paper_id &&
                      paper.subject_code === code,
                  ),
                )
                .slice()
                .sort((a, b) => b.revised_at.localeCompare(a.revised_at));
              if (!scores.length) return [];
              return [
                <div key={code} className="rounded-xl bg-bg p-4">
                  <h3 className="font-bold">{name}</h3>
                  <p className="mt-1 text-sm text-ink-soft">
                    Latest {scores[0].percent}% · Best{" "}
                    {Math.max(...scores.map((score) => score.percent))}%
                  </p>
                  <ol
                    aria-label={`${name} recent scores, oldest first`}
                    className="mt-3 flex min-h-20 items-end gap-2"
                  >
                    {scores
                      .slice(0, 6)
                      .reverse()
                      .map((score) => (
                        <li
                          key={score.id}
                          className="flex flex-1 flex-col justify-end gap-1 text-center text-xs"
                        >
                          <span>{score.percent}%</span>
                          <span
                            className="rounded-t bg-accent"
                            style={{
                              height: `${Math.max(2, score.percent * 0.55)}px`,
                            }}
                          />
                        </li>
                      ))}
                  </ol>
                </div>,
              ];
            })}
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">
            Your scores will appear after you mark an attempt.
          </p>
        )}
      </section>
      <section className={surface}>
        <h2 className="font-display text-xl font-bold">Recent activity</h2>
        {!library.attempts.length && (
          <p className="mt-2 text-sm text-ink-soft">
            Start a paper to see your activity here.
          </p>
        )}
        {library.attempts.slice(0, 8).map((attempt) => (
          <Link
            key={attempt.id}
            href={`${libraryPath}/attempt/${attempt.id}`}
            className="block border-b border-line py-3 last:border-0"
          >
            <strong>
              {library.papers.find((paper) => paper.id === attempt.paper_id)
                ?.subject ?? "Archived paper"}{" "}
              · Attempt {attempt.number}
            </strong>
            <span className="block text-sm text-ink-soft">
              {displayDate(attempt.revised_at)} ·{" "}
              {attempt.status.replace("_", " ")}
              {attempt.score !== null && attempt.maximum_marks
                ? ` · ${attempt.score}/${attempt.maximum_marks}`
                : ""}
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}

export function PaperDetail({ id }: { id: string }) {
  const { library, error } = useLibrary();
  const router = useRouter();
  const [mode, setMode] = useState<"practice" | "exam">("practice");
  const [method, setMethod] = useState("digital");
  const [timer, setTimer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!library) return <p role="status">{error || "Loading paper…"}</p>;
  const paper = library.papers.find((entry) => entry.id === id);
  if (!paper || paper.archived)
    return (
      <p>
        Paper unavailable.{" "}
        <Link className="underline" href={libraryPath}>
          Return to the library
        </Link>
      </p>
    );
  const docs = library.documents.filter((entry) => entry.paper_id === id);
  const attempts = library.attempts.filter(
    (attempt) => attempt.paper_id === id,
  );
  const question = docs.some((doc) => doc.kind === "QP");
  const mark = docs.find((doc) => doc.kind === "MS");
  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const minutes = new FormData(event.currentTarget).get("minutes");
    setBusy(true);
    setProblem("");
    try {
      const created = await requestJson<{ id: string }>(
        studentApi + "/attempts",
        "POST",
        {
          paperId: id,
          mode,
          method,
          timer,
          minutes: minutes ? Number(minutes) : null,
        },
      );
      router.push(`${libraryPath}/attempt/${created.id}`);
    } catch (err) {
      setProblem((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link className="text-accent underline" href={libraryPath}>
        Back to the library
      </Link>
      <section className={surface}>
        <h1 className="font-display text-2xl font-extrabold">
          {paperLabel(paper)}
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          {paper.curriculum} · {paper.qualification} · {paper.subject_code}
        </p>
        {paper.paper && (
          <p className="mt-1 text-sm">
            Duration{" "}
            {paper.duration_minutes
              ? `${paper.duration_minutes} min`
              : "unverified"}{" "}
            · Maximum marks {paper.maximum_marks ?? "unverified"}
          </p>
        )}
        <ul className="mt-4 space-y-2">
          {docs.map((doc) => (
            <li
              key={doc.id ?? doc.filename}
              className="flex flex-wrap items-center gap-2"
            >
              <span className="mr-auto text-sm">
                <strong>
                  {
                    {
                      QP: "Question paper",
                      MS: "Mark scheme",
                      INSERT: "Insert",
                      INFO: "Assessment information",
                    }[doc.kind]
                  }
                </strong>{" "}
                · {doc.filename}
              </span>
              {doc.id ? (
                <>
                  <a
                    className={secondary}
                    href={`${studentApi}/documents/${doc.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View / print
                  </a>
                  <a
                    className={secondary}
                    href={`${studentApi}/documents/${doc.id}?download=1`}
                  >
                    Download
                  </a>
                </>
              ) : (
                <span className="text-sm text-ink-soft">
                  Available after submission
                </span>
              )}
            </li>
          ))}
        </ul>
        {paper.paper && (
          <p className="mt-2 text-sm text-ink-soft">
            {!question && "Question paper missing. "}
            {!mark && "Mark scheme missing. "}
            {!docs.some((doc) => doc.kind === "INSERT") && "No insert listed."}
          </p>
        )}
      </section>
      {question && (
        <form className={surface + " space-y-4"} onSubmit={start}>
          <h2 className="font-display text-xl font-bold">Start an attempt</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              Mode
              <select
                className={field + " mt-1"}
                value={mode}
                onChange={(event) => setMode(event.target.value as typeof mode)}
              >
                <option value="practice">Practice</option>
                <option value="exam">Exam</option>
              </select>
            </label>
            <label>
              Work on
              <select
                className={field + " mt-1"}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="digital">iPad with Apple Pencil</option>
                <option value="paper">Printed paper</option>
                <option value="notebook">Separate notebook</option>
              </select>
            </label>
          </div>
          {mode === "practice" && (
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={timer}
                onChange={(e) => setTimer(e.target.checked)}
              />{" "}
              Use a timer
            </label>
          )}
          {(mode === "exam" || timer) && (
            <label className="block max-w-60">
              Duration in minutes
              <input
                key={mode}
                name="minutes"
                type="number"
                min={1}
                max={600}
                required={mode === "exam" && !paper.duration_minutes}
                defaultValue={paper.duration_minutes ?? ""}
                className={field + " mt-1"}
              />
            </label>
          )}
          {mode === "exam" && (
            <p className="text-sm text-ink-soft">
              The countdown continues if you close Safari. The mark scheme opens
              after you submit.
            </p>
          )}
          <button className={button} disabled={busy}>
            {busy ? "Starting…" : "Start attempt"}
          </button>
          {problem && (
            <p role="alert" className="text-negative">
              {problem}
            </p>
          )}
        </form>
      )}
      <section className={surface}>
        <h2 className="font-display text-xl font-bold">Previous attempts</h2>
        {!attempts.length && (
          <p className="mt-2 text-ink-soft">No attempts yet.</p>
        )}
        {attempts.map((attempt) => (
          <Link
            className="block border-b border-line py-3 last:border-0"
            key={attempt.id}
            href={`${libraryPath}/attempt/${attempt.id}`}
          >
            <strong>Attempt {attempt.number}</strong> ·{" "}
            {attempt.status.replace("_", " ")} ·{" "}
            {displayDate(attempt.started_at)}
            {attempt.score !== null &&
              attempt.maximum_marks &&
              ` · ${attempt.score}/${attempt.maximum_marks} (${percentage(attempt.score, attempt.maximum_marks)}%)`}
          </Link>
        ))}
      </section>
    </div>
  );
}
