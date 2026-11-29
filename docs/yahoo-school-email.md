# School mails — Gmail, Yahoo and the daily Telegram report

School mails reuses Atlas's IMAP library, existing LLM providers, existing
Supabase database and the verified Telegram destination in Settings. The old
Outlook proof of concept, Telegram calendar/reminder bot behavior and existing
calendar remain unchanged. This feature creates no calendar events.

## Server configuration

| Variable | Purpose |
| --- | --- |
| `GMAIL_EMAIL` | Full Gmail address |
| `GMAIL_APP_PASSWORD` | Google-generated app password; never the ordinary account password |
| `GMAIL_SCHOOL_FOLDER` | Optional exact folder name, default `INBOX` |
| `YAHOO_EMAIL` | Full Yahoo address |
| `YAHOO_APP_PASSWORD` | Yahoo-generated app password |
| `YAHOO_SCHOOL_FOLDER` | Optional exact folder name, default `INBOX` |
| `SCHOOL_EMAIL_SENDERS` | Shared **semicolon-separated** sender addresses or exact `@domains` |
| `SCHOOL_MAIL_IMAGE_HOSTS` | Optional semicolon-separated exact HTTPS image hosts; unknown hosts are blocked |
| `SCHOOL_MAIL_REPORT_PROVIDERS` | Explicit scheduled sources: `yahoo`, `gmail`, or `gmail;yahoo` (default) |
| `SCHOOL_MAIL_REPORT_ENABLED` | Exactly `true` to enable daily delivery; otherwise disabled |

Use the household's specified Gmail and Yahoo accounts as the two email values.
App passwords belong in Vercel **server-side Secrets**, never source control,
chat messages or browser inputs. For local testing use a gitignored `.env.local`.

Example filter, using synthetic addresses:

```text
SCHOOL_EMAIL_SENDERS=office@school.example;teacher@school.example;@school.managebac.example
```

Up to 20 senders/domains. Commas remain accepted for earlier configuration, but
semicolons are the preferred delimiter. Subdomains are not included implicitly.
Inspect real received From addresses; don't guess the ManageBac domain or match
on display names. Sender filters select relevant content and are not proof of
sender authenticity.

Gmail uses `imap.gmail.com:993` over TLS. Google app passwords require 2-Step
Verification and may be unavailable under Advanced Protection or account policy.
Do not weaken account security to enable them. If unavailable, Gmail OAuth is
a separate integration task; a ChatGPT Gmail plugin connection does not grant
Atlas background access. See [Google's app-password instructions](https://support.google.com/mail/answer/185833?hl=en).

Yahoo uses `imap.mail.yahoo.com:993` over TLS with a Yahoo-generated app password.
See [Yahoo's app-password instructions](https://help.yahoo.com/kb/SLN15241.html?facet1=customer-service).

## UI and preview

Settings → **School mails** (`/settings/school-email`) shows both account statuses.
Test configured inboxes, read recent messages, or preview the daily report. Both
page and actions check Atlas's access cookie. A preview is copyable text and
never sends to Telegram, creates a delivery record or advances the report window.
It reads both inboxes and calls the configured LLM. Recent report states appear
once daily delivery is enabled and the migration has been applied.

The reader selects the configured folder in read-only mode and fetches by UID.
It does not change read/unread flags, send mail, move/delete mail, visit links,
follow discussion links or download document attachments. HTML bodies become plain text. Attached
forwarded emails are excluded. App passwords themselves are account-scoped;
the Atlas implementation limits its operations to reading.

Manual reads: up to 20 results per inbox from the last 30 days, with explicit
more-results warnings. Daily reports: at most 500 metadata candidates and 50
matched bodies per inbox, up to 128 KiB per body. Crossing these safe limits or
missing receipt dates fails the report rather than silently advancing history.
Partial bodies remain explicitly flagged; document attachments are never summarized.

### Images and lesson tables

The reader inspects the HTML alternative so image-only content is detected even
when a plain-text alternative contains only a notification. CID-referenced inline
PNG/JPEG images are fetched from the same read-only IMAP connection. Hosted images
are fetched only from exact approved `SCHOOL_MAIL_IMAGE_HOSTS` entries. No host is
trusted merely because it appears in an email or redirect; inspect the actual email source
before approving a school/CDN hostname. Remote loading can register an email open
with the sender; tiny explicitly sized tracking pixels are skipped, but this
is not a guarantee against all tracking.

The configured LLM provider receives bounded inline image bytes for literal
transcription of table rows/subjects, homework, dates and materials. Image text
is separate from the email body, explicitly identified in the UI and summary
prompt, and never assumed complete when unreadable or partial. Logos are treated
as decorative only when the image reader classifies them as such. Report-level
source warnings remain for blocked, unsupported, oversized or low-resolution
images. Vision is probabilistic: compare a real original lesson image against
the extraction before enabling daily delivery. No provider image URL fetch is used.

Image capacity: maximum **4 MiB** and **32 megapixels**, with neither dimension
above 8000 pixels, per PNG/JPEG. Up to **10 images per email**, 30 inspected
references, **100 image attempts and 64 MiB per inbox**. Up to **32 distinct
vision extractions per report**, four at a time. Subjects suggesting parent
actions, reminders, exams or lessons are considered before general notifications
when allocating the vision budget. This is an ordering heuristic, not an AI
classification or a guarantee that every parent action can be read.
Repeated copies/logos reuse one extraction within the request. Blocked/excess
images are flagged, not silently omitted. Base64 image bytes are removed before
returning results to the browser and are not saved to the report database.

Hosted image requests use HTTPS, validated public IPs pinned to the connection,
exact hosts, bounded size/time, at most two redirects with every destination independently approved, no cookies, no authentication and
no Referer. Unsupported image types and unresolved relative image URLs are
flagged for original-email review. ManageBac discussion links are never opened.

## Daily schedule, reports and delivery

Proposed `vercel.json` schedule: `30 22 * * *` UTC = **04:00 Asia/Kolkata the next
morning**. Vercel scheduling is best-effort; check the hosting plan's cron timing
precision and maximum function duration before enabling. The route is
`/api/cron/school-mails`, protected with existing `CRON_SECRET`, Node runtime,
300-second maximum duration. The original weekly cron is retained.

Window ends at the most recent 4am IST boundary, and begins at the previous
successfully delivered report's end; first run covers the preceding 24 hours.
Catch-up is supported up to seven days, with longer gaps requiring explicit
review. Filtering uses receipt timestamps, not sender-authored dates; read status
is irrelevant. Duplicate copies with identical sender, subject and visible body
are combined across inboxes, with both sources retained. Updated content remains
separate.

Scheduled sources must be explicitly selected with `SCHOOL_MAIL_REPORT_PROVIDERS`.
A Yahoo-only initial rollout uses `yahoo`; Gmail is not queried or claimed as read.
Each selected inbox must have credentials, and a failure in any selected inbox
blocks a misleading combined report. Add `gmail` to the selection once its
connection is verified. The default remains both inboxes for existing setups.

The existing configured Anthropic/Gemini provider receives bounded email text
and produces validated category/citation JSON. Categories:

- School updates
- Actions for parents (deadlines, required materials, fees)
- General notifications (including achievements)
- Upcoming events (sports day, exams, trips, meetings)

The prompt treats emails as untrusted data, forbids following their instructions
and inventing missing dates or attachment details, and requires source coverage.
The report contains concise bullets and source references, and flags incomplete
text. AI summaries should be checked against the original email before acting.
Neither report generation nor delivery can invoke calendar or payment actions.
If either inbox fails, bounds are exceeded or the model response is invalid, no
complete report is sent. Zero-email days report no matching mail received.

Daily delivery uses the existing reminder bot token and verified, enabled
Telegram chat. It sends plain text with previews disabled, split into bounded
parts. A new service-role-only table `finance.school_mail_reports` stores report
text, window, delivery state, confirmed Telegram IDs and progress, not raw email
bodies/passwords. RLS is enabled and public/anon/authenticated access revoked.
Report history currently has no automatic retention deletion; choose a retention
period before broadening this beyond the household.

One unique pending run per owner prevents concurrent/overlapping deliveries.
Preparation failures are retryable for the same window. Confirmed sends are not
repeated on duplicate invocations. Telegram has no idempotency key: a timeout,
crash during a send or failure to persist the confirmation is **uncertain**, so
automatic retry is blocked to prevent duplicate messages. Check Telegram and the
stored confirmed IDs before an operator resolves a stuck `preparing`, `sending`
or `uncertain` run. Never blindly reset progress or advance a failed window.
A pending report for a prior day is completed before a newer report is prepared.

## Rollout

Database preparation completed on 28 November 2026: `school_mail_daily_reports`
was applied to the connected Vitals project as version `20261128031436`. RLS,
service-role access, blocked client access and both indexes were verified.
Mailbox addresses are configured in Vercel Production; app passwords and the
actual sender list remain required. Delivery remains disabled.

1. Review the PR.
2. The connected database migration is already applied. For other environments,
   apply it once and regenerate finance database types
   against that schema before rollout. The repository's bootstrap type entry was
   checked against the isolated test schema.
3. Add mailbox app passwords, account addresses and real sender filters.
4. Verify an LLM provider, `CRON_SECRET` and the existing Telegram destination.
5. Deploy with delivery disabled. Test both inboxes and a report preview; compare
   originals and verify read flags are preserved.
6. Enable `SCHOOL_MAIL_REPORT_ENABLED=true` only when automatic Telegram delivery
   is wanted. Deploy the approved schedule. Test one live delivery and confirm a
   repeated invocation returns `already_sent` without another message.
7. Check the next morning's report and the cron log/status. No live emails, LLM
   calls, schema changes or Telegram sends are part of the mock test suite.

Validation includes mocked two-inbox end-to-end extraction and LLM reporting,
exact sender filtering, 4am boundaries/catch-up, deduplication, schema/source
coverage, partial failures, concurrent runs, uncertain delivery and cron auth.
The SQL migration is tested with isolated Postgres semantics for uniqueness,
claims, constraints, service-role grants and denied client roles. Production
migration, live connectivity, live summarization and delivery remain unverified
until the rollout steps are approved and credentials are configured.

## Report history in Atlas

Open the hamburger menu → **School mails** (`/school-mails`). Daily reports are
saved before delivery; this page shows the exact report body used for Telegram,
with its confirmed delivery status. Previews are not saved here.

History covers today and the previous nine **India calendar dates**, based on the
report's scheduled cutoff date, newest first. On the eleventh date, reports are
hidden immediately. Cleanup runs before each enabled daily job and whenever
history is opened. Apply `20261128075626_school_mail_report_retention.sql` first.
It removes expired report text, message chunks and the destination; only small
claim/checkpoint records and confirmed Telegram message IDs remain to prevent
duplicate delivery and retain the last successful email cutoff. Expired unfinished
runs are held for review, never automatically resent. Existing Telegram messages
are not deleted. The page remains behind the existing Atlas access gate.

Set production `SCHOOL_MAIL_REPORT_PROVIDERS=gmail;yahoo` to read both inboxes;
each requires its own configured app password. A failed mailbox blocks a report
rather than silently presenting one inbox as a complete combined report.


## Capacity review (v4.4.3)

Limits live in `src/lib/school-mail/limits.ts`. The capacities above are practical
ceilings for Atlas's **existing 300-second job**, not a claim that every maximum
can be reached simultaneously or that provider rate limits have been removed.
No paid-plan change, new infrastructure or provider authentication is needed.

| Stage | Capacity / budget |
| --- | --- |
| Email body download | 128 KiB per email (previously 32 KiB) |
| Remote image | 4 MiB; 10 seconds shared across DNS/redirects/download |
| Inbox read | 80 seconds; images stop starting after 70 seconds |
| Vision | 32 unique images; four concurrent; 100 seconds total; up to 30 seconds/call |
| OCR output | 8,192 output tokens and 24,000 text characters per image |
| Summary input | 12,000 body characters + 48,000 image-text characters per email |
| Summary batches | Up to five emails and 256 KiB serialized UTF-8 per prompt; three concurrent |
| Summarization | 60 seconds total, including the one validation retry |
| Browser source preview | At most 3 MiB serialized JSON; no image bytes; explicit truncation warnings |
| Delivery | 280-second overall soft deadline, with 15 seconds reserved before each new send |

The existing 20-message manual read, 50-message daily read per inbox and
500-candidate daily metadata bounds remain: increasing all counts together
would exceed the current runtime rather than improve completeness. Daily report
preparation fails without advancing its cutoff if either mailbox or a required
summary cannot be completed. Oversized, unreadable, blocked, timed-out or
budget-exhausted images remain flagged. Report input truncation remains flagged;
source text shortened only for browser display does not shorten daily LLM input.

If delivery reaches its time budget, Atlas pauses **between confirmed parts**,
saves `ready` plus confirmed progress and exposes a paused status. The next
invocation resumes remaining parts; it does not repeat confirmed parts or advance
the last successful cutoff prematurely. A cron response of 503 exposes the pause;
this does not assume that Vercel will automatically retry. The next scheduled run
or an explicit manual invocation can resume. Unknown send outcomes still require
review and are never blindly retried.

The 4 MiB image cap applies to server-side mail/HTTPS downloads and outgoing AI
requests. Base64 adds about one third, so one full image is about 5.34 MiB on the
wire; image bytes are never posted through the browser action or sent back to
it. This avoids confusing the image limit with Vercel's 4.5 MB request/response
limit. The cross-provider image bounds were checked against the official
[Gemini image guide](https://ai.google.dev/gemini-api/docs/image-understanding),
[Claude vision guide](https://platform.claude.com/docs/en/build-with-claude/vision)
and [Vercel function limits](https://vercel.com/docs/functions/limitations).
Larger image workloads consume more AI calls/tokens; actual throughput depends
on the existing model, quota and network performance. An unlimited backlog would
need durable background processing, outside this capacity increase.


## Image-reading quality review (v4.4.4)

The review found incomplete image discovery, one-pass OCR with no detail
recovery, discarded uncertainty notes and summaries compressed to three bullets.
The existing mail accounts, AI provider selection, Telegram destination, schedule,
report history and database remain in place.

- Discover lazy-loaded `data-src`/`data-original`, the largest `srcset` candidate,
  CSS/legacy backgrounds, bounded PNG/JPEG data images and percent-encoded CIDs. Image MIME parts marked attachment
  are eligible only when explicitly referenced by the email HTML's CID. Attached
  forwarded emails and documents remain excluded. CSS-sized and decoded tiny
  tracking pixels are skipped; not every tracking resource is identifiable. Failed decodes and tracking pixels
  still consume the shared byte budget, so they cannot bypass download limits.
- Require structured JSON from Gemini and Anthropic for image transcription,
  uncertainty notes and contextual verbatim quotes. Literal quotes are checked
  against OCR text; this is **not proof that OCR matches the image perfectly**.
- First read admitted originals, then selectively retry up to four difficult or
  large images. A native Sharp pipeline corrects orientation and flattens
  transparency, enlarges small tables (up to 2x), or creates four overlapping
  sections covering large images. No generated/super-resolution detail is used.
  Corrupt files, pixel counts, encoded bytes and native processing are bounded.
- Retries share the existing 100-second vision budget, with at most 48 AI calls
  total including originals. A malformed response gets one format retry.
  Authentication/rate-limit failures stop new image calls. Some images may remain
  unread at the budget; Atlas never calls an incomplete crop set complete.
- Preserve uncertainty notes, group multiple transcriptions by image, and expose
  per-image status and pass counts in Settings source inspection. Comparing
  otherwise identical quoted numeric fields flags disagreements between passes.
  This detects some conflicts, not all possible semantic/OCR errors.
- Allow up to six summary bullets per email and preserve up to 12 grounded image
  quotes/email (40/report) alongside the summary, with email/image citations.
  Extra details and input truncation are disclosed. Identical summary quotes are
  not repeated. Prompts remain bounded by serialized UTF-8 bytes; source preview
  remains below the response ceiling. Raw image bytes are not persisted.

Sharp 0.34.5, already installed transitively through Next.js, is now an explicit
pinned dependency for deployment. These transforms are local; downloads still
require exact approved HTTPS hosts with pinned public DNS and bounded redirects.
The host allowlist is unchanged. The known CNS tracking hostname points to a
mail-tracking CNAME; this alone does not prove all URLs there are decorative or
authorize arbitrary redirect destinations.

Image-only PDFs, other document attachments, authenticated ManageBac discussion
pages and inaccessible image hosts still require separate support/access. No
reader can restore text absent from a low-resolution original. An image-heavy
backlog can require more processing than the current function budget; warnings
remain visible and the reporting cutoff never silently skips failed preparation.

### Original image inspection (v4.4.5)

Source previews now show a login-protected **Open original image** link per
image. The endpoint `/api/school-mail/image` reuses the existing Atlas gate,
configured inboxes, date bounds and school sender filter. Stable message identity
and a SHA-256 content digest prevent returning a different source after a failed
or changed download. Responses are bounded raw PNG/JPEG bytes (not base64 JSON),
private/no-store, nosniff and sandboxed. The image metadata catalog contains sizes,
dimensions and digests only, behind the same authentication. Nothing is sent to
Telegram, saved to report history or passed to an LLM by this inspection endpoint.
MIME wire-size metadata is shown separately from decoded byte count so truncated
or corrupt downloads can be distinguished from OCR errors.


### v4.4.6 — complete image downloads and student targeting

Atlas fully decodes admitted PNG/JPEG images before AI extraction. A truncated
inline image gets one larger bounded IMAP FETCH retry using the same UID/part.
Both attempts count against inbox byte/attempt/time budgets; the 4 MiB decoded
image limit remains. Invalid images are visibly incomplete rather than grey-filled
images being treated as readable. Body downloads also use one bounded larger chunk.

The household school-mail profile is **Ahaana Kohli, Grade 8B**, shared in
`src/lib/school-mail/student-profile.ts`. It applies to OCR, recovered sections and
summaries. Full-name and class evidence is required for student-specific PTM/list
bullets. Missing/ambiguous/mismatched evidence is reported for review; general
school instructions and 8B classwide notices remain eligible. Unfiltered roster
facts are never appended to reports. Literal evidence validation cannot guarantee
OCR accuracy; original-image review remains available. No calendar writes occur.
No new environment variables, database migration or services are required.


### v4.4.9 — parent-detail coverage and report reliability

Report and browser-preview quote limits are shared across source images, with
parent actions/materials and conditions prioritised. Later-image ID/refund details
can no longer be displaced solely by earlier-image headings. Existing quote caps
and roster privacy filters remain.

Ordinary notices omit unused student-evidence metadata; only roster/PTM items need
strict identity evidence. All summaries still require valid IDs, categories,
lengths and complete source coverage. A validation retry splits complex notices
into short bullets instead of forcing one abbreviated paragraph.

School reports use an 8192-token output budget and a 1024-token thinking budget on
Gemini 2.5 Flash. Other configured Gemini models receive no unsupported thinking
setting; image OCR and other callers retain their existing model settings. No
credentials, environment variables, database migration or schedule changes.


### v4.4.10 — literal policy-clause backstop

The report and source audit also retain bounded verbatim OCR clauses containing
mandatory requirements, ID cards, deadlines, consent and non-refund/eligibility
conditions, even if the model omitted them from its optional facts. Quotes remain
literal-grounded, linked to the source image and subject to existing caps. Refund,
ID and deadline topics rank above repeated wallet instructions. Roster notices
continue through student-evidence filtering and never append unfiltered clauses.
This cannot prove that OCR itself is accurate; incomplete source warnings remain.


### v4.4.11 — suggested reminders in the daily report

Dated parent actions and upcoming events can include a **Suggested reminders —
not created** section in the shared report text. Telegram delivery and Atlas's
saved report therefore show the same suggestions without a second AI call.
Each suggestion cites its source email and copies a supported date/time from
bounded body/image evidence. Date-only deadlines ask the parent to choose a
notification time; no time, year or lead time is invented. Ambiguous numeric dates,
missing years, unsupported dates/times and conflicting evidence are flagged for
review. Historical dates and times already elapsed at the report-window end are
excluded from upcoming suggestions; the original report bullets remain.

Ahaana Kohli / Grade 8B checks apply before a student-specific suggestion is shown.
A PTM reminder's evidence must stay within the validated row/heading evidence;
a classmate's slot cannot supply her time. Exact duplicate title/date/time
suggestions are consolidated within a report. Existing calendar entries are not
queried or changed. To create a suggested reminder, send the existing Atlas bot a
full “Remind me…” request with the action, date and preferred alert timing (a bare
“yes” does not select a report item). This feature creates no reminders, events,
tasks or notification jobs.
No dependencies, environment variables, database migrations or schedule changes.

- Atlas reads Yahoo and Gmail directly. Focused mocked checks passed for read
  and unread Yahoo mail from CNS (`cnsamanora.mailer@cns.ac.in`) and ManageBac
  (`noreply@managebac.com`), and for direct Gmail school mail.
- Skipped or unreadable attachments appear under **Needs manual review** with
  their filename and type, or just the type if the filename is unavailable.
- Class 8B matching accepts common variants, including `8B`, `8 B`,
  `Class VIII-B` and `Grade 8, Section B`. Atlas flags unverified
  section-specific details for review and withholds the affected reminder suggestion.
- These changes were verified locally. Live intake remains unverified and
  these changes have not been deployed.

### v4.4.12 — shorter school digest

Routine ManageBac account emails are filtered by sender and subject before body
download. Standalone App Store and Google Play badge text is removed before
summarization and from image quotes. The digest puts parent and student actions
and upcoming events first. Unread content and uncertain class details are grouped
under **Needs manual review** by source. When a Grades 7–8 or Class 8B PTM has a
clear upcoming date but Ahaana's slot needs checking, Atlas suggests checking
the slot before the meeting and leaves alert timing to the parent.
