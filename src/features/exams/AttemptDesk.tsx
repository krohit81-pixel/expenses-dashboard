"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Clock3, Save, ArrowLeft } from "lucide-react";
import { button, displayDate, field, secondary, surface } from "./Library";
import { libraryPath, requestJson, studentApi, uploadBlob } from "./client";
import {
  inkSchema,
  paperLabel,
  percentage,
  secondsSpent,
  type Ink,
} from "./model";
import type { AttemptView } from "./records";

const PdfDesk = dynamic(
  () => import("./PdfDesk").then((module) => module.PdfDesk),
  { ssr: false },
);
const noInk: Ink = {};
const storageKey = (id: string) => `atlas-exam-ink-v1:${id}`;
type SavedInk = { revision: number; ink: Ink };
type Action = "save" | "pause" | "resume" | "submit" | "mark";

function draftFromStorage(id: string): SavedInk | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(id)) || "null");
    if (!value || !Number.isInteger(value.revision)) return null;
    const ink = inkSchema.safeParse(value.ink);
    return ink.success ? { revision: value.revision, ink: ink.data } : null;
  } catch {
    return null;
  }
}
function writeDraft(id: string, next: SavedInk | null) {
  try {
    if (next) localStorage.setItem(storageKey(id), JSON.stringify(next));
    else localStorage.removeItem(storageKey(id));
    return true;
  } catch {
    return false;
  }
}
const durationText = (seconds: number) => {
  const clamped = Math.max(0, seconds);
  return [Math.floor(clamped / 60), clamped % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
};

export function AttemptDesk({ id }: { id: string }) {
  const [data, setData] = useState<AttemptView>();
  const [error, setError] = useState("");
  const endpoint = studentApi + "/attempts/" + id;
  useEffect(() => {
    let active = true;
    requestJson<AttemptView>(endpoint)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [endpoint]);
  if (!data) return <p role="status">{error || "Loading attempt…"}</p>;
  return <Work key={data.attempt.id} initial={data} endpoint={endpoint} />;
}

function Work({
  initial,
  endpoint,
}: {
  initial: AttemptView;
  endpoint: string;
}) {
  const router = useRouter();
  const { paper } = initial;
  const [attempt, setAttempt] = useState(initial.attempt);
  const [ink, setInk] = useState(initial.attempt.ink);
  const [saveStatus, setSaveStatus] = useState("Saved to Atlas");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scheme, setScheme] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [recovery, setRecovery] = useState<SavedInk | null>(null);
  const [now, setNow] = useState(Date.now);
  const current = useRef(initial.attempt);
  const pendingInk = useRef(initial.attempt.ink);
  const dirty = useRef(false);
  const generation = useRef(0);
  const saving = useRef<Promise<boolean> | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = attempt.status === "in_progress";
  const id = attempt.id;
  const spent = secondsSpent(
    attempt.elapsed_seconds,
    attempt.running_since,
    now,
  );
  const remaining =
    attempt.duration_seconds === null
      ? null
      : Math.max(0, attempt.duration_seconds - spent);
  const expired = active && attempt.mode === "exam" && remaining === 0;
  const format = (document: string) => endpoint + "/document/" + document;

  const push = useCallback(
    async (
      action: Action,
      extra?: { score: number; maximum: number; notes: string },
    ) => {
      if (saving.current) {
        if (action === "save") return saving.current;
        await saving.current;
      }
      if (action === "save" && !dirty.current) return true;
      const pushed = generation.current;
      const snapshot = pendingInk.current;
      const activeNow = current.current.status === "in_progress";
      const task = (async () => {
        setSaveStatus("Saving…");
        setError("");
        try {
          const update = await requestJson<AttemptView>(endpoint, "PATCH", {
            action,
            revision: current.current.revision,
            ...(activeNow && dirty.current ? { ink: snapshot } : {}),
            ...extra,
          });
          current.current = update.attempt;
          setAttempt(update.attempt);
          setNow(Date.now());
          dirty.current = pushed !== generation.current;
          const backedUp = writeDraft(
            id,
            dirty.current
              ? { revision: update.attempt.revision, ink: pendingInk.current }
              : null,
          );
          setSaveStatus(
            dirty.current
              ? backedUp
                ? "Changes saved on this iPad"
                : "Unsynced changes"
              : "Saved to Atlas",
          );
          return true;
        } catch (err) {
          const backedUp =
            dirty.current &&
            writeDraft(id, {
              revision: current.current.revision,
              ink: pendingInk.current,
            });
          setSaveStatus(
            backedUp
              ? "Changes saved on this iPad. Retry sync."
              : dirty.current
                ? "Unsynced changes. Keep this tab open."
                : "Couldn’t save",
          );
          setError((err as Error).message);
          return false;
        }
      })();
      saving.current = task;
      try {
        return await task;
      } finally {
        if (saving.current === task) saving.current = null;
      }
    },
    [endpoint, id],
  );

  const changeInk = useCallback(
    (next: Ink) => {
      if (
        JSON.stringify(next).length > 3_200_000 ||
        !inkSchema.safeParse(next).success
      ) {
        setError(
          "This attempt has reached its handwriting limit. Export your work to keep a copy.",
        );
        return;
      }
      pendingInk.current = next;
      dirty.current = true;
      generation.current++;
      setInk(next);
      const stored = writeDraft(id, {
        revision: current.current.revision,
        ink: next,
      });
      setSaveStatus(stored ? "Changes saved on this iPad" : "Unsynced changes");
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => void push("save"), 1100);
    },
    [id, push],
  );

  useEffect(() => {
    const backup = draftFromStorage(id);
    if (
      backup &&
      JSON.stringify(backup.ink) !== JSON.stringify(current.current.ink)
    ) {
      if (
        backup.revision === current.current.revision &&
        current.current.status === "in_progress"
      )
        changeInk(backup.ink);
      else setRecovery(backup);
    } else if (backup) writeDraft(id, null);
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const flush = () => {
      if (document.visibilityState === "hidden" && dirty.current)
        void push("save");
    };
    const reconnect = () => {
      if (dirty.current) void push("save");
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("online", reconnect);
    return () => {
      clearInterval(clock);
      if (timeout.current) clearTimeout(timeout.current);
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("online", reconnect);
    };
  }, [id, changeInk, push]);

  async function act(action: Action) {
    setBusy(true);
    const ok = await push(action);
    if (ok && action === "submit") setConfirm(false);
    setBusy(false);
  }
  async function mark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const score = Number(form.get("score"));
    const maximum = Number(form.get("maximum"));
    if (score > maximum) {
      setError("Marks obtained cannot exceed the maximum marks.");
      return;
    }
    setBusy(true);
    await push("mark", {
      score,
      maximum,
      notes: String(form.get("notes") || ""),
    });
    setBusy(false);
  }
  async function attach(file: File) {
    setBusy(true);
    setError("");
    try {
      const response = await uploadBlob<AttemptView>(
        endpoint + "/upload",
        file,
        file.name,
      );
      current.current = response.attempt;
      setAttempt(response.attempt);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <Link
        href={libraryPath}
        className="inline-flex items-center gap-2 text-sm text-accent underline"
      >
        <ArrowLeft size={16} /> Exam library
      </Link>
      <header
        className={
          surface + " flex flex-wrap items-start justify-between gap-4"
        }
      >
        <div>
          <h1 className="font-display text-2xl font-extrabold">
            {paperLabel(paper)}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {attempt.mode === "exam" ? "Exam" : "Practice"} · Attempt{" "}
            {attempt.number} · {displayDate(attempt.started_at)} ·{" "}
            {attempt.status.replace("_", " ")}
          </p>
        </div>
        {active && (
          <p aria-live="polite" className="basis-full text-sm text-ink-soft">
            {saveStatus}
          </p>
        )}
        {active && attempt.timer_enabled && (
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 font-mono text-xl font-semibold ${remaining !== null && remaining <= 300 ? "text-negative" : ""}`}
              aria-label={
                remaining === null ? "Elapsed time" : "Time remaining"
              }
            >
              <Clock3 size={20} />
              {durationText(remaining ?? spent)}
            </span>
            {attempt.mode === "practice" && (
              <button
                className={secondary}
                disabled={busy}
                onClick={() =>
                  void act(attempt.running_since ? "pause" : "resume")
                }
              >
                {attempt.running_since ? "Pause" : "Resume timer"}
              </button>
            )}
          </div>
        )}
        {!active && attempt.submitted_at && (
          <p className="text-sm text-ink-soft">
            Submitted {displayDate(attempt.submitted_at)} ·{" "}
            {durationText(attempt.elapsed_seconds)} recorded
          </p>
        )}
      </header>
      {expired && (
        <p
          role="status"
          className="rounded-xl border border-line bg-surface p-3 font-semibold text-negative"
        >
          Time is up. Your work is preserved. Review it and submit when ready.
        </p>
      )}
      {active &&
        attempt.mode === "exam" &&
        remaining !== null &&
        remaining <= 300 &&
        !expired && (
          <p role="status" className="text-sm font-semibold text-negative">
            Less than five minutes left.
          </p>
        )}
      {recovery && (
        <div className={surface} role="status">
          <strong>An unsynced copy is on this iPad.</strong>
          <p className="mb-3 text-sm text-ink-soft">
            The server copy has changed. Choose which copy to work with.
          </p>
          <div className="flex flex-wrap gap-2">
            {active && (
              <button
                className={secondary}
                onClick={() => {
                  changeInk(recovery.ink);
                  setRecovery(null);
                }}
              >
                Restore local handwriting
              </button>
            )}
            {!active && (
              <button
                className={secondary}
                onClick={() => {
                  setInk(recovery.ink);
                  setRecovery(null);
                }}
              >
                Open local copy for export
              </button>
            )}
            <button
              className={secondary}
              onClick={() => {
                writeDraft(id, null);
                setRecovery(null);
              }}
            >
              Keep Atlas copy
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-negative">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <a
          className={secondary}
          href={format(attempt.question_id)}
          target="_blank"
          rel="noreferrer"
        >
          Open / print original
        </a>
        <a
          className={secondary}
          href={format(attempt.question_id) + "?download=1"}
        >
          Download original
        </a>
        {attempt.insert_ids.map((insert, i) => (
          <a
            key={insert}
            className={secondary}
            href={format(insert)}
            target="_blank"
            rel="noreferrer"
          >
            Open insert {i + 1}
          </a>
        ))}
        {attempt.mark_scheme_id && (
          <button
            className={secondary}
            aria-pressed={scheme}
            onClick={() => setScheme(!scheme)}
          >
            {scheme ? "Hide mark scheme" : "Open mark scheme"}
          </button>
        )}
        {!attempt.mark_scheme_id &&
          (!active || attempt.mode === "practice") && (
            <span className="self-center text-sm text-ink-soft">
              No mark scheme is linked to this attempt.
            </span>
          )}
        {attempt.hasWork && (
          <a
            className={secondary}
            href={format("work")}
            target="_blank"
            rel="noreferrer"
          >
            Open uploaded work
          </a>
        )}
      </div>
      <div className={scheme ? "grid min-w-0 gap-4 lg:grid-cols-2" : ""}>
        <PdfDesk
          url={format(attempt.question_id)}
          ink={ink}
          editable={active && !expired && !busy && attempt.method === "digital"}
          change={changeInk}
          exportName={
            attempt.method === "digital" || Object.keys(ink).length
              ? `${paper.subject_code}-paper-${paper.paper}-attempt-${attempt.number}.pdf`
              : undefined
          }
        />
        {scheme && attempt.mark_scheme_id && (
          <div className="min-w-0 space-y-2">
            <h2 className="font-display font-semibold">Official mark scheme</h2>
            <a
              className="inline-block text-sm text-accent underline"
              href={format(attempt.mark_scheme_id)}
              target="_blank"
              rel="noreferrer"
            >
              Open original mark scheme
            </a>
            <PdfDesk url={format(attempt.mark_scheme_id)} ink={noInk} />
          </div>
        )}
      </div>
      {active ? (
        <section className={surface + " space-y-3"}>
          <div className="flex flex-wrap gap-2">
            <button
              className={secondary}
              disabled={busy}
              onClick={() => void act("save")}
            >
              <Save size={16} /> Save now
            </button>
            <button
              className={secondary}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                if (await push("save")) router.push(libraryPath);
                else setBusy(false);
              }}
            >
              Save and exit
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => setConfirm(true)}
            >
              Submit attempt
            </button>
          </div>
          {confirm && (
            <div
              className="rounded-xl border border-line p-4"
              role="group"
              aria-label="Confirm submission"
            >
              <p className="mb-3">
                Submit this attempt? You can review and mark it after
                submission.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => void act("submit")}
                >
                  Confirm submission
                </button>
                <button
                  className={secondary}
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  Keep working
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <form className={surface + " space-y-4"} onSubmit={mark}>
            <h2 className="font-display text-xl font-bold">
              Self-mark your work
            </h2>
            {attempt.score !== null && attempt.maximum_marks && (
              <p className="font-semibold">
                {attempt.score}/{attempt.maximum_marks} ·{" "}
                {percentage(attempt.score, attempt.maximum_marks)}%
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label>
                Marks obtained
                <input
                  className={field + " mt-1"}
                  name="score"
                  type="number"
                  min={0}
                  max={1000}
                  required
                  defaultValue={attempt.score ?? ""}
                />
              </label>
              <label>
                Maximum marks
                <input
                  className={field + " mt-1"}
                  name="maximum"
                  type="number"
                  min={1}
                  max={1000}
                  required
                  defaultValue={attempt.maximum_marks ?? ""}
                />
              </label>
            </div>
            <label className="block">
              Revision notes{" "}
              <span className="text-sm text-ink-soft">(optional)</span>
              <textarea
                name="notes"
                className={field + " mt-1"}
                rows={3}
                maxLength={3000}
                defaultValue={attempt.notes}
              />
            </label>
            <button className={button} disabled={busy}>
              Save score
            </button>
          </form>
          <section className={surface + " space-y-3"}>
            <h2 className="font-display text-xl font-bold">
              Attach completed work
            </h2>
            <p className="text-sm text-ink-soft">
              Upload a PDF from iPad Markup, or a JPEG or PNG scan, up to 25 MB.
            </p>
            <label className="block text-sm font-semibold">
              Choose a file
              <input
                className={field + " mt-1"}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                disabled={busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void attach(file);
                  event.target.value = "";
                }}
              />
            </label>
          </section>
        </div>
      )}
    </div>
  );
}
