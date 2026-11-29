import {
  htmlBody,
  imageParts,
  imageReferences,
  normalizeCid,
  validatedImage,
  MAX_IMAGE_BYTES,
  type EmailImage,
} from "./images";
import { downloadRemoteImage, ImageRetrievalError } from "./remote-images";
import { ImapFlow } from "imapflow";
import {
  attachmentParts,
  bodyText,
  matchesSender,
  isManageBacAccountMail,
  parseSenders,
  selectBody,
} from "./content";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
import type { ImageFact } from "./image-extraction";
import { completeImage } from "./complete-image";

export interface SchoolMailConfig {
  provider?: "yahoo" | "gmail";
  email?: string;
  password?: string;
  senders?: string;
  folder?: string;
  imageHosts?: string;
  readLimit?: number;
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
  images?: EmailImage[];
  imageText?: string;
  imageStatus?: "none" | "pending" | "complete" | "partial";
  imageNotes?: string[];
  imageFacts?: ImageFact[];
  imageReferenceCount?: number;
  attachments?: { name?: string; type: string; image?: number }[];
  imageAudit?: {
    image: number;
    status: string;
    passes: number;
    notes: string[];
    digest?: string;
    bytes?: number;
    width?: number;
    height?: number;
  }[];
  bodyStatus: "complete" | "truncated" | "unavailable";
}
export interface SchoolMailResult {
  checkedAt: string;
  messages: SchoolEmail[];
  moreCandidates: boolean;
}
export class SchoolMailError extends Error {}
const MAX_BODY_BYTES = limits.bodyBytes;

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
  const imageDeadline = Date.now() + limits.mailboxImagesMs;
  const deadline = setTimeout(() => client.close(), limits.mailboxMs);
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
      const schoolNotices = metadata.filter(
        (m) =>
          m.envelope?.from?.length === 1 &&
          matchesSender(m.envelope.from[0].address ?? "", senders) &&
          !isManageBacAccountMail(
            m.envelope.from[0].address ?? "",
            m.envelope.subject ?? "",
          ),
      );
      if (window && schoolNotices.some((m) => !Number.isFinite(dated(m))))
        result.moreCandidates = true;
      const eligible = schoolNotices
        .filter(
          (m) =>
            !window ||
            (dated(m) >= window.start.valueOf() &&
              dated(m) < window.end.valueOf()),
        )
        .sort((a, b) => b.uid - a.uid);
      const limit = window
        ? 50
        : Math.max(1, Math.min(20, config.readLimit ?? 20));
      result.moreCandidates ||= eligible.length > limit;
      let imageBudget: number = limits.imageBytesPerMailbox;
      let imageAttempts = 0;

      for (const message of eligible.slice(0, limit)) {
        const from = message.envelope!.from![0];
        let body = "";
        let bodyStatus: SchoolEmail["bodyStatus"] = "unavailable";
        const images: EmailImage[] = [];
        const imageIndexes = new Map<(typeof parts)[number], number>();
        const trackingParts = new Set<(typeof parts)[number]>();
        const imageNotes: string[] = [];
        let skippedPixels = 0;
        let html = "";
        const part =
          htmlBody(message.bodyStructure) ?? selectBody(message.bodyStructure);
        if (part) {
          try {
            const downloaded = await client.download(
              String(message.uid),
              part.part || "1",
              {
                uid: true,
                maxBytes: MAX_BODY_BYTES,
                chunkSize: Math.ceil(MAX_BODY_BYTES * 1.4) + 1024,
              },
            );
            const chunks: Buffer[] = [];
            for await (const chunk of downloaded.content)
              chunks.push(Buffer.from(chunk));
            const bytes = Buffer.concat(chunks);
            if (part.type.toLowerCase() === "text/html")
              html = new TextDecoder(downloaded.meta.charset || "utf-8").decode(
                bytes,
              );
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
        const htmlRefs = html ? imageReferences(html) : [];
        const parts = imageParts(
          message.bodyStructure,
          new Set(
            htmlRefs.filter((ref) => /^cid:/i.test(ref)).map(normalizeCid),
          ),
        );
        const refs = html
          ? htmlRefs
          : parts.map((p) =>
              p.id
                ? `cid:${normalizeCid(p.id)}`
                : p.part
                  ? `mime:${p.part}`
                  : "unsupported-image-source",
            );
        for (const reference of refs.slice(0, limits.referencesPerEmail)) {
          if (
            images.length >= limits.imagesPerEmail ||
            imageBudget <= 0 ||
            imageAttempts >= limits.imageAttemptsPerMailbox ||
            Date.now() > imageDeadline
          ) {
            imageNotes.push(
              "Image limit reached; some visual content was not read.",
            );
            break;
          }
          imageAttempts++;
          try {
            const maxBytes = Math.min(MAX_IMAGE_BYTES, imageBudget);
            let image: EmailImage | null = null;
            let mimePart: (typeof parts)[number] | undefined;
            if (/^(cid|mime):/i.test(reference)) {
              const match = (mimePart = parts.find((p) =>
                reference.startsWith("mime:")
                  ? p.part === reference.slice(5)
                  : p.id && normalizeCid(p.id) === normalizeCid(reference),
              ));
              if (
                !match?.part ||
                !["image/png", "image/jpeg"].includes(match.type.toLowerCase())
              )
                throw new Error("Unsupported inline image");
              // BODYSTRUCTURE size can include MIME base64/line wrapping.
              // Enforce the limit on ImapFlow's decoded stream, not wire size.
              for (let pass = 0; pass < 2; pass++) {
                const available = Math.min(MAX_IMAGE_BYTES, imageBudget);
                const downloaded = await client.download(
                  String(message.uid),
                  match.part,
                  {
                    uid: true,
                    maxBytes: available + 1,
                    // A single bounded larger FETCH avoids inter-chunk early
                    // termination seen with Yahoo. Still limit decoded bytes.
                    ...(pass
                      ? { chunkSize: Math.ceil((available + 1) * 1.4) + 1024 }
                      : {}),
                  },
                );
                const chunks: Buffer[] = [];
                let total = 0;
                for await (const chunk of downloaded.content) {
                  imageBudget -= chunk.length;
                  total += chunk.length;
                  if (total > available) {
                    downloaded.content.destroy();
                    throw new Error("Image byte budget reached");
                  }
                  chunks.push(Buffer.from(chunk));
                }
                const bytes = Buffer.concat(chunks);
                try {
                  image = await completeImage(bytes);
                  break;
                } catch {
                  if (
                    pass ||
                    !validatedImage(bytes) ||
                    imageBudget <= 0 ||
                    imageAttempts >= limits.imageAttemptsPerMailbox ||
                    Date.now() >= imageDeadline
                  )
                    throw new Error("Incomplete or corrupt inline image");
                  imageAttempts++;
                }
              }
              if (image) image.mimeBytes = match.size;
            } else if (/^data:image\/(png|jpeg);base64,/i.test(reference)) {
              const encoded = reference
                .slice(reference.indexOf(",") + 1)
                .replace(/\s/g, "");
              if (
                encoded.length > Math.ceil(maxBytes / 3) * 4 ||
                !/^[a-z0-9+/]*={0,2}$/i.test(encoded)
              )
                throw new Error("Inline data image is too large or invalid");
              const decoded = Buffer.from(encoded, "base64");
              imageBudget -= decoded.length;
              image = await completeImage(decoded);
            } else if (/^https:/i.test(reference)) {
              const hosts = (config.imageHosts ?? "")
                .split(";")
                .map((h) => h.trim().toLowerCase())
                .filter(Boolean);
              const host = new URL(reference).hostname;
              if (!hosts.includes(host))
                imageNotes.push(
                  `Hosted image from ${host} needs an approved SCHOOL_MAIL_IMAGE_HOSTS entry.`,
                );
              image = await downloadRemoteImage(reference, hosts, {
                maxBytes,
                deadlineAt: Math.min(
                  imageDeadline,
                  Date.now() + limits.remoteImageMs,
                ),
                onBytes: (bytes) => {
                  imageBudget -= bytes;
                },
              });
            } else throw new Error("Unsupported image source");
            if (!image) throw new Error("Invalid image");
            // Skip decoded tracking pixels even when HTML has no size attrs.
            if ((image.width ?? 4) <= 3 && (image.height ?? 4) <= 3) {
              if (mimePart) trackingParts.add(mimePart);
              skippedPixels++;
              continue;
            }
            if (/^https:/i.test(reference))
              await completeImage(Buffer.from(image.data, "base64"));
            images.push(image);
            if (mimePart) imageIndexes.set(mimePart, images.length);
          } catch (error) {
            imageNotes.push(
              error instanceof ImageRetrievalError
                ? error.message
                : "An embedded or hosted image was not loaded or could not be fully decoded. Check the original email; hosted images also require an approved SCHOOL_MAIL_IMAGE_HOSTS entry.",
            );
          }
        }
        if (refs.length > limits.referencesPerEmail)
          imageNotes.push("Additional image references were not loaded.");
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
          images,
          imageStatus: imageNotes.length
            ? "partial"
            : images.length
              ? "pending"
              : "none",
          imageNotes,
          imageReferenceCount: refs.length - skippedPixels,
          attachments: attachmentParts(message.bodyStructure)
            .filter((file) => !trackingParts.has(file))
            .map((file) => ({
              name: (
                file.dispositionParameters?.filename || file.parameters?.name
              )?.slice(0, 200),
              type: file.type.slice(0, 100),
              image: imageIndexes.get(file),
            })),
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
