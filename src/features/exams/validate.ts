import { PDFDocument } from "pdf-lib";
import { maxFileBytes } from "./model";

export async function validateBytes(bytes: Uint8Array, type: string) {
  if (!bytes.length || bytes.length > maxFileBytes)
    throw new Error("File exceeds the 25 MB limit or is empty.");
  if (type === "application/pdf") {
    if (Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-")
      throw new Error("Invalid PDF signature.");
    try {
      const doc = await PDFDocument.load(bytes, { updateMetadata: false });
      if (!doc.getPageCount() || doc.getPageCount() > 300)
        throw new Error("page count");
      // Reading every page's bounds catches broken page trees before import.
      for (const page of doc.getPages()) {
        const { width, height } = page.getSize();
        if (
          !Number.isFinite(width) ||
          !Number.isFinite(height) ||
          width <= 0 ||
          height <= 0
        )
          throw new Error("bounds");
      }
    } catch {
      throw new Error("PDF is unreadable, encrypted or exceeds 300 pages.");
    }
  } else if (type === "text/plain") {
    try {
      if (
        new TextDecoder("utf-8", { fatal: true }).decode(bytes).includes("\0")
      )
        throw new Error("binary");
    } catch {
      throw new Error("Supporting text must be readable UTF-8.");
    }
  } else if (type === "image/jpeg" || type === "image/png") {
    const { default: sharp } = await import("sharp");
    try {
      const info = await sharp(bytes, {
        limitInputPixels: 30_000_000,
      }).metadata();
      if (info.format !== (type === "image/png" ? "png" : "jpeg"))
        throw new Error("format");
      // Decode the payload with bounded dimensions before accepting it.
      await sharp(bytes, { limitInputPixels: 30_000_000 })
        .resize({ width: 64, withoutEnlargement: true })
        .toBuffer();
    } catch {
      throw new Error("Upload a readable JPEG or PNG image.");
    }
  } else throw new Error("Unsupported file type.");
}
