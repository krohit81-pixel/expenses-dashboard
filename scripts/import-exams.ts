import { openAsBlob } from "node:fs";
import { basename } from "node:path";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { archiveFiles } from "../src/features/exams/archive";
import {
  classify,
  kinds,
  metadataSchema,
  paperIdentity,
} from "../src/features/exams/model";
import { validateBytes } from "../src/features/exams/validate";

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { write: { type: "boolean" }, source: { type: "string" } },
  });
  if (positionals.length !== 1)
    throw new Error("Provide one local ZIP path. Add --write to import.");
  const [path] = positionals;
  const sourceCollection = values.source || basename(path);
  const blob = await openAsBlob(path, { type: "application/zip" });
  const counts = {
    sourceFiles: 0,
    pdf: 0,
    text: 0,
    validated: 0,
    written: 0,
    duplicates: 0,
    skipped: 0,
    errors: 0,
  };
  const groups = new Map<string, Set<string>>();
  const inventory = Object.fromEntries(
    kinds.map((kind) => [kind, 0]),
  ) as Record<(typeof kinds)[number], number>;
  const files: { path: string; status: string; sha256?: string }[] = [];
  const seen = new Set<string>();
  const target = values.write
    ? await import("../src/features/exams/store")
    : null;
  for await (const file of archiveFiles(blob)) {
    counts.sourceFiles++;
    if (/\.pdf$/i.test(file.path)) counts.pdf++;
    if (/\.txt$/i.test(file.path)) counts.text++;
    const parsed = metadataSchema.safeParse(classify(file.path));
    if (!file.blob || !parsed.success) {
      counts.skipped++;
      files.push({
        path: file.path,
        status: "Skipped: unsupported or needs classification",
      });
      continue;
    }
    const metadata = parsed.data;
    const identity = paperIdentity(metadata);
    const key = JSON.stringify([identity, metadata.kind, metadata.slot]);
    try {
      const bytes = new Uint8Array(await file.blob.arrayBuffer());
      await validateBytes(bytes, file.blob.type);
      counts.validated++;
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (seen.has(`${key}:${sha256}`)) {
        counts.duplicates++;
        files.push({ path: file.path, status: "Duplicate in archive", sha256 });
        continue;
      }
      seen.add(`${key}:${sha256}`);
      inventory[metadata.kind]++;
      const group = groups.get(identity) ?? new Set<string>();
      group.add(metadata.kind);
      groups.set(identity, group);
      if (target) {
        const stored = await target.storeObject(bytes, file.blob.type);
        const result = await target.associateDocument(metadata, {
          ...stored,
          size: bytes.length,
          type: file.blob.type,
          path: file.path,
          sourceCollection,
        });
        if (result.duplicate) counts.duplicates++;
        else counts.written++;
        files.push({
          path: file.path,
          status: result.duplicate ? "Already imported" : "Imported",
          sha256,
        });
      } else files.push({ path: file.path, status: "Validated", sha256 });
    } catch (error) {
      counts.errors++;
      files.push({
        path: file.path,
        status:
          error instanceof Error
            ? error.message
            : "Storage or database write failed",
      });
    }
  }
  const incomplete = [...groups]
    .filter(([, types]) => !types.has("INFO"))
    .flatMap(([id, types]) => {
      const missing = ["QP", "MS"].filter((kind) => !types.has(kind));
      return missing.length || types.has("INSERT")
        ? [
            {
              paper: JSON.parse(id),
              missing,
              insertPresent: types.has("INSERT"),
            },
          ]
        : [];
    });
  console.log(
    JSON.stringify(
      {
        sourceCollection,
        mode: target ? "import" : "dry-run",
        counts,
        inventory,
        incomplete,
        files,
      },
      null,
      2,
    ),
  );
  if (counts.errors || counts.skipped) process.exitCode = 1;
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Exam import failed.");
  process.exitCode = 1;
});
