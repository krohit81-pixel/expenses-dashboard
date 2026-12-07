"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  previewTravelTicket,
  saveTravelTicket,
} from "../ticket-import-actions";
import {
  MAX_TICKET_IMAGE_BYTES,
  readTicketDraft,
  ticketFields,
  type TicketDraft,
} from "../ticket-fields";

const control =
  "w-full min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink";
const primary =
  "rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60";

export function TravelTicketImport() {
  const [drafts, setDrafts] = useState<TicketDraft[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{
    saved: number;
    duplicates: number;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  function preview(data: FormData) {
    setError("");
    setSaved(null);
    const file = data.get("ticket");
    if (file instanceof File && file.size > MAX_TICKET_IMAGE_BYTES) {
      setError("Choose a PNG or JPEG screenshot up to 4 MB.");
      return;
    }
    startTransition(async () => {
      try {
        const result = await previewTravelTicket(data);
        if (result.drafts) setDrafts(result.drafts);
        if (result.error) setError(result.error);
      } catch {
        setError("The screenshot could not be read. Please try again.");
      }
    });
  }

  function save() {
    setError("");
    startTransition(async () => {
      try {
        const result = await saveTravelTicket(drafts);
        if (result.error) setError(result.error);
        if (result.saved !== undefined && result.duplicates !== undefined) {
          setSaved({ saved: result.saved, duplicates: result.duplicates });
          setDrafts([]);
        }
      } catch {
        setError(
          "The save could not be confirmed. You can retry without duplicating a flight.",
        );
      }
    });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5 sm:p-8">
      {!drafts.length && (
        <form
          action={preview}
          className="space-y-3 rounded-2xl border border-line bg-surface p-4"
        >
          <label
            className="block text-sm font-semibold text-ink"
            htmlFor="ticket"
          >
            Ticket screenshot
          </label>
          <input
            className={control}
            id="ticket"
            name="ticket"
            type="file"
            accept="image/png,image/jpeg"
            required
            disabled={pending}
          />
          <p className="text-xs text-ink-faint">
            PNG or JPEG, up to 4 MB. Atlas uses its image reader to fill the
            review form.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button className={primary} disabled={pending} type="submit">
              {pending ? "Reading screenshot…" : "Read screenshot"}
            </button>
            <button
              type="button"
              disabled={pending}
              className="text-sm font-semibold text-accent underline underline-offset-2"
              onClick={() => {
                setSaved(null);
                setError("");
                setDrafts([readTicketDraft({})]);
              }}
            >
              Enter manually
            </button>
          </div>
        </form>
      )}
      {drafts.length > 0 && (
        <form action={save} className="space-y-4">
          <p className="text-sm text-ink">
            Review the flight dates, times and UTC offsets. Saving publishes
            flight details and traveller names to Travel and adds calendar
            entries. The booking reference stays private.
          </p>
          {drafts.map((draft, index) => (
            <fieldset
              key={index}
              disabled={pending}
              className="space-y-3 rounded-2xl border border-line bg-surface p-4"
            >
              <legend className="px-2 text-sm font-bold text-ink">
                Flight {index + 1}
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ticketFields.map((field) => (
                  <label
                    key={field.key}
                    className="grid gap-1 text-xs font-semibold text-ink"
                  >
                    {field.label}
                    <input
                      className={control}
                      type={"type" in field ? field.type : "text"}
                      required={"required" in field && field.required}
                      placeholder={
                        "placeholder" in field ? field.placeholder : undefined
                      }
                      maxLength={240}
                      value={draft[field.key]}
                      onChange={(event) => {
                        const value = event.target.value;
                        setDrafts((current) =>
                          current.map((item, position) =>
                            position === index
                              ? { ...item, [field.key]: value }
                              : item,
                          ),
                        );
                      }}
                    />
                  </label>
                ))}
              </div>
              {drafts.length > 1 && (
                <button
                  className="text-sm text-accent underline"
                  type="button"
                  onClick={() =>
                    setDrafts((current) =>
                      current.filter((_, position) => position !== index),
                    )
                  }
                >
                  Remove flight {index + 1}
                </button>
              )}
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button className={primary} type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save to Travel and Calendar"}
            </button>
            <button
              type="button"
              className="text-sm text-accent underline"
              disabled={pending}
              onClick={() => {
                setDrafts([]);
                setError("");
              }}
            >
              Start over
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-negative">
          {error}
        </p>
      )}
      {saved && (
        <div
          role="status"
          className="rounded-xl border border-line bg-surface p-4 text-sm text-ink"
        >
          {saved.saved
            ? `Saved ${saved.saved} ${saved.saved === 1 ? "flight and calendar entry" : "flights and calendar entries"}.`
            : "These flights are already saved."}
          {saved.saved > 0 &&
            saved.duplicates > 0 &&
            ` Skipped ${saved.duplicates} already saved.`}
          <div className="mt-2 flex gap-4 text-accent underline">
            <Link href="/travel">Open Travel</Link>
            <Link href="/calendar">Open Calendar</Link>
          </div>
        </div>
      )}
    </div>
  );
}
