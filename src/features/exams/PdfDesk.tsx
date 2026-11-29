"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ArrowLeft,
  ArrowRight,
  Eraser,
  Minus,
  Pencil,
  Plus,
  Redo2,
  Undo2,
} from "lucide-react";
import { field, secondary } from "./Library";
import type { Ink, Stroke } from "./model";
import { annotatedPdf, openPdf } from "./pdf-client";

const colors: Stroke["color"][] = ["#18294a", "#175abe", "#bc3041", "#127154"];
const widths = [0.0017, 0.003, 0.0055];
const blank: Stroke[] = [];
const round = (value: number) =>
  Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
const controls = secondary + " px-3 text-sm";

function strokeShape(stroke: Stroke, height: number, key: number | string) {
  const radius = stroke.width * 500;
  if (stroke.points.length === 1) {
    const [x, y] = stroke.points[0];
    return (
      <circle
        key={key}
        cx={x * 1000}
        cy={y * height}
        r={radius}
        fill={stroke.color}
      />
    );
  }
  return (
    <polyline
      key={key}
      points={stroke.points
        .map(([x, y]) => `${x * 1000},${y * height}`)
        .join(" ")}
      fill="none"
      stroke={stroke.color}
      strokeWidth={radius * 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}
function distance(
  x: number,
  y: number,
  a: Stroke["points"][number],
  b: Stroke["points"][number],
) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const proportion =
    dx || dy
      ? Math.max(
          0,
          Math.min(
            1,
            ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy),
          ),
        )
      : 0;
  return Math.hypot(x - a[0] - proportion * dx, y - a[1] - proportion * dy);
}

export function PdfDesk({
  url,
  ink,
  editable,
  change,
  exportName,
}: {
  url: string;
  ink: Ink;
  editable?: boolean;
  change?: (ink: Ink) => void;
  exportName?: string;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState(1.414);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [color, setColor] = useState<Stroke["color"]>(colors[0]);
  const [penWidth, setPenWidth] = useState(widths[1]);
  const [eraser, setEraser] = useState(false);
  const [finger, setFinger] = useState(false);
  const [draft, setDraft] = useState<Stroke>();
  const current = useRef<{
    pointer: number;
    stroke?: Stroke;
    remaining?: Stroke[];
  } | null>(null);
  const [erasePreview, setErasePreview] = useState<Stroke[]>();
  const [undo, setUndo] = useState<Record<number, Stroke[][]>>({});
  const [redo, setRedo] = useState<Record<number, Stroke[][]>>({});
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const svgHeight = 1000 * ratio;
  const shownWidth = Math.max(180, Math.round(width * zoom));
  const committed = ink[String(page)] ?? blank;

  useEffect(() => {
    let active = true;
    let task: Awaited<ReturnType<typeof openPdf>> | undefined;
    openPdf(url)
      .then(async (opened) => {
        task = opened;
        if (!active) {
          await opened.destroy();
          return;
        }
        const document = await opened.promise;
        if (active) setPdf(document);
      })
      .catch(() => {
        if (active)
          setError(
            "Couldn’t render this PDF. Open the original to use iPad Markup.",
          );
      });
    return () => {
      active = false;
      if (task) void task.destroy().catch(() => {});
    };
  }, [url]);

  useEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const observer = new ResizeObserver(() =>
      setWidth(Math.max(180, container.clientWidth)),
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !target || !width) return;
    let cancelled = false;
    let render: { cancel: () => void; promise: Promise<unknown> } | undefined;
    let activePage:
      Awaited<ReturnType<PDFDocumentProxy["getPage"]>> | undefined;
    void pdf
      .getPage(page)
      .then(async (p) => {
        if (cancelled) return;
        activePage = p;
        const native = p.getViewport({ scale: 1 });
        setRatio(native.height / native.width);
        const scale = Math.min(
          (shownWidth * Math.min(window.devicePixelRatio, 2)) / native.width,
          Math.sqrt(5_000_000 / (native.width * native.height)),
        );
        const viewport = p.getViewport({ scale });
        target.width = Math.ceil(viewport.width);
        target.height = Math.ceil(viewport.height);
        const context = target.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        render = p.render({ canvas: target, canvasContext: context, viewport });
        await render.promise;
      })
      .catch(() => {
        if (!cancelled)
          setError("Couldn’t render this page. Try opening the original.");
      });
    return () => {
      cancelled = true;
      render?.cancel();
      if (render)
        void render.promise.catch(() => {}).then(() => activePage?.cleanup());
    };
  }, [pdf, page, shownWidth, width]);

  function coordinates(
    event: Pick<PointerEvent, "clientX" | "clientY">,
    rect: DOMRect,
  ): Stroke["points"][number] {
    return [
      round((event.clientX - rect.left) / rect.width),
      round((event.clientY - rect.top) / rect.height),
    ];
  }
  function eraseAt(point: Stroke["points"][number], strokes: Stroke[]) {
    return strokes.filter(
      (stroke) =>
        !stroke.points.some(
          (end, i) =>
            distance(
              point[0],
              point[1],
              stroke.points[Math.max(0, i - 1)],
              end,
            ) < 0.013,
        ),
    );
  }
  function pointerDown(event: PointerEvent<SVGSVGElement>) {
    if (
      !editable ||
      !change ||
      current.current ||
      event.button !== 0 ||
      (event.pointerType === "touch" && !finger)
    )
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = coordinates(
      event,
      event.currentTarget.getBoundingClientRect(),
    );
    if (eraser) {
      const remaining = eraseAt(point, committed);
      current.current = {
        pointer: event.pointerId,
        remaining,
      };
      setErasePreview(remaining);
    } else {
      const stroke = { color, width: penWidth, points: [point] };
      current.current = { pointer: event.pointerId, stroke };
      setDraft(stroke);
    }
  }
  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const active = current.current;
    if (!active || active.pointer !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const samples = event.nativeEvent.getCoalescedEvents?.();
    for (const sample of samples?.length ? samples : [event]) {
      const point = coordinates(sample, rect);
      if (active.stroke) {
        const prior = active.stroke.points.at(-1)!;
        if (
          active.stroke.points.length < 5000 &&
          Math.hypot(prior[0] - point[0], prior[1] - point[1]) >= 0.00045
        )
          active.stroke.points.push(point);
      } else if (active.remaining)
        active.remaining = eraseAt(point, active.remaining);
    }
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        if (current.current?.stroke) setDraft({ ...current.current.stroke });
        else if (current.current?.remaining)
          setErasePreview(current.current.remaining);
      });
  }
  function pointerEnd(event: PointerEvent<SVGSVGElement>) {
    const active = current.current;
    if (!active || active.pointer !== event.pointerId) return;
    current.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setDraft(undefined);
    setErasePreview(undefined);
    if (event.type === "pointercancel") return;
    const next = active.stroke
      ? [...committed, active.stroke]
      : active.remaining;
    if (!next || (!active.stroke && next.length === committed.length)) return;
    setUndo((history) => ({
      ...history,
      [page]: [...(history[page] ?? []).slice(-23), committed],
    }));
    setRedo((history) => ({ ...history, [page]: [] }));
    change?.({ ...ink, [page]: next });
  }

  function historyStep(back: boolean) {
    const history = (back ? undo : redo)[page] ?? [];
    const prior = history.at(-1);
    if (!editable || !prior) return;
    const remove = back ? setUndo : setRedo;
    const add = back ? setRedo : setUndo;
    remove((previous) => ({ ...previous, [page]: history.slice(0, -1) }));
    add((previous) => ({
      ...previous,
      [page]: [...(previous[page] ?? []), committed],
    }));
    change?.({ ...ink, [page]: prior });
  }

  async function exportWork(print: boolean) {
    if (!pdf) return;
    const windowForPrint = print ? window.open("about:blank", "_blank") : null;
    if (windowForPrint) windowForPrint.opener = null;
    setExporting(true);
    setError("");
    try {
      const blob = await annotatedPdf(url, pdf, ink);
      const href = URL.createObjectURL(blob);
      if (windowForPrint) windowForPrint.location.href = href;
      else {
        const link = document.createElement("a");
        link.href = href;
        link.download = exportName || "completed-paper.pdf";
        document.body.append(link);
        link.click();
        link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(href), 120000);
    } catch {
      windowForPrint?.close();
      setError(
        "Export failed. Your handwritten work is still available in the attempt.",
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-bg">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface p-2">
        <button
          type="button"
          aria-label="Previous page"
          className={controls}
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ArrowLeft size={17} />
        </button>
        <select
          aria-label="PDF page"
          className={field + " w-auto"}
          value={page}
          onChange={(e) => setPage(Number(e.target.value))}
        >
          {Array.from({ length: pdf?.numPages ?? 1 }, (_, i) => (
            <option key={i} value={i + 1}>
              Page {i + 1}
              {pdf ? ` / ${pdf.numPages}` : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Next page"
          className={controls}
          disabled={!pdf || page === pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          <ArrowRight size={17} />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          className={controls}
          disabled={zoom <= 0.75}
          onClick={() => setZoom(zoom - 0.25)}
        >
          <Minus size={17} />
        </button>
        <span className="min-w-11 text-center text-xs">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="Zoom in"
          className={controls}
          disabled={zoom >= 3}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <Plus size={17} />
        </button>
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface p-2">
          <button
            aria-pressed={!eraser}
            className={controls + " aria-pressed:border-accent"}
            onClick={() => setEraser(false)}
          >
            <Pencil size={17} /> Pen
          </button>
          <button
            aria-pressed={eraser}
            className={controls + " aria-pressed:border-accent"}
            onClick={() => setEraser(true)}
          >
            <Eraser size={17} /> Eraser
          </button>
          <button
            aria-label="Undo stroke"
            className={controls}
            disabled={!undo[page]?.length}
            onClick={() => historyStep(true)}
          >
            <Undo2 size={17} />
          </button>
          <button
            aria-label="Redo stroke"
            className={controls}
            disabled={!redo[page]?.length}
            onClick={() => historyStep(false)}
          >
            <Redo2 size={17} />
          </button>
          <select
            aria-label="Pen colour"
            className={field + " w-auto"}
            value={color}
            onChange={(e) => setColor(e.target.value as Stroke["color"])}
          >
            {colors.map((value, i) => (
              <option key={value} value={value}>
                {["Ink", "Blue", "Red", "Green"][i]}
              </option>
            ))}
          </select>
          <select
            aria-label="Pen thickness"
            className={field + " w-auto"}
            value={penWidth}
            onChange={(e) => setPenWidth(Number(e.target.value))}
          >
            {widths.map((value, i) => (
              <option key={value} value={value}>
                {["Fine", "Medium", "Thick"][i]}
              </option>
            ))}
          </select>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={finger}
              onChange={(e) => setFinger(e.target.checked)}
            />{" "}
            Draw with finger
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="p-3 text-sm text-negative">
          {error}
        </p>
      )}
      {!pdf && !error && (
        <p role="status" className="p-3 text-sm">
          Opening PDF…
        </p>
      )}
      <div
        ref={scroll}
        className="max-h-[75dvh] min-h-20 overflow-auto overscroll-contain bg-slate-200"
      >
        <div
          className="relative mx-auto bg-white"
          style={{ width: shownWidth, aspectRatio: `1 / ${ratio}` }}
        >
          <canvas
            ref={canvas}
            className="absolute inset-0 h-full w-full"
            aria-label={`PDF page ${page}`}
          />
          <svg
            className="absolute inset-0 h-full w-full select-none"
            style={{
              touchAction:
                finger && editable ? "none" : "pan-x pan-y pinch-zoom",
            }}
            aria-hidden="true"
            viewBox={`0 0 1000 ${svgHeight}`}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerEnd}
            onPointerCancel={pointerEnd}
            onLostPointerCapture={pointerEnd}
          >
            {(erasePreview ?? committed).map((stroke, i) =>
              strokeShape(stroke, svgHeight, i),
            )}
            {draft && strokeShape(draft, svgHeight, "live")}
          </svg>
        </div>
      </div>
      {exportName && (
        <div className="flex flex-wrap gap-2 border-t border-line bg-surface p-2">
          <button
            className={controls}
            disabled={!pdf || exporting}
            onClick={() => void exportWork(false)}
          >
            Download annotated PDF
          </button>
          <button
            className={controls}
            disabled={!pdf || exporting}
            onClick={() => void exportWork(true)}
          >
            Open annotated PDF to print
          </button>
        </div>
      )}
    </div>
  );
}
