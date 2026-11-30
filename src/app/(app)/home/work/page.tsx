import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Hero } from "@/components/ui/hero";
import { RefreshOnShow } from "@/features/ahaana/components/RefreshOnShow";
import { HomeSections } from "@/features/home/HomeSections";
import { workAccess, workConfigured } from "@/features/work/access";
import { leaveWork } from "@/features/work/actions";
import { WorkActionForm, WorkUnlock } from "@/features/work/WorkForms";
import {
  initiativeMatches,
  sectionsFor,
  stageLabel,
  statuses,
  weekBounds,
  workKinds,
  type WorkRecord,
} from "@/features/work/model";
import { readWork } from "@/features/work/store";

export const metadata: Metadata = { title: "Work — Mizuho" };
const panel = "rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-5";
const field =
  "mt-1 min-h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm text-ink";
const localDate = (day: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(day));

function RecordSummary({ record }: { record: WorkRecord }) {
  return (
    <div className="space-y-1">
      <h4 className="font-semibold leading-snug text-ink">{record.title}</h4>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-soft">
        {record.summary}
      </p>
      <p className="text-xs text-ink-faint">
        {stageLabel(record.status)} · Recorded {localDate(record.as_of)}
        {record.due_date && (
          <>
            {" "}
            · <strong>Due {localDate(record.due_date)}</strong>
          </>
        )}
        {record.priority && <> · P{record.priority}</>}
      </p>
    </div>
  );
}

async function WorkDashboard({
  query,
}: {
  query: Record<string, string | undefined>;
}) {
  const now = new Date();
  const { today, monday, sunday } = weekBounds(now);
  const status = statuses.find((value) => value === query.status);
  const priority = /^[1-5]$/.test(query.priority ?? "")
    ? Number(query.priority)
    : undefined;
  const offset = /^\d{1,4}$/.test(query.offset ?? "")
    ? Number(query.offset)
    : 0;
  let data;
  try {
    const [actions, initiatives, briefing, ...metadata] = await Promise.all([
      readWork("actions", { limit: 60, offset, status, priority }),
      readWork("initiatives", { limit: 60 }),
      readWork("briefings", { limit: 1 }),
      ...workKinds
        .filter(
          (kind) => !["actions", "initiatives", "briefings"].includes(kind),
        )
        .map((kind) => readWork(kind, { limit: 1 })),
    ]);
    data = {
      actions,
      initiatives,
      briefing,
      latest: [actions, initiatives, briefing, ...metadata]
        .flatMap((batch) => (batch.last_updated ? [batch.last_updated] : []))
        .sort()
        .at(-1),
    };
  } catch {
    return (
      <p role="alert" className={panel + " text-negative"}>
        Work knowledge is unavailable. Check the integration and try again.
      </p>
    );
  }
  const initiative = data.initiatives.records.find(
    (record) => record.record_key === query.initiative,
  );
  const actions = initiative
    ? data.actions.records.filter((record) =>
        initiativeMatches(record, initiative),
      )
    : data.actions.records;
  const initiatives = data.initiatives.records.map((record) => ({
    key: record.record_key,
    title: record.title,
  }));
  const groups = sectionsFor(now, actions);
  const milestones = (initiative ? [initiative] : data.initiatives.records)
    .filter(
      (record) =>
        record.due_date &&
        record.due_date >= today &&
        record.status !== "completed",
    )
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
    .slice(0, 8);
  const followUps = actions
    .filter(
      (record) =>
        record.status !== "completed" &&
        (Boolean(record.details.stakeholders?.length) ||
          /\bfollow[ -]?up\b/i.test(record.title)),
    )
    .slice(0, 8);
  const briefing = data.briefing.records[0];
  const pageUrl = (next: number) =>
    "/home/work?" +
    new URLSearchParams({
      ...(status ? { status } : {}),
      ...(priority ? { priority: String(priority) } : {}),
      ...(initiative ? { initiative: initiative.record_key } : {}),
      offset: String(next),
    }).toString();

  return (
    <>
      <RefreshOnShow />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {data.latest && (
          <p className="text-sm text-ink-soft">
            Last knowledge update {localDate(data.latest)}
          </p>
        )}
        <form action={leaveWork}>
          <button className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold">
            Lock Work
          </button>
        </form>
      </div>
      <form
        action="/home/work"
        className={panel + " grid grid-cols-2 gap-3 sm:grid-cols-4"}
      >
        <label className="text-sm font-medium">
          Initiative
          <select
            name="initiative"
            className={field}
            defaultValue={initiative?.record_key ?? ""}
          >
            <option value="">All initiatives</option>
            {initiatives.map(({ key, title }) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Priority
          <select
            className={field}
            name="priority"
            defaultValue={priority ?? ""}
          >
            <option value="">All priorities</option>
            {[1, 2, 3, 4, 5].map((p) => (
              <option key={p} value={p}>
                P{p}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Status
          <select name="status" className={field} defaultValue={status ?? ""}>
            <option value="">All statuses</option>
            {statuses.map((value) => (
              <option key={value} value={value}>
                {stageLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <button className="self-end rounded-lg border border-line bg-surface px-3 py-2 text-sm font-semibold">
          Apply filters
        </button>
      </form>
      <details className={panel}>
        <summary className="cursor-pointer font-display font-bold">
          Add action
        </summary>
        <div className="mt-3">
          <WorkActionForm initiatives={initiatives} />
        </div>
      </details>
      {Object.entries(groups).map(([label, records]) => {
        if (
          !records.length &&
          !["Today", "This week", "Needs confirmation"].includes(label)
        )
          return null;
        return (
          <section key={label} className={panel}>
            <h3 className="font-display text-lg font-bold">{label}</h3>
            {label === "This week" && (
              <p className="text-xs text-ink-faint">
                {localDate(monday)} – {localDate(sunday)}
              </p>
            )}
            {!records.length && (
              <p className="mt-2 text-sm text-ink-soft">
                {label === "Needs confirmation"
                  ? "No actions need confirmation for these filters."
                  : "No confirmed actions due in this view."}
              </p>
            )}
            {!!records.length && (
              <ul className="mt-2 divide-y divide-line">
                {records.map((record) => (
                  <li key={record.record_key} className="space-y-2 py-3">
                    <RecordSummary record={record} />
                    {record.details.import_conflict && (
                      <p className="text-sm text-negative">
                        Imported status, date or priority conflicts with your
                        saved edits.
                      </p>
                    )}
                    {record.details.action_notes?.length ? (
                      <ul className="list-disc space-y-1 pl-4 text-sm text-ink-soft">
                        {record.details.action_notes.map((note, index) => (
                          <li key={index}>{note.text}</li>
                        ))}
                      </ul>
                    ) : null}
                    <details>
                      <summary className="cursor-pointer text-sm font-semibold text-accent">
                        Edit action
                      </summary>
                      <div className="mt-3">
                        <WorkActionForm
                          key={record.updated_at}
                          record={record}
                          initiatives={initiatives}
                        />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {(offset > 0 || offset + 60 < data.actions.total) && (
        <div className="flex gap-3 text-sm text-accent">
          {offset > 0 && (
            <Link
              className="underline"
              href={pageUrl(Math.max(0, offset - 60))}
            >
              Previous actions
            </Link>
          )}
          {offset + 60 < data.actions.total && (
            <Link className="underline" href={pageUrl(offset + 60)}>
              More actions
            </Link>
          )}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={panel}>
          <h3 className="font-display text-lg font-bold">
            Upcoming milestones
          </h3>
          {milestones.length ? (
            <ul className="mt-2 divide-y divide-line">
              {milestones.map((record) => (
                <li className="py-3" key={record.record_key}>
                  <RecordSummary record={record} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">
              No dated milestones are recorded.
            </p>
          )}
        </section>
        <section className={panel}>
          <h3 className="font-display text-lg font-bold">
            Stakeholder follow-ups
          </h3>
          {followUps.length ? (
            <ul className="mt-2 divide-y divide-line">
              {followUps.map((record) => (
                <li className="py-3" key={record.record_key}>
                  <RecordSummary record={record} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-soft">
              No stakeholder follow-ups match this view.
            </p>
          )}
        </section>
      </div>
      <section className={panel}>
        <h3 className="font-display text-lg font-bold">
          Latest weekly briefing
        </h3>
        {briefing ? (
          <div className="mt-3">
            <RecordSummary record={briefing} />
          </div>
        ) : (
          <p className="mt-2 text-sm text-ink-soft">
            No briefing has been recorded.
          </p>
        )}
      </section>
    </>
  );
}

export default async function WorkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const access = await workAccess();
  if (!access.atlas) redirect("/login?next=/home/work");
  return (
    <div>
      <Hero title="Home" />
      <HomeSections
        work={
          <>
            <h2 className="font-display text-[1.65rem] font-extrabold leading-tight tracking-tight text-ink">
              Work — Mizuho
            </h2>
            {access.work ? (
              <WorkDashboard query={await searchParams} />
            ) : workConfigured() ? (
              <WorkUnlock />
            ) : (
              <p className={panel + " text-sm text-ink-soft"}>
                Work access needs to be configured for this environment.
              </p>
            )}
          </>
        }
      />
    </div>
  );
}
