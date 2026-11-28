"use client";
import { useActionState } from "react";
import {
  schoolMailAction,
  type SchoolMailActionState,
} from "@/features/school-mail/api/actions";
import { Button } from "@/components/ui/button";

export function SchoolMailConnection({
  configured,
  sendersConfigured,
  reportConfigured,
}: {
  configured: boolean;
  sendersConfigured: boolean;
  reportConfigured: boolean;
}) {
  const [state, action, pending] = useActionState(
    schoolMailAction,
    {} as SchoolMailActionState,
  );
  return (
    <section className="space-y-4">
      <form action={action} className="flex flex-wrap gap-3">
        <Button
          name="mode"
          value="test"
          type="submit"
          variant="outline"
          disabled={!configured || pending}
        >
          Test connection
        </Button>
        <Button
          name="mode"
          value="read"
          type="submit"
          disabled={!configured || !sendersConfigured || pending}
        >
          Read school emails
        </Button>
        <Button
          name="mode"
          value="report"
          type="submit"
          variant="outline"
          disabled={!reportConfigured || !sendersConfigured || pending}
        >
          Preview daily report
        </Button>
        <Button
          name="mode"
          value="latest"
          type="submit"
          variant="outline"
          disabled={!configured || !sendersConfigured || pending}
        >
          Read latest email
        </Button>
        <div className="flex w-full flex-wrap items-center gap-3 border-t border-line pt-3">
          <label htmlFor="school-report-date" className="text-sm">
            Preview date (India time)
          </label>
          <input
            id="school-report-date"
            name="reportDate"
            type="date"
            defaultValue={new Date(Date.now() - 86400000).toLocaleDateString(
              "en-CA",
              { timeZone: "Asia/Kolkata" },
            )}
            className="rounded border border-line bg-surface p-2"
          />
          <Button
            name="mode"
            value="date-preview"
            type="submit"
            variant="outline"
            disabled={!configured || !sendersConfigured || pending}
          >
            Preview selected date
          </Button>
          <p className="w-full text-xs text-ink-faint">
            Uses connected inboxes only. Filters received dates before image
            reading. Sends nothing and does not change the daily reporting
            cutoff.
          </p>
        </div>
      </form>
      <div aria-live="polite" role="status">
        {pending && <p>Checking School mails…</p>}
        {state.error && <p className="text-negative">{state.error}</p>}
        {state.result && !pending && (
          <div className="space-y-2">
            <p className="font-semibold text-positive">
              {state.mode === "test"
                ? "Configured inboxes verified in read-only mode."
                : `Read ${state.result.messages.length} school emails.`}
            </p>
            <p className="text-sm text-ink-faint">
              Checked{" "}
              {new Date(state.result.checkedAt).toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </p>
            {state.mode === "read" && state.result.messages.length === 0 && (
              <p>
                No matching emails found in the last 30 days. Check sender
                filters and the configured folder.
              </p>
            )}
            {state.result.moreCandidates && (
              <p>
                Showing a limited recent batch. Older results may exist; this is
                not a complete mailbox history.
              </p>
            )}
          </div>
        )}
      </div>
      {!pending && state.report && (
        <section className="space-y-2">
          <h2 className="font-semibold">Daily report preview</h2>
          <p className="text-sm">
            Copy this report to Telegram. Preview does not send or advance the
            daily delivery window.
          </p>
          <textarea
            aria-label="School mails report"
            readOnly
            value={state.report}
            rows={20}
            className="w-full rounded-xl border border-line bg-surface p-3 text-sm"
          />
        </section>
      )}
      {!pending &&
        state.result?.messages.map((mail) => (
          <article
            key={mail.id}
            className="space-y-2 rounded-xl border border-line p-4"
          >
            <h2 className="break-words font-semibold">{mail.subject}</h2>
            <p className="break-words text-sm">
              {mail.mailbox === "gmail" ? "Gmail" : "Yahoo"} · {mail.sender}{" "}
              &lt;{mail.address}&gt;
            </p>
            <p className="text-xs text-ink-faint">
              {mail.receivedAt
                ? new Date(mail.receivedAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  }) + " IST"
                : "Date unavailable"}
              {mail.unread ? " · Unread" : " · Read"}
            </p>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">
                Read message
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                {mail.body || "No readable message text available."}
              </p>
            </details>
            {mail.imageText && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold">
                  Extracted lesson table / image text
                </summary>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                  {mail.imageText}
                </p>
              </details>
            )}
            {((mail.imageAudit?.length ?? 0) > 0 ||
              (mail.imageReferenceCount ?? 0) > 0) && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold">
                  Image reading details
                </summary>
                <p className="mt-2 text-xs text-ink-faint">
                  {mail.imageReferenceCount ?? mail.imageAudit?.length ?? 0}{" "}
                  image references detected; {mail.imageAudit?.length ?? 0}{" "}
                  images downloaded. Missing downloads are listed in the
                  warnings below.
                </p>
                <ul className="mt-2 space-y-2 text-sm">
                  {(mail.imageAudit ?? []).map((image) => (
                    <li key={image.image}>
                      Image {image.image}: {image.status} · {image.passes}{" "}
                      reading {image.passes === 1 ? "pass" : "passes"}
                      {image.notes.map((note, index) => (
                        <p key={index} className="text-xs text-ink-faint">
                          {note}
                        </p>
                      ))}
                      {mail.receivedAt && image.digest && (
                        <a
                          className="text-xs font-semibold underline"
                          target="_blank"
                          rel="noopener noreferrer"
                          href={`/api/school-mail/image?${new URLSearchParams({
                            provider: mail.mailbox ?? "yahoo",
                            day: new Date(mail.receivedAt).toLocaleDateString(
                              "en-CA",
                              { timeZone: "Asia/Kolkata" },
                            ),
                            message: mail.id,
                            image: String(image.image),
                            digest: image.digest,
                          })}`}
                        >
                          Open original image
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {mail.imageStatus === "partial" && (
              <p className="text-sm text-negative">
                Some image content could not be read. Check the original email.
              </p>
            )}
            {mail.imageNotes?.map((note, index) => (
              <p key={index} className="text-xs text-ink-faint">
                {note}
              </p>
            ))}
            {mail.bodyStatus !== "complete" && (
              <p className="text-sm text-ink-faint">
                {mail.bodyStatus === "truncated"
                  ? "Message text was shortened for size limits. Open the original email for the complete text."
                  : "The body could not be read. Open the original email to view it."}
              </p>
            )}
          </article>
        ))}
    </section>
  );
}
