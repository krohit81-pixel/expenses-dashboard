import { ImapFlow } from "imapflow";
import { bodyText, matchesSender, parseSenders, selectBody } from "./content";

export interface SchoolMailConfig {
  provider?: "yahoo" | "gmail";
  email?: string;
  password?: string;
  senders?: string;
  folder?: string;
}
export interface SchoolEmail {
  id: string;
  mailbox?: "yahoo" | "gmail";
  messageId?: string;
  sender: string;
  address: string;
  subject: string;
  receivedAt: string | null;
  unread: boolean;
  body: string;
  bodyStatus: "complete" | "truncated" | "unavailable";
}
export interface SchoolMailResult {
  checkedAt: string;
  messages: SchoolEmail[];
  moreCandidates: boolean;
}
export class SchoolMailError extends Error {}
const MAX_BODY_BYTES = 32768;

export async function readSchoolMailbox(
  config: SchoolMailConfig,
  mode: "test" | "read",
  createClient = (options: ConstructorParameters<typeof ImapFlow>[0]) =>
    new ImapFlow(options),
  window?: { start: Date; end: Date },
): Promise<SchoolMailResult> {
  const label = config.provider === "gmail" ? "Gmail" : "Yahoo";
  if (!config.email || !config.password)
    throw new SchoolMailError(
      `Configure ${label} email and app password first.`,
    );
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.email))
    throw new SchoolMailError(`Check the configured ${label} email address.`);
  let senders: string[];
  try {
    senders = parseSenders(config.senders);
  } catch {
    throw new SchoolMailError(
      "Check SCHOOL_EMAIL_SENDERS: use semicolon-separated addresses or @domains (up to 20).",
    );
  }
  if (mode === "read" && !senders.length)
    throw new SchoolMailError(
      "Set SCHOOL_EMAIL_SENDERS to the school and ManageBac sender addresses or @domains before reading emails.",
    );
  const client = createClient({
    host:
      config.provider === "gmail" ? "imap.gmail.com" : "imap.mail.yahoo.com",
    port: 993,
    secure: true,
    auth: {
      user: config.email.trim(),
      pass: config.password.replace(/\s/g, ""),
    },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  // ImapFlow emits socket errors separately as well as rejecting operations.
  // Never log provider errors: they may contain account/server details.
  client.on("error", () => {});
  const deadline = setTimeout(() => client.close(), 45000);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(config.folder?.trim() || "INBOX", {
      readOnly: true,
    });
    try {
      const result: SchoolMailResult = {
        checkedAt: new Date().toISOString(),
        messages: [],
        moreCandidates: false,
      };
      if (mode === "test") return result;
      const since = window
        ? new Date(window.start.valueOf() - 86400000)
        : new Date(Date.now() - 30 * 86400000);
      const clauses = senders.map((from) => ({ from }));
      const found = await client.search(
        {
          since,
          ...(window
            ? { before: new Date(window.end.valueOf() + 86400000) }
            : {}),
          ...(clauses.length === 1 ? clauses[0] : { or: clauses }),
        },
        { uid: true },
      );
      const uids = found || [];
      if (!uids.length) return result;
      const newest = [...uids]
        .sort((a, b) => b - a)
        .slice(0, window ? 500 : 100);
      result.moreCandidates = uids.length > newest.length;
      // Finish FETCH before issuing downloads: commands inside an active
      // fetch iterator can deadlock the IMAP connection.
      const metadata = await client.fetchAll(
        newest,
        {
          envelope: true,
          internalDate: true,
          flags: true,
          bodyStructure: true,
        },
        { uid: true },
      );
      const dated = (m: (typeof metadata)[number]) => {
        const value = m.internalDate ?? m.envelope?.date;
        return value ? new Date(value).valueOf() : NaN;
      };
      if (window && metadata.some((m) => !Number.isFinite(dated(m))))
        result.moreCandidates = true;
      const eligible = metadata
        .filter(
          (m) =>
            m.envelope?.from?.length === 1 &&
            matchesSender(m.envelope.from[0].address ?? "", senders) &&
            (!window ||
              (dated(m) >= window.start.valueOf() &&
                dated(m) < window.end.valueOf())),
        )
        .sort((a, b) => b.uid - a.uid);
      result.moreCandidates ||= eligible.length > (window ? 50 : 20);
      for (const message of eligible.slice(0, window ? 50 : 20)) {
        const from = message.envelope!.from![0];
        let body = "";
        let bodyStatus: SchoolEmail["bodyStatus"] = "unavailable";
        const part = selectBody(message.bodyStructure);
        if (part) {
          try {
            const downloaded = await client.download(
              String(message.uid),
              part.part || "1",
              { uid: true, maxBytes: MAX_BODY_BYTES },
            );
            const chunks: Buffer[] = [];
            for await (const chunk of downloaded.content)
              chunks.push(Buffer.from(chunk));
            const bytes = Buffer.concat(chunks);
            body = bodyText(
              bytes,
              downloaded.meta.charset ?? part.parameters?.charset,
              part.type.toLowerCase() === "text/html",
            );
            bodyStatus =
              bytes.length >= MAX_BODY_BYTES ? "truncated" : "complete";
          } catch {
            /* Preserve metadata and explicitly flag missing body. */
          }
        }
        const date = message.internalDate ?? message.envelope?.date;
        const received = date ? new Date(date) : null;
        result.messages.push({
          mailbox: config.provider ?? "yahoo",
          messageId: message.envelope?.messageId,
          id: `${config.provider ?? "yahoo"}:${config.email.toLowerCase()}:${config.folder || "INBOX"}:${typeof client.mailbox === "object" ? client.mailbox.uidValidity : "unknown"}:${message.uid}`,
          sender: from.name || from.address || "Unknown sender",
          address: from.address!,
          subject: message.envelope?.subject || "(No subject)",
          receivedAt:
            received && Number.isFinite(received.valueOf())
              ? received.toISOString()
              : null,
          unread: !message.flags?.has("\\Seen"),
          body,
          bodyStatus,
        });
      }
      return result;
    } finally {
      lock.release();
    }
  } catch (error) {
    if ((error as { authenticationFailed?: boolean })?.authenticationFailed) {
      throw new SchoolMailError(
        `${label} rejected the login. Check the email address and app password, not your normal account password.`,
      );
    }
    throw new SchoolMailError(
      `Could not read the ${label} mailbox. Check the folder, connection and app password, then retry.`,
    );
  } finally {
    clearTimeout(deadline);
    try {
      if (client.usable) await client.logout();
    } catch {
      /* Always close below. */
    }
    client.close();
  }
}
