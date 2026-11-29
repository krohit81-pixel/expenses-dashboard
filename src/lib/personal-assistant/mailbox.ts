import "server-only";
import { createHash } from "node:crypto";
import { ImapFlow, type MessageStructureObject } from "imapflow";
import { z } from "zod";
import { serverEnv } from "@/lib/env/server";
import {
  bodyText,
  selectBody,
  attachmentParts,
} from "@/lib/school-mail/content";
import { extractPdfText } from "@/lib/pdf/extract-text";
import { isSensitiveMail, redactMailText } from "./privacy";

export const mailboxNames = ["Yahoo", "Gmail"] as const;
export type Mailbox = (typeof mailboxNames)[number];
export const mailRefSchema = z.object({
  mailbox: z.enum(mailboxNames),
  uid: z.number().int().positive(),
  uidValidity: z.string().regex(/^\d+$/),
  sender: z.string().max(180),
  subject: z.string().max(200),
  received: z.string().datetime(),
  active: z.boolean().optional(),
  fingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export type MailRef = z.infer<typeof mailRefSchema>;
export type MailDetail = {
  ref: MailRef;
  text: string;
  attachments: string[];
  attachmentNote?: string;
};

const DAY = 86_400_000;
const BODY_LIMIT = 12 * 1024;
const FILE_LIMIT = 1024 * 1024;
const HEADERS_LIMIT = 40;
const clean = (value: string, max: number) =>
  redactMailText(value).replace(/\s+/g, " ").trim().slice(0, max);

async function readMailbox<T>(
  mailbox: Mailbox,
  work: (client: ImapFlow, validity: string) => Promise<T>,
) {
  const gmail = mailbox === "Gmail";
  const user = gmail ? serverEnv.GMAIL_EMAIL : serverEnv.YAHOO_EMAIL;
  const pass = gmail
    ? serverEnv.GMAIL_APP_PASSWORD
    : serverEnv.YAHOO_APP_PASSWORD;
  if (!user || !pass) throw new Error("Mailbox unavailable");
  const client = new ImapFlow({
    host: gmail ? "imap.gmail.com" : "imap.mail.yahoo.com",
    port: 993,
    secure: true,
    auth: { user, pass: pass.replace(/\s/g, "") },
    disableAutoIdle: true,
    logger: false,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
  });
  client.on("error", () => {});
  const deadline = setTimeout(() => client.close(), 15_000);
  try {
    await client.connect();
    // Both the SELECT and the actual FETCH remain read-only.
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      if (!client.mailbox) throw new Error("INBOX unavailable");
      return await work(client, client.mailbox.uidValidity.toString());
    } finally {
      lock.release();
    }
  } finally {
    clearTimeout(deadline);
    client.close();
  }
}

export async function searchInbox(
  mailbox: Mailbox,
  range: { start: Date; end: Date },
  sender?: string,
) {
  return readMailbox(mailbox, async (client, uidValidity) => {
    // IMAP dates have day granularity and vary by server timezone. Fetch a
    // slightly wider window and then compare each UTC internal timestamp.
    const uids =
      (await client.search(
        {
          since: new Date(+range.start - DAY),
          before: new Date(+range.end + DAY),
          ...(sender ? { or: [{ from: sender }, { subject: sender }] } : {}),
        },
        { uid: true },
      )) || [];
    if (!uids.length) return { mailbox, total: 0, refs: [], limited: false };
    const recent = uids.sort((a, b) => b - a).slice(0, HEADERS_LIMIT);
    const metadata = await client.fetchAll(
      recent,
      { envelope: true, internalDate: true },
      { uid: true },
    );
    const refs = metadata.flatMap((item): MailRef[] => {
      const received = item.internalDate
        ? new Date(item.internalDate)
        : undefined;
      if (
        !received ||
        !Number.isFinite(+received) ||
        received < range.start ||
        received >= range.end
      )
        return [];
      const subject = item.envelope?.subject ?? "(no subject)";
      if (isSensitiveMail(subject)) return [];
      const from = item.envelope?.from?.[0];
      return [
        {
          mailbox,
          uid: item.uid,
          uidValidity,
          sender: clean(from?.address ?? from?.name ?? "Unknown sender", 180),
          subject: clean(subject, 200),
          received: received.toISOString(),
          fingerprint: item.envelope?.messageId
            ? createHash("sha256").update(item.envelope.messageId).digest("hex")
            : undefined,
        },
      ];
    });
    return {
      mailbox,
      total: refs.length,
      refs,
      limited:
        uids.length > recent.length ||
        metadata.length < recent.length ||
        metadata.some(
          (item) =>
            !item.internalDate ||
            !Number.isFinite(+new Date(item.internalDate)),
        ),
    };
  });
}

async function download(
  client: ImapFlow,
  uid: number,
  part: MessageStructureObject,
  limit: number,
) {
  const result = await client.download(String(uid), part.part || "1", {
    uid: true,
    maxBytes: limit + 1,
    chunkSize: Math.ceil(limit * 1.4) + 1024,
  });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const data of result.content) {
    const bytes = Buffer.from(data);
    size += bytes.length;
    if (size > limit) {
      result.content.destroy();
      return {
        bytes: Buffer.concat([
          ...chunks,
          bytes.subarray(0, limit - (size - bytes.length)),
        ]),
        charset: result.meta.charset,
        truncated: true,
      };
    }
    chunks.push(bytes);
  }
  return {
    bytes: Buffer.concat(chunks),
    charset: result.meta.charset,
    truncated: false,
  };
}

/** Reuse one read-only inbox session for the bounded review batch. */
export async function readInboxBodies(mailbox: Mailbox, refs: MailRef[]) {
  const bodies = new Map<MailRef, MailDetail>();
  if (!refs.length) return bodies;
  try {
    await readMailbox(mailbox, async (client, validity) => {
      for (const ref of refs) {
        if (ref.mailbox !== mailbox || ref.uidValidity !== validity) continue;
        try {
          const detail = await readMail(client, ref);
          if (detail.text) bodies.set(ref, detail);
        } catch {
          if (!client.usable) break;
        }
      }
    });
  } catch {
    // Return any bodies obtained before the connection failed. The digest
    // reports how many candidates could only be reviewed from headers.
  }
  return bodies;
}

export async function readReferencedMail(
  ref: MailRef,
  attachmentIndex?: number,
): Promise<MailDetail> {
  return readMailbox(ref.mailbox, async (client, validity) => {
    if (validity !== ref.uidValidity) throw new Error("Mailbox changed");
    return readMail(client, ref, attachmentIndex);
  });
}

async function readMail(
  client: ImapFlow,
  ref: MailRef,
  attachmentIndex?: number,
): Promise<MailDetail> {
  const result = await client.fetchOne(
    String(ref.uid),
    { bodyStructure: true, envelope: true },
    { uid: true },
  );
  if (!result || isSensitiveMail(result.envelope?.subject ?? ""))
    throw new Error("Message unavailable");
  const parts = attachmentParts(result.bodyStructure);
  const attachments = parts
    .slice(0, 8)
    .map((part) =>
      clean(
        part.dispositionParameters?.filename ||
          part.parameters?.name ||
          part.type,
        100,
      ),
    );
  if (attachmentIndex !== undefined) {
    if (!attachments.length)
      return {
        ref,
        text: "",
        attachments,
        attachmentNote: "This email has no attachments I can inspect.",
      };
    if (attachmentIndex === 0 && attachments.length !== 1)
      return {
        ref,
        text: "",
        attachments,
        attachmentNote: "Which attachment should I read?",
      };
    const part = parts[attachmentIndex === 0 ? 0 : attachmentIndex - 1];
    if (
      !part?.part ||
      !["application/pdf", "text/plain"].includes(part.type.toLowerCase())
    )
      return {
        ref,
        text: "",
        attachments,
        attachmentNote:
          "I can read text PDFs and plain-text attachments. Images and scans need manual review.",
      };
    // BODYSTRUCTURE size is MIME-encoded. Enforce the decoded cap too.
    if (part.size && part.size > FILE_LIMIT * 1.4)
      return {
        ref,
        text: "",
        attachments,
        attachmentNote: "This attachment exceeds the reading limit.",
      };
    try {
      const file = await download(client, ref.uid, part, FILE_LIMIT);
      if (file.truncated)
        return {
          ref,
          text: "",
          attachments,
          attachmentNote: "This attachment exceeds the reading limit.",
        };
      const pdf = part.type.toLowerCase() === "application/pdf";
      if (pdf && !file.bytes.subarray(0, 5).equals(Buffer.from("%PDF-")))
        throw new Error("Invalid PDF");
      const text = redactMailText(
        pdf
          ? (await extractPdfText(file.bytes, undefined, { maxPages: 10 })).text
          : bodyText(file.bytes, file.charset, false),
      ).trim();
      return {
        ref,
        text: text.slice(0, 9000),
        attachments,
        attachmentNote:
          text.length > 9000
            ? "I could review only the first part of the attachment."
            : text
              ? undefined
              : "No readable text was found. The attachment may be a scan.",
      };
    } catch {
      return {
        ref,
        text: "",
        attachments,
        attachmentNote:
          "I could not read that attachment. It may be locked, damaged, or exceed 10 PDF pages.",
      };
    }
  }
  const part = selectBody(result.bodyStructure);
  if (!part)
    return {
      ref,
      text: "",
      attachments,
      attachmentNote: "No readable message body was found.",
    };
  const file = await download(client, ref.uid, part, BODY_LIMIT);
  const text = redactMailText(
    bodyText(file.bytes, file.charset, part.type.toLowerCase() === "text/html"),
  ).slice(0, 9000);
  return {
    ref,
    text,
    attachments,
    attachmentNote: file.truncated
      ? "The email body was truncated."
      : undefined,
  };
}
