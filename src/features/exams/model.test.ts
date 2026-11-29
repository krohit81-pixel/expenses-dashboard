import { expect, it } from "vitest";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { PDFDocument } from "pdf-lib";
import { archiveFiles } from "./archive";
import {
  classify,
  inkSchema,
  paperIdentity,
  percentage,
  safeArchivePath,
  secondsSpent,
} from "./model";
import { progress } from "./progress";
import type { StudentLibrary } from "./records";
import { validateBytes } from "./validate";

it("matches official QP / MS / inserts by identity and supports classification from folders", () => {
  const qp = classify("Mathematics/2025/April/0862_2025_April_P01_QP.pdf")!;
  const ms = classify("Mathematics/2025/April/P01_MS.pdf")!;
  const insert = classify("0861_2025_April_P02_INSERT_2.pdf")!;
  expect([qp.paper, qp.session, qp.kind]).toEqual(["1", "April", "QP"]);
  expect(ms.kind).toBe("MS");
  expect(paperIdentity(qp)).toBe(paperIdentity(ms));
  expect([insert.subject, insert.kind, insert.slot]).toEqual([
    "English",
    "INSERT",
    "2",
  ]);
  expect(classify("Global Perspectives/assessment.txt")?.kind).toBe("INFO");
  expect(classify("IGCSE/0580_2025_June_P23_QP.pdf")?.qualification).toBe(
    "IGCSE",
  );
  expect(classify("not-matched.pdf")).toBeUndefined();
});

it("validates readable PDFs and rejects invalid binary input", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Maths worksheet");
  await expect(
    validateBytes(await pdf.save(), "application/pdf"),
  ).resolves.toBeUndefined();
  await expect(
    validateBytes(new TextEncoder().encode("PDF"), "application/pdf"),
  ).rejects.toThrow("signature");
  await expect(
    validateBytes(
      new TextEncoder().encode("%PDF-\nmalformed"),
      "application/pdf",
    ),
  ).rejects.toThrow("unreadable");
});

it("reconciles ZIP entries with checked extraction and rejects traversal", async () => {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add(
    "Global Perspectives/assessment.txt",
    new TextReader("Read me"),
  );
  await zip.add("ignored.webp", new TextReader("Ignore me"));
  const items = [];
  for await (const file of archiveFiles(await zip.close())) items.push(file);
  expect(await items[0].blob?.text()).toBe("Read me");
  expect(items[1].blob).toBeNull();
  for (const name of [
    "../x.pdf",
    "/x.pdf",
    "a/../../x.pdf",
    "C:/x.pdf",
    "a\\x.pdf",
  ])
    expect(safeArchivePath(name)).toBe(false);
  const safeName = "xx/x.txt";
  const valid = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await valid.add(safeName, new TextReader("a"));
  const bytes = Buffer.from(await (await valid.close()).arrayBuffer());
  for (const match of bytes.toString("latin1").matchAll(/xx\/x\.txt/g))
    bytes.write("../x.txt", match.index!, "ascii");
  await expect(
    (async () => {
      for await (const entry of archiveFiles(new Blob([new Uint8Array(bytes)])))
        void entry;
    })(),
  ).rejects.toThrow("unsafe");
});

it("keeps a 60-minute countdown across clock reads and validates page-local ink", () => {
  const since = "2025-05-01T04:00:00Z";
  expect(
    3600 - secondsSpent(0, since, Date.parse("2025-05-01T04:38:41Z")),
  ).toBe(1279);
  expect(secondsSpent(400, null, Date.now())).toBe(400);
  expect(
    inkSchema.safeParse({
      1: [{ color: "#18294a", width: 0.003, points: [[0.375, 0.58]] }],
    }).success,
  ).toBe(true);
  expect(
    inkSchema.safeParse({
      2: [{ color: "#18294a", width: 0.003, points: [[1.2, 0.58]] }],
    }).success,
  ).toBe(false);
});

it("counts unique completed papers separately from attempts and computes percentages", () => {
  const library = {
    papers: [],
    documents: [
      { kind: "QP", paper_id: "a" },
      { kind: "MS", paper_id: "b" },
    ],
    attempts: [
      {
        id: "1",
        paper_id: "a",
        status: "marked",
        score: 37,
        maximum_marks: 50,
      },
      {
        id: "2",
        paper_id: "a",
        status: "submitted",
        score: null,
        maximum_marks: 50,
      },
      {
        id: "3",
        paper_id: "a",
        status: "in_progress",
        score: null,
        maximum_marks: 50,
      },
    ],
  } as unknown as StudentLibrary;
  const result = progress(library);
  expect(result.available.size).toBe(1);
  expect(result.completed.size).toBe(1);
  expect(result.inProgress.size).toBe(1);
  expect(result.scored[0].percent).toBe(74);
  expect(percentage(1, 3)).toBe(33.3);
});
