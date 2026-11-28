# Yahoo school email — connection and reading

Atlas reuses its existing `imapflow` dependency to connect to Yahoo over TLS at
`imap.mail.yahoo.com:993`. The existing Outlook proof of concept, Telegram bots,
calendar, imports and database are unchanged. No new database or scheduled job
is needed for this first stage.

## Setup

1. In Yahoo Account Security, generate an **app password** named Atlas.
   Use [Yahoo's official instructions](https://help.yahoo.com/kb/SLN15241.html?facet1=customer-service).
   Do not use or share the normal Yahoo account password.
2. Add server-side variables in Vercel (Production only when ready to enable):

   | Variable | Value |
   | --- | --- |
   | `YAHOO_EMAIL` | The full Yahoo mailbox address |
   | `YAHOO_APP_PASSWORD` | The generated Yahoo app password; store as a Secret |
   | `SCHOOL_EMAIL_SENDERS` | Comma-separated actual school/ManageBac From addresses or exact `@domains` |
   | `YAHOO_SCHOOL_FOLDER` | Optional, exact Yahoo folder name; defaults to `INBOX` |

   Example **synthetic** filter: `office@school.example,@school.managebac.example`.
   Inspect real received emails to determine the actual From addresses; do not
   assume ManageBac's sender domain. `@school.example` does not include its
   subdomains; list those separately. Up to 20 entries are supported.
3. Redeploy the approved change after setting variables. For local testing,
   use a gitignored `.env.local` and restart the local server. No secrets belong
   in tracked files, browser inputs, chat messages or command-line arguments.
4. Sign in to Atlas, then open **Settings → School email**
   (`/settings/school-email`). Select **Test connection**. Credentials being
   configured is not proof of connection; only this live check verifies it.
5. Configure sender filters, then select **Read school emails**. Confirm the
   sender, subject, received date, unread status and readable body of a known
   school message. Check in Yahoo that read/unread status has not changed.
6. Send another test school email from an included address and refresh using
   **Read school emails**. Check an unrelated personal email is excluded.

Reference: [Yahoo's IMAP settings](https://help.yahoo.com/kb/imap-settings-sln4075.html).
If Yahoo does not allow generating an app password for this account, connection
remains blocked; do not weaken account security or use unsupported login flows.
A Yahoo-approved OAuth application can be evaluated separately.

## Current behavior and limits

- Manual reads only; no background polling, scheduling, summaries or calendar
  writes. Nothing is sent, moved, deleted or marked read.
- Selects the configured folder in IMAP read-only mode. Uses UID-based reads
  and a UIDVALIDITY + UID identifier so repeated fetches are stable within the
  mailbox generation. No persistent synchronization cursor exists yet.
- Searches the last 30 days with configured From filters, fetches metadata for
  the newest 100 candidates, verifies exact sender addresses/domains locally,
  and reads at most 20 matching messages, newest by mailbox UID first.
  More-results warnings identify bounded results; this is not historical sync.
- Sender matching is a relevance filter, not proof of sender authenticity.
  Later event creation must not treat email content as trusted instructions.
- Reads inline plain text preferentially, otherwise converts HTML to text.
  Handles MIME transfer decoding via ImapFlow and charset decoding via
  TextDecoder. Does not load remote images, render email HTML, follow email
  links, fetch attachments or read attached forwarded messages.
- Limits each body to 32 KiB and explicitly labels unavailable/truncated bodies.
  Unavailable text must not be treated as complete input to a future summary.
- Connections have timeouts and a 45-second operation deadline. Partial body
  failures preserve metadata. Authentication and network errors expose only
  safe messages; raw provider errors and credentials are not logged.
- Both page and action verify Atlas's existing access cookie. No mailbox data
  is cached, persisted to the database or sent to an LLM. Messages remain only
  in the authenticated response/client page until navigation or refresh.
- The Yahoo app password grants mailbox access at Yahoo's permission level;
  this implementation uses only read operations. Revoke it in Yahoo to disconnect,
  then remove the server variables and redeploy.

## Validation and rollout

Unit/integration tests use mock IMAP responses and synthetic messages. They cover
filter normalization/lookalikes, MIME selection, HTML/charset decoding, read-only
selection, metadata-before-download command ordering, UID identity, empty
mailboxes, limits, partial failures, connection cleanup, authentication failures
and action access checks. No test needs a real mailbox password.

Before production: verify the credentialed connection from the actual deployment,
check a known school and ManageBac email, check Yahoo read status, and confirm
unrelated personal messages are excluded. Live connectivity is **not verified**
without configured credentials and sender filters. Deploy only when requested.

## Follow-on design (not implemented)

A later phase can add an existing Vercel cron endpoint with CRON_SECRET and
persistent UIDVALIDITY/UID cursors to ingest new messages idempotently, extract
key details and generate the daily report. Sender/source metadata, unavailable
bodies and receipt time should remain explicit. Calendar suggestions can then
be reviewed before enabling creation with duplicate-event protection. Decide
report time/timezone, delivery channel and approval policy separately. No
orchestration migration is required for email connection and reading.
