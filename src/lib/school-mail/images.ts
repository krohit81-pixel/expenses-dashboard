import type { MessageStructureObject } from "imapflow";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
export interface EmailImage {
  mediaType: "image/png" | "image/jpeg";
  data: string;
}
export const MAX_IMAGE_BYTES = limits.imageBytes;
export function htmlBody(
  node: MessageStructureObject | undefined,
): MessageStructureObject | undefined {
  if (
    !node ||
    node.disposition?.toLowerCase() === "attachment" ||
    node.type.toLowerCase() === "message/rfc822"
  )
    return;
  if (
    node.type.toLowerCase() === "text/html" &&
    !node.dispositionParameters?.filename &&
    !node.parameters?.name
  )
    return node;
  if (!node.type.toLowerCase().startsWith("multipart/")) return;
  for (const child of node.childNodes ?? []) {
    const found = htmlBody(child);
    if (found) return found;
  }
}
export function imageParts(
  node: MessageStructureObject | undefined,
): MessageStructureObject[] {
  if (
    !node ||
    node.disposition?.toLowerCase() === "attachment" ||
    node.type.toLowerCase() === "message/rfc822"
  )
    return [];
  if (node.type.toLowerCase().startsWith("image/")) return [node];
  if (!node.type.toLowerCase().startsWith("multipart/")) return [];
  return (node.childNodes ?? []).flatMap(imageParts);
}
export function normalizeCid(id: string): string {
  try {
    return decodeURIComponent(
      id.replace(/^cid:/i, "").replace(/^<|>$/g, ""),
    ).trim();
  } catch {
    return "";
  }
}
export function imageReferences(html: string): string[] {
  const refs: string[] = [];
  for (const match of html.matchAll(/<img\b([^>]*)>/gi)) {
    const tag = match[1];
    const width = tag.match(/\bwidth\s*=\s*["']?(\d+)/i)?.[1];
    const height = tag.match(/\bheight\s*=\s*["']?(\d+)/i)?.[1];
    if (width && height && Number(width) <= 3 && Number(height) <= 3) continue;
    const src = tag.match(
      /(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
    );
    const value = src
      ? (src[1] ?? src[2] ?? src[3]).replace(/&amp;/gi, "&").trim()
      : "";
    refs.push(value || "unsupported-image-source");
  }
  if (/background(?:-image)?\s*:[^;]*url\(/i.test(html))
    refs.push("unsupported-background-image");
  return [...new Set(refs)];
}
export function validatedImage(bytes: Buffer): EmailImage | null {
  if (bytes.length > MAX_IMAGE_BYTES || bytes.length < 24) return null;
  let width = 0,
    height = 0,
    mediaType: EmailImage["mediaType"];
  if (
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.toString("ascii", 12, 16) === "IHDR"
  ) {
    mediaType = "image/png";
    width = bytes.readUInt32BE(16);
    height = bytes.readUInt32BE(20);
  } else if (bytes[0] === 255 && bytes[1] === 216) {
    mediaType = "image/jpeg";
    for (let i = 2; i + 8 < bytes.length;) {
      if (bytes[i++] !== 255) continue;
      const marker = bytes[i++];
      if (marker === 216 || marker === 217) continue;
      const size = bytes.readUInt16BE(i);
      if (size < 2 || i + size > bytes.length) return null;
      if (
        [
          192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207,
        ].includes(marker)
      ) {
        height = bytes.readUInt16BE(i + 3);
        width = bytes.readUInt16BE(i + 5);
        break;
      }
      i += size;
    }
  } else return null;
  if (
    width <= 0 ||
    height <= 0 ||
    width * height > limits.imagePixels ||
    width > limits.imageDimension ||
    height > limits.imageDimension
  )
    return null;
  return { mediaType, data: bytes.toString("base64") };
}
