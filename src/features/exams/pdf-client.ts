import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Ink } from "./model";

export async function openPdf(url: string) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  return pdfjs.getDocument({
    url,
    cMapUrl: "/ahaana/exams/assets/cmaps/",
    standardFontDataUrl: "/ahaana/exams/assets/standard_fonts/",
    wasmUrl: "/ahaana/exams/assets/wasm/",
    iccUrl: "/ahaana/exams/assets/iccs/",
    disableRange: true,
    disableStream: true,
    maxImageSize: 18_000_000,
    canvasMaxAreaInBytes: 96_000_000,
  });
}

export async function annotatedPdf(
  url: string,
  rendered: PDFDocumentProxy,
  ink: Ink,
) {
  const [{ PDFDocument, rgb }, response] = await Promise.all([
    import("pdf-lib"),
    fetch(url, { cache: "no-store" }),
  ]);
  if (!response.ok) throw new Error("The original PDF is unavailable.");
  const pdf = await PDFDocument.load(await response.arrayBuffer(), {
    updateMetadata: false,
  });
  for (const [pageNumber, strokes] of Object.entries(ink)) {
    const number = Number(pageNumber);
    if (!strokes.length || number > pdf.getPageCount()) continue;
    const shown = await rendered.getPage(number);
    const viewport = shown.getViewport({ scale: 1 });
    const page = pdf.getPage(number - 1);
    for (const stroke of strokes) {
      const parts = stroke.color.slice(1).match(/.{2}/g)!;
      const color = rgb(
        parseInt(parts[0], 16) / 255,
        parseInt(parts[1], 16) / 255,
        parseInt(parts[2], 16) / 255,
      );
      const left = viewport.convertToPdfPoint(0, 0);
      const right = viewport.convertToPdfPoint(viewport.width, 0);
      const thickness =
        stroke.width * Math.hypot(right[0] - left[0], right[1] - left[1]);
      const path = stroke.points.map(([x, y]) => {
        const [pdfX, pdfY] = viewport.convertToPdfPoint(
          x * viewport.width,
          y * viewport.height,
        );
        return { x: pdfX, y: pdfY };
      });
      for (let i = 0; i < path.length; i++) {
        page.drawCircle({ ...path[i], size: thickness / 2, color });
        if (i)
          page.drawLine({ start: path[i - 1], end: path[i], thickness, color });
      }
    }
  }
  return new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
}
