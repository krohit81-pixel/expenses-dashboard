import type { MessageStructureObject } from "imapflow";

export function parseSenders(value: string | undefined): string[] {
  const senders = [
    ...new Set(
      (value ?? "")
        .split(/[;,]/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  if (
    senders.length > 20 ||
    senders.some(
      (s) =>
        !/^(?:[a-z0-9.!#$%&'*+/=?^_`{|}~-]+)?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(
          s,
        ),
    )
  ) {
    throw new Error(
      "Use up to 20 semicolon-separated sender email addresses or @domains.",
    );
  }
  return senders;
}

export function matchesSender(address: string, senders: string[]): boolean {
  const normalized = address.trim().toLowerCase();
  return senders.some((sender) =>
    sender.startsWith("@")
      ? normalized.slice(normalized.lastIndexOf("@")) === sender
      : normalized === sender,
  );
}

/** Match transactional templates narrowly so school notices that mention
 * signing in or resetting a password still get through. */
export function isManageBacAccountMail(address: string, subject: string) {
  if (address.trim().toLowerCase() !== "noreply@managebac.com") return false;
  const title = subject
    .trim()
    .replace(/^\[Chatrabhuj Narsee School, Amanora Park Town\]\s*/i, "")
    .replace(/\s+/g, " ");
  return /^(?:new sign[- ]in|password reset request|password reset confirmation|verification code|email verification)$/i.test(
    title,
  );
}

export function isAppStoreBadge(text: string) {
  const label = text
    .trim()
    .replace(/^[•*–-]\s*/, "")
    .replace(/[.!]+$/, "");
  return /^(?:download on the app store|get it on google play)$/i.test(
    label.replace(/\s+/g, " "),
  );
}

export function stripAppStoreBadges(text: string) {
  return (
    text
      .split(/\r?\n/)
      .filter((line) => !isAppStoreBadge(line))
      .join("\n")
      // Remove orphan image labels while retaining the numbering of real images.
      .replace(
        /^\[Image \d+\][ \t]*(?:\n[ \t]*)*(?=\[Image \d+\]|(?![\s\S]))/gm,
        "",
      )
      .trim()
  );
}

/** Inspect MIME metadata only. Do not walk inside an attached file/message. */
export function attachmentParts(
  node: MessageStructureObject | undefined,
): MessageStructureObject[] {
  if (!node) return [];
  const type = node.type.toLowerCase();
  if (
    node.disposition?.toLowerCase() === "attachment" ||
    node.dispositionParameters?.filename ||
    node.parameters?.name ||
    /^(?:application|audio|video|image)\//.test(type)
  )
    return [node];
  return type.startsWith("multipart/")
    ? (node.childNodes ?? []).flatMap(attachmentParts)
    : [];
}

/** Do not descend into attached documents or forwarded message/rfc822 parts. */
export function selectBody(
  node: MessageStructureObject | undefined,
): MessageStructureObject | undefined {
  if (
    !node ||
    node.disposition?.toLowerCase() === "attachment" ||
    node.dispositionParameters?.filename ||
    node.parameters?.name
  )
    return;
  const type = node.type.toLowerCase();
  if (type === "text/plain" || type === "text/html") return node;
  if (!type.startsWith("multipart/")) return;
  const candidates = (node.childNodes ?? [])
    .map(selectBody)
    .filter((part): part is MessageStructureObject => Boolean(part));
  return (
    candidates.find((part) => part.type.toLowerCase() === "text/plain") ??
    candidates[0]
  );
}

export function bodyText(
  bytes: Uint8Array,
  charset: string | undefined,
  html: boolean,
): string {
  const decoded = new TextDecoder(charset || "utf-8").decode(bytes);
  if (!html) return decoded.trim();
  return decoded
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\s*(?:br\b[^>]*|\/p|\/div|\/li|\/tr)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
      const point =
        code[0].toLowerCase() === "x"
          ? parseInt(code.slice(1), 16)
          : Number(code);
      return point > 0 &&
        point <= 0x10ffff &&
        !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point)
        : "�";
    })
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp);/g,
      (_, entity: string) =>
        ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " })[
          entity
        ]!,
    )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n\n")
    .trim();
}
