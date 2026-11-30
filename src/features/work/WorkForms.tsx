"use client";

import { useActionState } from "react";
import { enterWork, saveWork } from "./actions";
import { stageLabel, statuses, type WorkRecord } from "./model";

const field =
  "min-h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-sm text-ink";
const primary =
  "min-h-10 rounded-lg bg-accent px-3.5 text-sm font-semibold text-white disabled:opacity-60";

export function WorkUnlock() {
  const [result, action, pending] = useActionState(enterWork, "");
  return (
    <form
      action={action}
      className="space-y-3 rounded-2xl border border-line bg-surface p-5"
    >
      <label className="block text-sm font-semibold">
        Work password
        <input
          autoComplete="current-password"
          type="password"
          name="password"
          required
          maxLength={512}
          className={field + " mt-1"}
        />
      </label>
      <button className={primary} disabled={pending}>
        {pending ? "Unlocking…" : "Unlock Work"}
      </button>
      {result && (
        <p role="alert" className="text-sm text-negative">
          {result}
        </p>
      )}
    </form>
  );
}

export function WorkActionForm({
  record,
  initiatives,
}: {
  record?: WorkRecord;
  initiatives: { key: string; title: string }[];
}) {
  const [result, action, pending] = useActionState(saveWork, "");
  return (
    <form action={action} className="space-y-3">
      {record ? (
        <>
          <input type="hidden" name="key" value={record.record_key} />
          <input type="hidden" name="expected" value={record.updated_at} />
        </>
      ) : (
        <label className="block text-sm">
          Action
          <input
            className={field + " mt-1"}
            name="title"
            required
            minLength={3}
            maxLength={180}
          />
        </label>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-sm">
          Status
          <select
            name="status"
            defaultValue={
              record &&
              statuses.includes(record.status as (typeof statuses)[number])
                ? record.status
                : record
                  ? "needs_review"
                  : "outstanding"
            }
            className={field + " mt-1"}
          >
            {statuses.map((value) => (
              <option key={value} value={value}>
                {stageLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Priority
          <select
            name="priority"
            defaultValue={record?.priority ?? ""}
            className={field + " mt-1"}
          >
            <option value="">Unspecified</option>
            {[1, 2, 3, 4, 5].map((p) => (
              <option key={p} value={p}>
                P{p}
                {p === 1 ? " · Highest" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Due date
          <input
            type="date"
            name="due"
            defaultValue={record?.due_date ?? ""}
            className={field + " mt-1"}
          />
        </label>
        <label className="text-sm">
          Initiative
          <select
            name="initiative"
            defaultValue={record?.details.initiative_key ?? ""}
            className={field + " mt-1"}
          >
            <option value="">Unassigned</option>
            {initiatives.map(({ key, title }) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm">
        Add note
        <textarea
          name="note"
          rows={2}
          maxLength={1500}
          className={field + " mt-1 py-2"}
        />
      </label>
      {record?.details.import_conflict && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="resolve" /> Mark the import conflict
          reviewed
        </label>
      )}
      <div className="flex items-center gap-3">
        <button className={primary} disabled={pending}>
          {pending ? "Saving…" : record ? "Save action" : "Add action"}
        </button>
        {result && (
          <p
            role="status"
            className={
              result === "Saved."
                ? "text-sm text-ink-soft"
                : "text-sm text-negative"
            }
          >
            {result}
          </p>
        )}
      </div>
    </form>
  );
}
