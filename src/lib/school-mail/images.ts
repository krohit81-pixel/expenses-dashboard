import type { MessageStructureObject } from "imapflow";
import { SCHOOL_MAIL_LIMITS as limits } from "./limits";
export interface EmailImage {
  mediaType: "image/png" | "image/jpeg";
  data: string;
  width?: number;
  height?: number;
  mimeBytes?: number;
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
  referencedCids = new Set<string>(),
): MessageStructureObject[] {
  if (
    !node ||
    (node.disposition?.toLowerCase() === "attachment" &&
      !(
        node.type.toLowerCase().startsWith("image/") &&
        node.id &&
        referencedCids.has(normalizeCid(node.id))
      )) ||
    node.type.toLowerCase() === "message/rfc822"
  )
    return [];
  if (node.type.toLowerCase().startsWith("image/")) return [node];
  if (!node.type.toLowerCase().startsWith("multipart/")) return [];
  return (node.childNodes ?? []).flatMap((child) =>
    imageParts(child, referencedCids),
  );
}
export function normalizeCid(id: string): string {
  try {
    return decodeURIComponent(id.replace(/^cid:/i, ""))
      .trim()
      .replace(/^<|>$/g, "");
  } catch {
    return "";
  }
}
export function imageReferences(html: string): string[] {
  const decode = (value: string) =>
    value
      .replace(/&amp;/gi, "&")
      .replace(/&quot;/gi, '"')
      .replace(/&#(?:0*39|x0*27);/gi, "'");
  const refs: string[] = [];
  for (const match of html.matchAll(/<img\b([^>]*)>/gi)) {
    const tag = match[1];
    const style = tag.match(/\bstyle\s*=\s*["']([^"']*)["']/i)?.[1] ?? "";
    const width =
      tag.match(/\bwidth\s*=\s*["']?(\d+)/i)?.[1] ??
      style.match(/(?:^|;)\s*width\s*:\s*(\d+)px\s*(?:;|$)/i)?.[1];
    const height =
      tag.match(/\bheight\s*=\s*["']?(\d+)/i)?.[1] ??
      style.match(/(?:^|;)\s*height\s*:\s*(\d+)px\s*(?:;|$)/i)?.[1];
    if (width && height && Number(width) <= 3 && Number(height) <= 3) continue;
    const attr = (name: string) => {
      const match = tag.match(
        new RegExp(
          `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
          "i",
        ),
      );
      return match ? decode(match[1] ?? match[2] ?? match[3]).trim() : "";
    };
    const srcset = attr("data-srcset") || attr("srcset");
    const best = srcset
      .split(",")
      .map((part) => part.trim().match(/^(\S+)\s+(\d+(?:\.\d+)?)(?:w|x)$/))
      .filter(Boolean)
      .sort((a, b) => Number(b![2]) - Number(a![2]))[0]?.[1];
    const value =
      attr("data-original") || best || attr("data-src") || attr("src");
    refs.push(value || "unsupported-image-source");
  }
  for (const match of html.matchAll(
    /background(?:-image)?\s*:[^;]*?url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]+))\s*\)/gi,
  ))
    refs.push(
      decode(match[1] ?? match[2] ?? match[3]).replace(/^["']|["']$/g, ""),
    );
  for (const match of html.matchAll(
    /\bbackground\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
  ))
    refs.push(decode(match[1] ?? match[2]));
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
  return { mediaType, data: bytes.toString("base64"), width, height };
}
