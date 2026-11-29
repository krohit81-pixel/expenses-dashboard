import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { maxFileBytes, safeArchivePath } from "./model";

const maxArchiveBytes = 250 * 1024 * 1024;
const maxExpandedBytes = 500 * 1024 * 1024;

export async function* archiveFiles(blob: Blob) {
  if (!blob.size || blob.size > maxArchiveBytes)
    throw new Error("ZIP must be between 1 byte and 250 MB.");
  const zip = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  try {
    const entries = [];
    let expanded = 0;
    const seen = new Set<string>();
    for await (const entry of zip.getEntriesGenerator()) {
      if (entries.length >= 300)
        throw new Error("ZIP contains more than 300 entries.");
      entries.push(entry);
      const path = entry.directory
        ? entry.filename.replace(/\/$/, "")
        : entry.filename;
      if (!safeArchivePath(path) || seen.has(path))
        throw new Error("ZIP has an unsafe or duplicate path.");
      seen.add(path);
      if (entry.directory) continue;
      expanded += entry.uncompressedSize;
      if (
        entry.encrypted ||
        !Number.isSafeInteger(entry.uncompressedSize) ||
        entry.uncompressedSize < 0 ||
        entry.uncompressedSize > maxFileBytes ||
        expanded > maxExpandedBytes
      )
        throw new Error(
          "ZIP contains encrypted files or exceeds its extraction limits.",
        );
    }
    for (const entry of entries) {
      if (entry.directory) continue;
      const path = entry.filename;
      if (!/\.(?:pdf|txt)$/i.test(path) || /(?:^|\/)__MACOSX\//.test(path)) {
        yield { path, blob: null };
        continue;
      }
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let size = 0;
      const writer = new WritableStream<Uint8Array>({
        write(chunk) {
          size += chunk.length;
          if (size > maxFileBytes || size > entry.uncompressedSize)
            throw new Error("ZIP entry exceeds its declared size.");
          chunks.push(new Uint8Array(chunk));
        },
      });
      await entry.getData(writer, {
        checkSignature: true,
        useWebWorkers: false,
      });
      if (!size || size !== entry.uncompressedSize)
        throw new Error("ZIP entry failed its size check.");
      yield {
        path,
        blob: new Blob(chunks, {
          type: /\.pdf$/i.test(path) ? "application/pdf" : "text/plain",
        }),
      };
    }
  } finally {
    await zip.close();
  }
}
